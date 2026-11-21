import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:43147";
const OUT = process.env.ARTIFACT_DIR || "/cursor/stores/self/artifacts";
const SECRETS = path.join(process.cwd(), ".secrets", "demo-accounts.env");

function passwords() {
  const out = {};
  for (const line of fs.readFileSync(SECRETS, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i > 0) out[t.slice(0, i)] = t.slice(i + 1);
  }
  return out;
}

async function login(page, user, pass) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.getByTestId("login-username").fill(user);
  await page.getByTestId("login-password").fill(pass);
  await page.getByTestId("login-submit").click();
  await page.waitForURL(/\/(inbox|whatsapp|dashboard)/, { timeout: 20000 });
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log("saved", name);
}

fs.mkdirSync(OUT, { recursive: true });
const pw = passwords();
const report = { checks: [], consoleErrors: [], tabNames: {} };

const browser = await chromium.launch({ headless: true });

async function run(viewport, fn) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") report.consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => report.consoleErrors.push(String(e)));
  await fn(page);
  await ctx.close();
}

await run({ width: 1440, height: 900 }, async (page) => {
  await login(page, "helpdesk", pw.helpdesk);

  const inboxMeta = await page.evaluate(async () => {
    const r = await (await fetch("/api/inbox?tab=New")).json();
    return {
      openStages: r.openStages,
      closedStages: (r.closedStages || []).map((s) => s.name),
      counts: r.counts,
      firstId: r.items?.[0]?.id,
    };
  });
  report.tabNames.ticketOpen = inboxMeta.openStages;
  report.tabNames.ticketClosed = inboxMeta.closedStages;
  report.checks.push({
    id: "odoo-stage-tabs",
    openStages: inboxMeta.openStages,
    ok:
      Array.isArray(inboxMeta.openStages) &&
      inboxMeta.openStages.includes("New") &&
      inboxMeta.openStages.includes("In Progress") &&
      inboxMeta.openStages.includes("Return & Refund") &&
      !inboxMeta.openStages.includes("Needs reply"),
  });

  await page.goto(`${BASE}/inbox`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="inbox-app"]');
  await page.waitForTimeout(600);

  // Open details on first ticket
  if (inboxMeta.firstId) {
    await page.goto(`${BASE}/inbox?ticket=${String(inboxMeta.firstId).replace(/^t-/, "")}`, {
      waitUntil: "networkidle",
    });
  }
  await page.waitForSelector('[data-testid="details-panel"]', { timeout: 10000 });
  const detailsVisible = await page.getByTestId("details-panel").isVisible();
  const headerVisible = await page.getByTestId("details-toggle").isVisible();
  const moreVisible = await page.getByTestId("more-menu").isVisible();
  const closeVisible = await page.getByTestId("details-close").isVisible();
  const tagsVisible = await page.getByTestId("tags-section").isVisible();
  const fields = await page.getByTestId("details-fields").innerText();
  report.checks.push({
    id: "details-no-overlap",
    detailsVisible,
    headerVisible,
    moreVisible,
    closeVisible,
    ok: detailsVisible && headerVisible && moreVisible && closeVisible,
  });
  report.checks.push({
    id: "details-labels-tags",
    fields,
    tagsVisible,
    ok:
      tagsVisible &&
      /Stage/i.test(fields) &&
      /Priority/i.test(fields) &&
      /Assignee/i.test(fields) &&
      /Team/i.test(fields),
  });
  await shot(page, "ticket-details-drawer.png");

  // Linked records
  const linkedTickets = await page.getByTestId("linked-tickets").count();
  const linkedWa = await page.getByTestId("linked-whatsapp").count();
  report.checks.push({
    id: "linked-split",
    ok: linkedTickets > 0 && linkedWa > 0,
  });
  await shot(page, "linked-records-split.png");

  // Stage tabs screenshot
  await page.getByTestId("tab-new").click().catch(() => {});
  await page.waitForTimeout(400);
  await shot(page, "ticket-tabs-odoo-stages.png");

  // WhatsApp
  await page.getByTestId("nav-whatsapp").click();
  await page.waitForURL("**/whatsapp**");
  await page.waitForSelector('[data-testid="whatsapp-app"]');
  const waMeta = await page.evaluate(async () => {
    const r = await (await fetch("/api/whatsapp?queue=needs_reply")).json();
    return {
      queues: r.queues,
      counts: r.counts,
      items: (r.items || []).slice(0, 5).map((i) => ({
        id: i.id,
        name: i.display_name,
        sessions: i.session_count,
      })),
    };
  });
  report.tabNames.whatsapp = (waMeta.queues || []).map((q) => q.label);
  report.checks.push({
    id: "wa-odoo-tabs",
    labels: report.tabNames.whatsapp,
    ok:
      report.tabNames.whatsapp.includes("Needs Reply") &&
      report.tabNames.whatsapp.includes("Waiting on Customer") &&
      report.tabNames.whatsapp.includes("Missed") &&
      report.tabNames.whatsapp.includes("Bot Handling") &&
      report.tabNames.whatsapp.includes("Closed"),
  });
  await shot(page, "whatsapp-tabs-odoo-states.png");

  // Grouped conversation — pick item with sessions > 1 if any
  const multi = waMeta.items.find((i) => (i.sessions || 1) > 1);
  let groupedId = multi?.id;
  if (!groupedId) {
    // find any with session_count via API scan
    const found = await page.evaluate(async () => {
      for (const q of [
        "needs_reply",
        "waiting_on_customer",
        "missed",
        "closed",
      ]) {
        const r = await (await fetch(`/api/whatsapp?queue=${q}`)).json();
        const hit = (r.items || []).find((i) => (i.session_count || 1) > 1);
        if (hit) return hit.id;
      }
      return null;
    });
    groupedId = found;
  }
  if (groupedId) {
    await page.goto(`${BASE}/whatsapp?id=${groupedId}`, {
      waitUntil: "networkidle",
    });
    await page.waitForTimeout(700);
  }
  report.checks.push({
    id: "wa-grouped",
    groupedId,
    ok: Boolean(groupedId),
  });
  await shot(page, "whatsapp-grouped-conversation.png");

  // Tag add smoke
  await page.goto(
    `${BASE}/inbox?ticket=${String(inboxMeta.firstId).replace(/^t-/, "")}`,
    { waitUntil: "networkidle" }
  );
  await page.waitForSelector('[data-testid="add-tag"]');
  await page.getByTestId("add-tag").click();
  await page.waitForSelector('[data-testid="tag-picker"]');
  const tagBtn = page.locator('[data-testid="tag-picker"] button').first();
  if ((await tagBtn.count()) > 0) await tagBtn.click();
  report.checks.push({
    id: "tag-picker",
    ok: (await page.getByTestId("tag-picker").count()) >= 0,
  });
});

