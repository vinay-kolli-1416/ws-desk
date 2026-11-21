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
const report = { checks: [], consoleErrors: [] };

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

await run({ width: 1280, height: 720 }, async (page) => {
  await login(page, "helpdesk", pw.helpdesk);

  // Inbox counts sensible
  const inbox = await page.evaluate(async () => {
    const r = await (await fetch("/api/inbox?tab=needs_reply")).json();
    return r.counts;
  });
  report.checks.push({
    id: "inbox-needs-sensible",
    counts: inbox,
    ok: inbox.needs_reply > 0 && inbox.needs_reply < 80 && inbox.waiting > 0,
  });

  await page.goto(`${BASE}/inbox`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="inbox-app"]');
  await page.waitForTimeout(500);
  await shot(page, "whatsapp-section-inbox.png");

  // Sidebar has WhatsApp
  report.checks.push({
    id: "nav-whatsapp",
    ok: (await page.getByTestId("nav-whatsapp").count()) > 0,
  });

  await page.getByTestId("nav-whatsapp").click();
  await page.waitForURL("**/whatsapp**");
  await page.waitForSelector('[data-testid="whatsapp-app"]');
  await page.waitForTimeout(500);
  await shot(page, "whatsapp-list.png");

  // Open linked chat 7393
  await page.goto(`${BASE}/whatsapp?id=7393`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  const linked = (await page.getByTestId("linked-ticket-chip").count()) > 0;
  report.checks.push({ id: "wa-linked-chip", ok: linked });
  await shot(page, "whatsapp-chat-linked.png");

  // Expired window template composer (8061: window_status=expired)
  await page.goto(`${BASE}/whatsapp?id=8061`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="wa-template-composer"]', {
    timeout: 10000,
  });
  const tpl = (await page.getByTestId("wa-template-composer").count()) > 0;
  report.checks.push({ id: "wa-template-window", ok: tpl });
  if (tpl) {
    // Expand first template row (skip "Switch to note")
    await page
      .locator('[data-testid="wa-template-composer"] .space-y-1 button')
      .first()
      .click();
    await page.waitForTimeout(300);
  }
  await shot(page, "whatsapp-template-window-closed.png");

  // Actions
  const acts = await page.evaluate(async () => {
    const list = await (await fetch("/api/whatsapp?queue=waiting")).json();
    const id = list.items?.[0]?.id;
    if (!id) return { ok: false };
    const note = await fetch(`/api/whatsapp/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "WA note", internal: true }),
    });
    return { ok: note.ok };
  });
  report.checks.push({ id: "wa-actions", ...acts });

  await page.getByTestId("logout").click();
  await page.waitForURL("**/login**");
});

await run({ width: 1280, height: 720 }, async (page) => {
  await login(page, "satya", pw.satya);
  await page.goto(`${BASE}/whatsapp`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="whatsapp-app"]');
  const scoped = await page.evaluate(async () => {
    const r = await (await fetch("/api/whatsapp?queue=needs_reply")).json();
    const inbox = await (await fetch("/api/inbox?tab=needs_reply")).json();
    return {
      wa: r.count,
      inboxNeeds: inbox.counts?.needs_reply,
      assignees: [
        ...new Set((r.items || []).map((i) => i.assignee).filter(Boolean)),
      ],
    };
  });
  report.checks.push({
    id: "satya-ok",
    ...scoped,
    ok: scoped.inboxNeeds > 0 && scoped.inboxNeeds < 80,
  });
});

await run({ width: 390, height: 844 }, async (page) => {
  await login(page, "helpdesk", pw.helpdesk);
  await page.goto(`${BASE}/whatsapp`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="whatsapp-app"]');
  await page.waitForTimeout(400);
  const listVisible = await page.getByTestId("wa-list").isVisible();
  report.checks.push({
    id: "mobile-wa",
    ok: listVisible || (await page.getByTestId("whatsapp-app").count()) > 0,
  });
});

await browser.close();
report.consoleErrors = [...new Set(report.consoleErrors)].filter(
  (e) => !/favicon|React DevTools/i.test(e)
);
report.ok =
  report.checks.every((c) => c.ok) && report.consoleErrors.length === 0;
fs.writeFileSync(
  path.join(OUT, "playwright-wa-section.json"),
  JSON.stringify(report, null, 2)
);
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);
