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
const report = { checks: [], consoleErrors: [], tabs: [] };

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
  await page.goto(`${BASE}/whatsapp`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="whatsapp-app"]');

  const meta = await page.evaluate(async () => {
    const r = await (await fetch("/api/whatsapp?queue=open")).json();
    return {
      queues: (r.queues || []).map((q) => q.label),
      ids: (r.queues || []).map((q) => q.id),
      counts: r.counts,
      items: (r.items || []).slice(0, 3).map((i) => ({
        id: i.id,
        name: i.display_name,
        assignee: i.assignee,
        unread: i.unread,
        account: i.account_label,
      })),
    };
  });
  report.tabs = meta.queues;
  report.checks.push({
    id: "console-tabs",
    queues: meta.queues,
    ok:
      meta.queues.join("|") === "Open|Mine|Closed|Bot|Missed" &&
      !meta.queues.includes("Needs Reply"),
  });
  report.checks.push({
    id: "open-counts",
    counts: meta.counts,
    ok:
      meta.counts.open > 0 &&
      meta.counts.missed > 0 &&
      meta.counts.closed > 0 &&
      typeof meta.counts.bot === "number",
  });

  await page.getByTestId("wa-tab-open").click();
  await page.waitForTimeout(400);
  // row meta line present
  const rowText = await page.locator('[data-testid^="wa-row-"]').first().innerText();
  report.checks.push({
    id: "row-meta",
    rowText: rowText.slice(0, 120),
    ok: /Main|APS/.test(rowText),
  });
  await shot(page, "whatsapp-list-open.png");

  // availability + search shortcut affordance
  report.checks.push({
    id: "header-controls",
    ok:
      (await page.getByTestId("wa-availability").count()) > 0 &&
      (await page.getByTestId("wa-to-inbox").count()) > 0 &&
      (await page.getByTestId("wa-search").getAttribute("placeholder") || "").includes("/"),
  });

  // open a chat
  const chatId = meta.items[0]?.id;
  if (chatId) {
    await page.goto(`${BASE}/whatsapp?id=${chatId}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
  }
  report.checks.push({
    id: "chat-open",
    ok: (await page.getByTestId("wa-customer").count()) > 0,
  });
  await shot(page, "whatsapp-chat-open.png");

  // dashboard KPIs
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="wa-console-kpis"]');
  const kpiText = await page.getByTestId("wa-console-kpis").innerText();
  report.checks.push({
    id: "dash-kpis",
    kpiText: kpiText.slice(0, 200),
    ok:
      /Open/i.test(kpiText) &&
      /Mine/i.test(kpiText) &&
      /Closed/i.test(kpiText) &&
      /Bot/i.test(kpiText) &&
      /Missed/i.test(kpiText),
  });

  await page.getByTestId("logout").click();
  await page.waitForURL("**/login**");
});

await run({ width: 1280, height: 720 }, async (page) => {
  await login(page, "satya", pw.satya);
  await page.goto(`${BASE}/whatsapp?queue=mine`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="whatsapp-app"]');
  await page.getByTestId("wa-tab-mine").click();
  await page.waitForTimeout(500);
  const scoped = await page.evaluate(async () => {
    const r = await (await fetch("/api/whatsapp?queue=mine")).json();
    const open = await (await fetch("/api/whatsapp?queue=open")).json();
    return {
      mine: r.count,
      open: open.count,
      assignees: [
        ...new Set((r.items || []).map((i) => i.assignee).filter(Boolean)),
      ],
    };
  });
  report.checks.push({
    id: "satya-mine",
    ...scoped,
    ok: scoped.mine >= 0 && scoped.assignees.every((a) => /satya/i.test(a)),
  });
  await shot(page, "whatsapp-list-mine-satya.png");
});

await browser.close();
report.consoleErrors = [...new Set(report.consoleErrors)].filter(
  (e) => !/favicon|React DevTools/i.test(e)
);
report.ok =
  report.checks.every((c) => c.ok) && report.consoleErrors.length === 0;
fs.writeFileSync(
  path.join(OUT, "playwright-wa-console.json"),
  JSON.stringify(report, null, 2)
);
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);