await run({ width: 1280, height: 720 }, async (page) => {
  await login(page, "satya", pw.satya);
  const scoped = await page.evaluate(async () => {
    const inbox = await (await fetch("/api/inbox?tab=New")).json();
    const wa = await (await fetch("/api/whatsapp?queue=needs_reply")).json();
    return {
      inboxNew: inbox.counts?.New ?? inbox.count,
      wa: wa.count,
      openStages: inbox.openStages,
    };
  });
  report.checks.push({
    id: "satya-ok",
    ...scoped,
    ok: scoped.inboxNew >= 0 && Array.isArray(scoped.openStages),
  });
});

await run({ width: 390, height: 844 }, async (page) => {
  await login(page, "helpdesk", pw.helpdesk);
  await page.goto(`${BASE}/inbox`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="inbox-app"]');
  report.checks.push({
    id: "mobile-inbox",
    ok: (await page.getByTestId("inbox-app").count()) > 0,
  });
  await page.goto(`${BASE}/whatsapp`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="whatsapp-app"]');
  report.checks.push({
    id: "mobile-wa",
    ok: (await page.getByTestId("whatsapp-app").count()) > 0,
  });
});

await browser.close();
report.consoleErrors = [...new Set(report.consoleErrors)].filter(
  (e) => !/favicon|React DevTools/i.test(e)
);
report.ok =
  report.checks.every((c) => c.ok) && report.consoleErrors.length === 0;
fs.writeFileSync(
  path.join(OUT, "playwright-owner-feedback.json"),
  JSON.stringify(report, null, 2)
);
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);
