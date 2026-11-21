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
  await page.context().clearCookies();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  // If middleware redirected an old session, force logout then retry
  if (!page.url().includes("/login")) {
    await page.goto(`${BASE}/api/auth/logout`, { waitUntil: "networkidle" }).catch(() => {});
    await page.evaluate(() =>
      fetch("/api/auth/logout", { method: "POST" }).catch(() => {})
    );
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  }
  await page.getByTestId("login-username").fill(user);
  await page.getByTestId("login-password").fill(pass);
  await page.getByTestId("login-submit").click();
  await page.waitForURL(/\/(inbox|whatsapp|dashboard|tickets)/, {
    timeout: 20000,
  });
}

async function api(page, method, url, body) {
  return page.evaluate(
    async ({ method, url, body }) => {
      const r = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await r.json().catch(() => ({}));
      return { status: r.status, data };
    },
    { method, url, body }
  );
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log("saved", file);
}

fs.mkdirSync(OUT, { recursive: true });
const pw = passwords();
const report = { checks: [], consoleErrors: [] };

// Clear overrides so mentions start clean
try {
  fs.unlinkSync(path.join(process.cwd(), "data", "demo-overrides.json"));
} catch {
  /* ok */
}

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on("console", (m) => {
  if (m.type() === "error") report.consoleErrors.push(m.text());
});
page.on("pageerror", (e) => report.consoleErrors.push(String(e)));

// ——— Satya: My Tickets ———
await login(page, "satya", pw.satya);
await page.goto(`${BASE}/inbox`, { waitUntil: "networkidle" });
await page.waitForSelector('[data-testid="ticket-scope-tabs"]');
await page.getByTestId("scope-mine").click();
await page.waitForTimeout(400);

const mine = await api(page, "GET", "/api/inbox?scope=mine&tab=all");
const mineAssignees = (mine.data.items || []).map((i) => i.assignee);
const mineOk =
  mine.status === 200 &&
  (mine.data.items || []).length > 0 &&
  mineAssignees.every(
    (a) => a && String(a).toLowerCase().startsWith("satya")
  );
report.checks.push({
  id: "satya-mine-only-own",
  ok: mineOk,
  count: mine.data.items?.length,
  sample: mineAssignees.slice(0, 5),
});
await shot(page, "tickets-scope-mine-satya.png");

// Find a ticket assigned to someone else (not satya) for All Tickets read-only
const all = await api(page, "GET", "/api/inbox?scope=all&tab=all");
const foreign = (all.data.items || []).find(
  (i) =>
    i.assignee &&
    !String(i.assignee).toLowerCase().startsWith("satya") &&
    !i.can_edit
);
report.checks.push({
  id: "satya-all-has-foreign",
  ok: Boolean(foreign),
  foreign: foreign
    ? { id: foreign.primary_ticket_id, assignee: foreign.assignee }
    : null,
  allCount: all.data.items?.length,
});

await page.getByTestId("scope-all").click();
await page.waitForTimeout(500);
await shot(page, "tickets-scope-all-satya.png");

if (foreign) {
  await page.goto(`${BASE}/inbox?ticket=${foreign.primary_ticket_id}`, {
    waitUntil: "networkidle",
  });
  await page.waitForSelector('[data-testid="readonly-banner"]', {
    timeout: 10000,
  });
  await shot(page, "tickets-readonly-satya.png");

  const patch403 = await api(page, "PATCH", `/api/tickets/${foreign.primary_ticket_id}`, {
    priority: 2,
  });
  const msg403 = await api(
    page,
    "POST",
    `/api/tickets/${foreign.primary_ticket_id}/messages`,
    { body: "should fail", internal: false }
  );
  report.checks.push({
    id: "satya-readonly-api-403",
    ok: patch403.status === 403 && msg403.status === 403,
    patch: patch403.status,
    message: msg403.status,
  });
}

// ——— Manager mentions Satya on a foreign ticket ———
await login(page, "helpdesk", pw.helpdesk);
const mgrAll = await api(page, "GET", "/api/inbox?scope=all&tab=all");
const toMention = (mgrAll.data.items || []).find(
  (i) =>
    i.assignee &&
    !String(i.assignee).toLowerCase().startsWith("satya") &&
    i.primary_ticket_id !== foreign?.primary_ticket_id
) || (mgrAll.data.items || []).find(
  (i) => i.assignee && !String(i.assignee).toLowerCase().startsWith("satya")
);

