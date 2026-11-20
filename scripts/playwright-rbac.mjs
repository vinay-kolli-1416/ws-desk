import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:43147";
const SECRETS = path.join(process.cwd(), ".secrets", "demo-accounts.env");
const OUT = process.env.ARTIFACT_DIR || "/cursor/stores/self/artifacts";

function loadPasswords() {
  const out = {};
  for (const line of fs.readFileSync(SECRETS, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i > 0) out[t.slice(0, i)] = t.slice(i + 1);
  }
  return out;
}

async function login(page, username, password) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.getByTestId("login-username").fill(username);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
  await page.waitForURL(/\/(inbox|dashboard)/, { timeout: 15000 });
}

async function run() {
  fs.mkdirSync(OUT, { recursive: true });
  const pw = loadPasswords();
  const errors = [];
  const report = {
    base: BASE,
    checks: [],
    consoleErrors: [],
  };

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      report.consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    report.consoleErrors.push(String(err));
  });

  // --- Satya (agent) ---
  await login(page, "satya", pw.satya);
  await page.waitForSelector('[data-testid="user-name"]');
  const satyaName = await page.getByTestId("user-name").textContent();
  const satyaRole = await page.getByTestId("user-role").textContent();
  report.checks.push({
    id: "satya-sidebar",
    name: satyaName,
    role: satyaRole,
    ok: satyaName?.includes("Satya") && satyaRole?.includes("CSA"),
  });

  await page.goto(`${BASE}/inbox?view=my_open`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const listAssignees = await page.evaluate(() => {
    const rows = [...document.querySelectorAll("[data-item]")];
    return rows.map((r) => r.getAttribute("data-assignee") || r.textContent || "");
  });
  // API-level check via cookie session in page
  const satyaApi = await page.evaluate(async () => {
    const r = await fetch("/api/conversations?view=my_open");
    const j = await r.json();
    return {
      count: j.count,
      assignees: [...new Set((j.items || []).map((i) => i.assignee))],
    };
  });
  report.checks.push({
    id: "satya-inbox-scoped",
    count: satyaApi.count,
    assignees: satyaApi.assignees,
    ok:
      satyaApi.count > 0 &&
      satyaApi.assignees.every((a) => a === "Satya"),
  });

  await page.screenshot({
    path: path.join(OUT, "rbac-satya-inbox.png"),
    fullPage: false,
  });

  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="dashboard"]');
  const dashPersonal = await page
    .locator('[data-testid="dashboard"]')
    .getAttribute("data-personal");
  const hasPerAgent = await page.locator('[data-testid="tickets-per-agent"]').count();
  const avgText = await page.getByTestId("avg-first-response").textContent();
  report.checks.push({
    id: "satya-dashboard-personal",
    personal: dashPersonal,
    hasTicketsPerAgent: hasPerAgent > 0,
    avgFirstResponse: avgText,
    ok: dashPersonal === "true" && hasPerAgent === 0 && !/^\d+m$/.test(avgText || ""),
  });
  await page.screenshot({
    path: path.join(OUT, "rbac-satya-dashboard.png"),
    fullPage: false,
  });

  await page.getByTestId("logout").click();
  await page.waitForURL(/\/login/, { timeout: 10000 });

  // --- Lead ---
  await login(page, "helpdesk", pw.helpdesk);
  const leadName = await page.getByTestId("user-name").textContent();
  const leadRole = await page.getByTestId("user-role").textContent();
  report.checks.push({
    id: "lead-sidebar",
    name: leadName,
    role: leadRole,
    ok: leadName?.includes("Lead") && leadRole?.includes("Team Lead"),
  });

  const leadApi = await page.evaluate(async () => {
    const r = await fetch("/api/conversations?view=my_open");
    const j = await r.json();
    return {
      count: j.count,
      assignees: [...new Set((j.items || []).map((i) => i.assignee).filter(Boolean))],
    };
  });
  report.checks.push({
    id: "lead-inbox-team",
    count: leadApi.count,
    assigneeCount: leadApi.assignees.length,
    ok: leadApi.count > satyaApi.count && leadApi.assignees.length > 1,
  });

  await page.goto(`${BASE}/inbox?view=my_open`, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  await page.screenshot({
    path: path.join(OUT, "rbac-lead-inbox.png"),
    fullPage: false,
  });

  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="dashboard"]');
  const leadPersonal = await page
    .locator('[data-testid="dashboard"]')
    .getAttribute("data-personal");
  const leadPerAgent = await page.locator('[data-testid="tickets-per-agent"]').count();
  const leadAvg = await page.getByTestId("avg-first-response").textContent();
  report.checks.push({
    id: "lead-dashboard-team",
    personal: leadPersonal,
    hasTicketsPerAgent: leadPerAgent > 0,
    avgFirstResponse: leadAvg,
    ok:
      leadPersonal === "false" &&
      leadPerAgent > 0 &&
      /h|d/.test(leadAvg || "") &&
      !/^973m$/.test(leadAvg || ""),
  });
  await page.screenshot({
    path: path.join(OUT, "rbac-lead-dashboard.png"),
    fullPage: false,
  });

  await browser.close();

  report.consoleErrors = [...new Set(report.consoleErrors)].filter(
    (e) => !/favicon/i.test(e)
  );
  report.ok =
    report.checks.every((c) => c.ok) && report.consoleErrors.length === 0;

  fs.writeFileSync(
    path.join(OUT, "playwright-rbac-report.json"),
    JSON.stringify(report, null, 2)
  );
  console.log(JSON.stringify({ ok: report.ok, checks: report.checks, consoleErrors: report.consoleErrors }, null, 2));
  if (!report.ok) process.exit(1);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
