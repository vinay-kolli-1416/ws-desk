import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:43147";
const OUT = process.env.ARTIFACT_DIR || "/opt/cursor/artifacts";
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
  await page.locator('input[name="username"], [data-testid="login-username"]').first().fill(user);
  await page.locator('input[name="password"], [data-testid="login-password"], input[type="password"]').first().fill(pass);
  await page.locator('button[type="submit"], [data-testid="login-submit"]').first().click();
  await page.waitForURL(/\/(inbox|whatsapp|dashboard|tickets)/, { timeout: 20000 });
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log("saved", file);
  return file;
}

fs.mkdirSync(OUT, { recursive: true });
const pw = passwords();
const report = {
  checks: [],
  consoleErrors: [],
  accounts: ["helpdesk", "prasad", "satya", "sairam", "pavithra", "john", "koushik"],
};

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on("console", (m) => {
  if (m.type() === "error") report.consoleErrors.push(`mgr:${m.text()}`);
});
page.on("pageerror", (e) => report.consoleErrors.push(`mgr-page:${e}`));

// —— Manager (helpdesk lead) ——
await login(page, "helpdesk", pw.helpdesk);
await page.goto(`${BASE}/whatsapp?queue=agents`, { waitUntil: "networkidle" });
await page.waitForSelector('[data-testid="wa-agents-board"]', { timeout: 15000 });
await page.waitForTimeout(500);
await shot(page, "wa-manager-agents-board.png");

const board = await page.evaluate(async () => {
  const r = await (await fetch("/api/whatsapp/availability")).json();
  return {
    agents: (r.agents || []).map((a) => ({
      name: a.first_name,
      load: `${a.open_chats}/${a.max_open_chats}`,
      over: a.open_chats > a.max_open_chats,
      active: a.is_active,
    })),
    csat: r.csat,
    unassigned: r.unassigned,
    config: r.config,
  };
});
report.checks.push({ id: "agents-board", ...board });
report.checks.push({
  id: "satya-over-cap",
  ok: board.agents.some((a) => a.name === "Satya" && a.over),
});
report.checks.push({
  id: "csat-totals",
  ok:
    board.csat?.great === 855 &&
    board.csat?.okay === 321 &&
    board.csat?.not_good === 311,
  csat: board.csat,
});

const tabs = await page.evaluate(async () => {
  const r = await (await fetch("/api/whatsapp?queue=open")).json();
  return { queues: (r.queues || []).map((q) => q.id), counts: r.counts };
});
report.checks.push({
  id: "manager-tabs",
  ok:
    tabs.queues.includes("unassigned") &&
    tabs.queues.includes("agents") &&
    tabs.queues.includes("open"),
  queues: tabs.queues,
  counts: tabs.counts,
});

// Transfer dialog
await page.goto(`${BASE}/whatsapp?queue=open`, { waitUntil: "networkidle" });
await page.waitForSelector('[data-testid="wa-list"]');
await page.waitForTimeout(400);
const firstRow = page.locator('[data-testid^="wa-row-"]').first();
await firstRow.click();
await page.waitForSelector('[data-testid="wa-transfer-open"]');
await page.getByTestId("wa-transfer-open").click();
await page.waitForSelector('[data-testid="wa-transfer-dialog"]');
await shot(page, "wa-manager-transfer-dialog.png");
await page.locator('[data-testid="wa-transfer-dialog"] button:has-text("Cancel")').click();

// Close blocked without tag — find a chat without tags / not exempt
const target = await page.evaluate(async () => {
  const r = await (await fetch("/api/whatsapp?queue=open")).json();
  for (const item of r.items || []) {
    const d = await (await fetch(`/api/whatsapp/${item.id}`)).json();
    const c = d.chat;
    if (
      c &&
      !c.is_closed &&
      !c.ws_tag_exempt &&
      (!c.tags || c.tags.length === 0) &&
      c.tag_required
    ) {
      return c.id;
    }
  }
  // Force: clear tags on first open chat via patch for demo check
  const first = r.items?.[0]?.id;
  if (!first) return null;
  await fetch(`/api/whatsapp/${first}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tags: [] }),
  });
  return first;
});
report.checks.push({ id: "tag-block-target", idNum: target });
if (target) {
  await page.goto(`${BASE}/whatsapp?queue=open&id=${target}`, {
    waitUntil: "networkidle",
  });
  await page.waitForSelector('[data-testid="wa-close"]');
  // Ensure no tags
  await page.evaluate(async (id) => {
    await fetch(`/api/whatsapp/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tags: [], ws_tag_exempt: false }),
    });
  }, target);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="wa-close"]');
  await page.getByTestId("wa-close").click();
  await page.waitForSelector('[data-testid="wa-tag-prompt"]', { timeout: 8000 });
  await shot(page, "wa-close-blocked-no-tag.png");
}

// Reopen templates on a closed chat
const closedId = await page.evaluate(async () => {
  const r = await (await fetch("/api/whatsapp?queue=closed")).json();
  return r.items?.[0]?.id || null;
});
if (closedId) {
  await page.goto(`${BASE}/whatsapp?queue=closed&id=${closedId}`, {
    waitUntil: "networkidle",
  });
  await page.waitForSelector('[data-testid="wa-reopen"]');
  await page.getByTestId("wa-reopen").click();
  await page.waitForSelector('[data-testid="wa-reopen-menu"]');
  await page.getByTestId("wa-reopen-templates").click();
  await page.waitForSelector('[data-testid="wa-template-composer"]');
  await shot(page, "wa-reopen-templates.png");
}

await ctx.close();

// —— Satya agent ——
const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page2 = await ctx2.newPage();
page2.on("console", (m) => {
  if (m.type() === "error") report.consoleErrors.push(`satya:${m.text()}`);
});
page2.on("pageerror", (e) => report.consoleErrors.push(`satya-page:${e}`));

await login(page2, "satya", pw.satya);
await page2.goto(`${BASE}/whatsapp?queue=mine`, { waitUntil: "networkidle" });
await page2.waitForSelector('[data-testid="whatsapp-app"]');
await page2.waitForTimeout(500);

const satyaTabs = await page2.evaluate(async () => {
  const r = await (await fetch("/api/whatsapp?queue=mine")).json();
  return {
    queues: (r.queues || []).map((q) => q.id),
    counts: r.counts,
    isManager: r.isManager,
    items: (r.items || []).slice(0, 5).map((i) => ({
      name: i.display_name,
      assignee: i.assignee,
    })),
  };
});
report.checks.push({
  id: "satya-no-unassigned-tab",
  ok: !satyaTabs.queues.includes("unassigned") && !satyaTabs.queues.includes("agents"),
  queues: satyaTabs.queues,
});
report.checks.push({
  id: "satya-mine",
  count: satyaTabs.counts?.mine,
  sample: satyaTabs.items,
});
await shot(page2, "wa-satya-mine.png");

await ctx2.close();
await browser.close();

const errFiltered = report.consoleErrors.filter(
  (e) =>
    !/favicon|Download the React DevTools|hydration|third-party/i.test(e)
);
report.consoleErrorCount = errFiltered.length;
report.consoleErrors = errFiltered;

fs.writeFileSync(
  path.join(OUT, "wa-parity-report.json"),
  JSON.stringify(report, null, 2)
);
console.log(JSON.stringify(report, null, 2));
if (errFiltered.length) {
  console.error("CONSOLE ERRORS", errFiltered);
  process.exit(1);
}
console.log("OK");