report.checks.push({
  id: "mention-target",
  ok: Boolean(toMention),
  idNum: toMention?.primary_ticket_id,
  assignee: toMention?.assignee,
});

let supportTicketId = toMention?.primary_ticket_id;
if (toMention) {
  const note = await api(
    page,
    "POST",
    `/api/tickets/${toMention.primary_ticket_id}/messages`,
    { body: "Please take a look @Satya — need your eyes on this.", internal: true }
  );
  report.checks.push({
    id: "mention-satya-note",
    ok: note.status === 200 && (note.data.ticket?.mentioned_user_ids || []).includes(166),
    mentioned: note.data.ticket?.mentioned_user_ids,
    status: note.status,
  });
}

// Satya Support Tickets has the mentioned ticket and can reply
await login(page, "satya", pw.satya);
await page.goto(`${BASE}/inbox`, { waitUntil: "networkidle" });
await page.getByTestId("scope-support").click();
await page.waitForTimeout(500);

const support = await api(page, "GET", "/api/inbox?scope=support&tab=all");
const inSupport = (support.data.items || []).some(
  (i) => i.primary_ticket_id === supportTicketId
);
report.checks.push({
  id: "satya-support-lists-mention",
  ok: inSupport && (support.data.items || []).length > 0,
  count: support.data.items?.length,
  supportTicketId,
});
await shot(page, "tickets-scope-support-satya.png");

if (supportTicketId) {
  await page.goto(`${BASE}/inbox?ticket=${supportTicketId}`, {
    waitUntil: "networkidle",
  });
  // Scope may be all from deep link — still editable because mentioned
  await page.waitForSelector('[data-testid="composer-input"]', {
    timeout: 10000,
  });
  const reply = await api(
    page,
    "POST",
    `/api/tickets/${supportTicketId}/messages`,
    { body: "Thanks — reviewing now (demo).", internal: false }
  );
  report.checks.push({
    id: "satya-support-can-reply",
    ok: reply.status === 200,
    status: reply.status,
  });
}

// Mention Pavithra → appears in her Support
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await login(page, "helpdesk", pw.helpdesk);
const forPav = await api(page, "GET", "/api/inbox?scope=all&tab=all");
const pavTarget =
  (forPav.data.items || []).find(
    (i) =>
      i.primary_ticket_id !== supportTicketId &&
      i.assignee &&
      !String(i.assignee).toLowerCase().startsWith("pavithra")
  ) || forPav.data.items?.[0];

if (pavTarget) {
  const note = await api(
    page,
    "POST",
    `/api/tickets/${pavTarget.primary_ticket_id}/messages`,
    { body: "@Pavithra can you follow up with the customer?", internal: true }
  );
  report.checks.push({
    id: "mention-pavithra-note",
    ok:
      note.status === 200 &&
      (note.data.ticket?.mentioned_user_ids || []).includes(1067),
    mentioned: note.data.ticket?.mentioned_user_ids,
  });

  await login(page, "pavithra", pw.pavithra);
  const pavSupport = await api(page, "GET", "/api/inbox?scope=support&tab=all");
  const pavHas = (pavSupport.data.items || []).some(
    (i) => i.primary_ticket_id === pavTarget.primary_ticket_id
  );
  report.checks.push({
    id: "pavithra-support-after-mention",
    ok: pavHas,
    count: pavSupport.data.items?.length,
    ticket: pavTarget.primary_ticket_id,
  });
}

await ctx.close();
await browser.close();

const failed = report.checks.filter((c) => c.ok === false);
report.passed = failed.length === 0;
report.failed = failed.map((c) => c.id);
report.consoleErrors = report.consoleErrors.filter(
  (e) =>
    !/favicon|Download the React DevTools|status of 403/i.test(e)
);
report.consoleErrorCount = report.consoleErrors.length;

fs.writeFileSync(
  path.join(OUT, "ticket-scopes-report.json"),
  JSON.stringify(report, null, 2)
);
console.log(JSON.stringify(report, null, 2));
if (!report.passed || report.consoleErrorCount) process.exit(1);
console.log("OK");
