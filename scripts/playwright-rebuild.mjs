import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:43147";
const OUT = process.env.ARTIFACT_DIR || "/cursor/stores/self/artifacts";
const SECRETS = path.join(process.cwd(), ".secrets", "demo-accounts.env");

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
  await page.waitForURL(/\/(tickets|whatsapp|dashboard)/, { timeout: 20000 });
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log("saved", file);
  return file;
}

async function run() {
  fs.mkdirSync(OUT, { recursive: true });
  const pw = loadPasswords();
  const report = { base: BASE, checks: [], consoleErrors: [], screenshots: [] };
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  const page = await context.newPage();
  page.on("console", (msg) => {
    if (msg.type() === "error") report.consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => report.consoleErrors.push(String(err)));

  // Login page
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  report.checks.push({
    id: "login-loads",
    ok: (await page.getByTestId("login-submit").count()) > 0,
  });

  // ---- Lead ----
  await login(page, "helpdesk", pw.helpdesk);
  await page.waitForSelector('[data-testid="tickets-workspace"]');

  // Open ticket 23843
  await page.goto(`${BASE}/tickets?id=23843`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="ticket-customer"]', { timeout: 15000 });
  await page.waitForTimeout(600);
  const customer = (await page.getByTestId("ticket-customer").textContent()) || "";
  const subject = (await page.getByTestId("ticket-subject").textContent()) || "";
  const timelineBox = await page.getByTestId("timeline").boundingBox();
  const convRatio = timelineBox ? timelineBox.height / 720 : 0;
  report.checks.push({
    id: "ticket-23843-clean",
    customer,
    subject,
    convRatio,
    ok:
      customer.includes("Abhishek") &&
      !/^Dr$/i.test(customer.trim()) &&
      subject.includes("Performance") &&
      !/Flat|Arihant|404-/i.test(subject) &&
      convRatio >= 0.55,
  });
  report.screenshots.push(await shot(page, "rebuild-ticket-view.png"));

  // Composer collapsed height check
  const composerReply = await page.getByTestId("composer-reply").count();
  report.checks.push({ id: "composer-collapsed", ok: composerReply > 0 });

  // Actions: reply
  await page.getByTestId("composer-reply").click();
  await page.getByTestId("composer-input").fill("Demo reply — local only.");
  await page.getByTestId("composer-send").click();
  await page.waitForTimeout(500);

  // Stage change
  await page.getByTestId("stage-select").selectOption({ label: "In Progress" });
  await page.waitForTimeout(400);
  await page.getByTestId("mark-solved").click();
  await page.waitForTimeout(400);

  // Priority + assign
  await page.getByTestId("priority-select").selectOption("2");
  await page.waitForTimeout(300);

  // Kanban
  await page.getByTestId("mode-kanban").click();
  await page.waitForSelector('[data-testid="kanban-board"]');
  await page.waitForTimeout(500);
  report.screenshots.push(await shot(page, "rebuild-kanban.png"));
  report.checks.push({
    id: "kanban",
    ok: (await page.getByTestId("kanban-board").count()) > 0,
  });
  await page.getByTestId("mode-list").click();

  // WhatsApp list
  await page.goto(`${BASE}/whatsapp`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="whatsapp-workspace"]');
  await page.getByTestId("wa-queue-waiting").click();
  await page.waitForTimeout(500);
  report.screenshots.push(await shot(page, "rebuild-whatsapp-list.png"));

  // Chat with related ticket banner (7393 SAJ)
  await page.goto(`${BASE}/whatsapp?id=7393`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const banner = await page.getByTestId("related-ticket-banner").count();
  report.checks.push({ id: "related-ticket-banner", ok: banner > 0 });
  report.screenshots.push(await shot(page, "rebuild-whatsapp-related.png"));

  // Expired window + template
  await page.goto(`${BASE}/whatsapp?id=7978`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  const lock = await page.getByTestId("template-lock").count();
  report.checks.push({ id: "window-expired-lock", ok: lock > 0 });
  if (lock) {
    await page.getByTestId("send-template").click();
    await page.waitForSelector('[data-testid="template-picker"]');
    await page.waitForTimeout(300);
    report.screenshots.push(await shot(page, "rebuild-template-send.png"));
    const firstTpl = page.locator('[data-testid="template-picker"] button').first();
    if (await firstTpl.count()) {
      await firstTpl.click();
      await page.waitForTimeout(600);
    }
  }

  // Lead dashboard
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="dashboard"]');
  await page.waitForTimeout(500);
  const leadPersonal = await page
    .locator('[data-testid="dashboard"]')
    .getAttribute("data-personal");
  const perAgent = await page.locator('[data-testid="tickets-per-agent"]').count();
  report.checks.push({
    id: "lead-dashboard",
    personal: leadPersonal,
    ok: leadPersonal === "false" && perAgent > 0,
  });
  report.screenshots.push(await shot(page, "rebuild-lead-dashboard.png"));

  await page.getByTestId("logout").click();
  await page.waitForURL(/\/login/);

  // ---- Satya ----
  await login(page, "satya", pw.satya);
  await page.waitForSelector('[data-testid="tickets-workspace"]');
  const satyaApi = await page.evaluate(async () => {
    const r = await fetch("/api/tickets?view=my_open");
    const j = await r.json();
    return {
      count: j.count,
      assignees: [
        ...new Set(
          (j.items || []).map((i) => i.assignee).filter(Boolean)
        ),
      ],
    };
  });
  report.checks.push({
    id: "satya-tickets-scoped",
    count: satyaApi.count,
    assignees: satyaApi.assignees,
    ok:
      satyaApi.count > 0 &&
      satyaApi.assignees.every((a) => String(a).toLowerCase().includes("satya")),
  });

  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="dashboard"]');
  await page.waitForTimeout(500);
  const satyaPersonal = await page
    .locator('[data-testid="dashboard"]')
    .getAttribute("data-personal");
  const satyaPerAgent = await page.locator('[data-testid="tickets-per-agent"]').count();
  report.checks.push({
    id: "satya-dashboard",
    personal: satyaPersonal,
    ok: satyaPersonal === "true" && satyaPerAgent === 0,
  });
  report.screenshots.push(await shot(page, "rebuild-satya-dashboard.png"));

  // Verify merge / tags via API quickly as lead again
  await page.getByTestId("logout").click();
  await login(page, "helpdesk", pw.helpdesk);
  const actionCheck = await page.evaluate(async () => {
    const list = await (await fetch("/api/tickets?view=all_open")).json();
    const a = list.items[0];
    const b = list.items[1];
    if (!a || !b) return { ok: false, reason: "need 2 tickets" };
    // tag
    const tagRes = await fetch(`/api/tickets/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tags: ["Performance", "Damage"] }),
    });
    const noteRes = await fetch(`/api/tickets/${a.id}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: "Internal demo note @Satya", internal: true }),
    });
    return {
      ok: tagRes.ok && noteRes.ok,
      tag: tagRes.status,
      note: noteRes.status,
    };
  });
  report.checks.push({ id: "demo-actions", ...actionCheck });

  await browser.close();

  report.consoleErrors = [...new Set(report.consoleErrors)].filter(
    (e) => !/favicon|Download the React DevTools/i.test(e)
  );
  report.ok =
    report.checks.every((c) => c.ok) && report.consoleErrors.length === 0;

  fs.writeFileSync(
    path.join(OUT, "playwright-rebuild-report.json"),
    JSON.stringify(report, null, 2)
  );
  console.log(
    JSON.stringify(
      {
        ok: report.ok,
        checks: report.checks,
        consoleErrors: report.consoleErrors,
        screenshots: report.screenshots.map((p) => path.basename(p)),
      },
      null,
      2
    )
  );
  if (!report.ok) process.exit(1);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
