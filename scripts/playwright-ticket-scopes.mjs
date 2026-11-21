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
  if (!page.url().includes("/login")) {
    await page
      .goto(`${BASE}/api/auth/logout`, { waitUntil: "networkidle" })
      .catch(() => {});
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

function nameStarts(assignee, prefix) {
  return Boolean(
    assignee && String(assignee).toLowerCase().startsWith(prefix.toLowerCase())
  );
}

fs.mkdirSync(OUT, { recursive: true });
const pw = passwords();
const report = { checks: [], consoleErrors: [] };

try {
  fs.unlinkSync(path.join(process.cwd(), "data", "demo-overrides.json"));
} catch {
  /* ok */
}

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
});
const page = await ctx.newPage();
page.on("console", (m) => {
  if (m.type() === "error") report.consoleErrors.push(m.text());
});
page.on("pageerror", (e) => report.consoleErrors.push(String(e)));

// ——— John: Support has many not in My; Open default on My ———
await login(page, "john", pw.john);
await page.goto(`${BASE}/inbox`, { waitUntil: "networkidle" });
await page.waitForSelector('[data-testid="ticket-scope-tabs"]');

const johnMineOpen = await api(page, "GET", "/api/inbox?scope=mine&tab=open");
const johnMineAll = await api(page, "GET", "/api/inbox?scope=mine&tab=all");
const johnSupport = await api(page, "GET", "/api/inbox?scope=support&tab=all");
const johnMineIds = new Set(
  (johnMineAll.data.items || []).map((i) => i.primary_ticket_id)
);
const johnSupportOnly = (johnSupport.data.items || []).filter(
  (i) => !johnMineIds.has(i.primary_ticket_id)
);
report.checks.push({
  id: "john-mine-open-default-own",
  ok:
    johnMineOpen.status === 200 &&
    (johnMineOpen.data.items || []).every((i) =>
      nameStarts(i.assignee, "John")
    ) &&
    (johnMineOpen.data.items || []).every((i) => !i.stage_fold),
  openCount: johnMineOpen.data.items?.length,
  allMine: johnMineAll.data.items?.length,
});
report.checks.push({
  id: "john-support-many-not-mine",
  ok: johnSupportOnly.length > 10 && (johnSupport.data.items || []).length >= 50,
  support: johnSupport.data.items?.length,
  supportNotMine: johnSupportOnly.length,
});
report.checks.push({
  id: "john-scope-counts-match-defaults",
  ok:
    johnMineOpen.data.scopeCounts?.mine ===
      (johnMineOpen.data.items || []).length &&
    johnSupport.data.scopeCounts?.support ===
      (johnSupport.data.items || []).length &&
    (johnMineOpen.data.scopeCounts?.all ?? -1) ===
      (await api(page, "GET", "/api/inbox?scope=all&tab=open")).data.items
        ?.length,
  scopeCounts: johnMineOpen.data.scopeCounts,
});

await page.getByTestId("scope-mine").click();
await page.waitForTimeout(400);
await shot(page, "tickets-scope-mine-john.png");

// Stage filter is a compact dropdown (no horizontal scroll)
await page.getByTestId("stage-filter-button").click();
await page.waitForSelector('[data-testid="stage-filter-menu"]', {
  timeout: 5000,
});
const hasHScroll = await page.evaluate(() => {
  const el = document.querySelector('[data-testid="stage-filter"]');
  if (!el) return true;
  return el.scrollWidth > el.clientWidth + 1;
});
report.checks.push({
  id: "john-stage-dropdown-no-hscroll",
  ok: !hasHScroll,
  hasHScroll,
});
await shot(page, "tickets-stage-dropdown-john.png");
await page.getByTestId("tab-open").click();
await page.waitForTimeout(300);

await page.getByTestId("scope-support").click();
await page.waitForTimeout(500);
const supportLabel = await page.getByTestId("stage-filter-button").innerText();
report.checks.push({
  id: "john-support-defaults-all-stages",
  ok: /Stage:\s*All/i.test(supportLabel),
  label: supportLabel,
});
await shot(page, "tickets-scope-support-john.png");

await page.getByTestId("scope-all").click();
await page.waitForTimeout(400);
const allLabel = await page.getByTestId("stage-filter-button").innerText();
report.checks.push({
  id: "john-all-defaults-open",
  ok: /Stage:\s*Open/i.test(allLabel),
  label: allLabel,
});
await shot(page, "tickets-scope-all-john.png");

// Vidhi is assigned to Sairam but John is @mentioned → editable is correct
const vidhiMeta = await api(page, "GET", "/api/inbox/t-23626");
report.checks.push({
  id: "vidhi-john-mentioned-editable",
  ok:
    (vidhiMeta.data.conversation?.tickets?.[0]?.mentioned_user_ids || []).includes(
      157
    ) && vidhiMeta.data.conversation?.can_edit === true,
  mentions: vidhiMeta.data.conversation?.tickets?.[0]?.mentioned_user_ids,
  can_edit: vidhiMeta.data.conversation?.can_edit,
});

// Foreign (not assigned to John, not mentioned) → read-only
const johnAll = await api(page, "GET", "/api/inbox?scope=all&tab=all");
const johnMentionIds = new Set(
  (johnSupport.data.items || []).map((i) => i.primary_ticket_id)
);
const foreign = (johnAll.data.items || []).find(
  (i) =>
    i.primary_ticket_id &&
    !johnMineIds.has(i.primary_ticket_id) &&
    !johnMentionIds.has(i.primary_ticket_id) &&
    i.can_edit === false
);
report.checks.push({
  id: "john-all-has-readonly-foreign",
  ok: Boolean(foreign),
  foreign: foreign
    ? { id: foreign.primary_ticket_id, assignee: foreign.assignee }
    : null,
});

// Prefer Anoop (WA-linked closed) for history screenshot; else any foreign
const anoop =
  (johnAll.data.items || []).find(
    (i) =>
      i.primary_ticket_id === 26691 &&
      i.can_edit === false
  ) ||
  (johnAll.data.items || []).find(
    (i) =>
      String(i.display_name || "").toLowerCase() === "anoop" &&
      i.can_edit === false
  );
const readonlyTarget = anoop || foreign;

if (readonlyTarget) {
  await page.goto(
    `${BASE}/inbox?ticket=${readonlyTarget.primary_ticket_id}&scope=all&tab=all`,
    { waitUntil: "networkidle" }
  );
  await page.waitForSelector('[data-testid="readonly-banner"]', {
    timeout: 15000,
  });
  await page.waitForSelector('[data-testid="composer-readonly"]', {
    timeout: 5000,
  });

  const addTagVisible = await page
    .getByTestId("header-add-tag")
    .isVisible()
    .catch(() => false);
  const statusSelectVisible = await page
    .getByTestId("status-select")
    .isVisible()
    .catch(() => false);
  const waCard = await page
    .getByTestId("linked-wa-card")
    .isVisible()
    .catch(() => false);
  const emailCards = await page.locator('[data-testid="timeline-message"]').count();
  const bubbleGreen = await page.locator(".bg-\\[\\#DCF8C6\\]").count();
  const detail = await api(
    page,
    "GET",
    `/api/inbox/t-${readonlyTarget.primary_ticket_id}`
  );
  const apiTimeline = (detail.data.conversation?.timeline || []).filter(
    (m) => !m.is_system
  );
  const waInTimeline = apiTimeline.some((m) => m.channel === "whatsapp");

  report.checks.push({
    id: "john-readonly-hides-edit-affordances",
    ok: !addTagVisible && !statusSelectVisible,
    addTagVisible,
    statusSelectVisible,
  });
  report.checks.push({
    id: "john-readonly-shows-history",
    ok: (waCard || emailCards > 0) && !waInTimeline && bubbleGreen === 0,
    waCard,
    emailCards,
    waInTimeline,
    bubbleGreen,
    ticket: readonlyTarget.primary_ticket_id,
  });
  await shot(page, "tickets-readonly-john.png");

  const patch403 = await api(
    page,
    "PATCH",
    `/api/tickets/${readonlyTarget.primary_ticket_id}`,
    { priority: 2 }
  );
  const msg403 = await api(
    page,
    "POST",
    `/api/tickets/${readonlyTarget.primary_ticket_id}/messages`,
    { body: "should fail", internal: false }
  );
  report.checks.push({
    id: "john-readonly-api-403",
    ok: patch403.status === 403 && msg403.status === 403,
    patch: patch403.status,
    message: msg403.status,
  });
}

// John can edit a Support-only ticket
const supportEditable = johnSupportOnly[0];
if (supportEditable) {
  const reply = await api(
    page,
    "POST",
    `/api/tickets/${supportEditable.primary_ticket_id}/messages`,
    { body: "Thanks — reviewing (demo Support).", internal: false }
  );
  report.checks.push({
    id: "john-support-can-reply",
    ok: reply.status === 200,
    status: reply.status,
    ticket: supportEditable.primary_ticket_id,
  });
}

// Canned : trigger + History chatter on an editable My ticket with messages
const johnOpenMine = (johnMineOpen.data.items || [])[0] || supportEditable;
if (johnOpenMine) {
  await page.goto(`${BASE}/inbox?ticket=${johnOpenMine.primary_ticket_id}`, {
    waitUntil: "networkidle",
  });
  await page.waitForSelector('[data-testid="composer-input"]', {
    timeout: 10000,
  });
  await page.getByTestId("composer-input").fill(":ws");
  await page.waitForSelector('[data-testid="email-canned-menu"]', {
    timeout: 5000,
  });
  report.checks.push({
    id: "john-canned-colon-menu",
    ok: true,
  });
  await shot(page, "tickets-canned-colon-john.png");

  // Live stage change on John's own ticket → history appends
  const ownId = johnOpenMine.primary_ticket_id;
  const beforeOwn = await api(page, "GET", `/api/inbox/t-${ownId}`);
  const beforeCount = beforeOwn.data.conversation?.history?.length || 0;
  const stageSelect = page.getByTestId("status-select");
  if (await stageSelect.isVisible().catch(() => false)) {
    const current = await stageSelect.inputValue();
    const next = current === "On Hold" ? "In Progress" : "On Hold";
    await stageSelect.selectOption(next);
    await page.waitForTimeout(700);
  }
  const afterOwn = await api(page, "GET", `/api/inbox/t-${ownId}`);
  const afterOwnCount = afterOwn.data.conversation?.history?.length || 0;
  report.checks.push({
    id: "john-history-live-stage-append",
    ok:
      afterOwnCount > beforeCount &&
      (afterOwn.data.conversation?.history || []).some((h) => h.kind === "stage"),
    beforeCount,
    afterCount: afterOwnCount,
  });

  // Ticket with real Odoo stage + assignee tracking (27650)
  const odooId = 27650;
  await page.goto(`${BASE}/inbox?ticket=${odooId}`, {
    waitUntil: "networkidle",
  });
  await page.waitForSelector('[data-testid="view-history"]', {
    timeout: 10000,
  });
  await page.getByTestId("view-history").click();
  await page.waitForSelector('[data-testid="history-list"]', { timeout: 5000 });
  const odooHist = await api(page, "GET", `/api/inbox/t-${odooId}`);
  const hist = odooHist.data.conversation?.history || [];
  const odooStage = hist.filter(
    (h) => h.source === "odoo" && h.kind === "stage"
  );
  const odooAssignee = hist.filter(
    (h) => h.source === "odoo" && h.kind === "assignee"
  );
  const pageText = await page.locator('[data-testid="history-list"]').innerText();
  report.checks.push({
    id: "john-history-odoo-tracking",
    ok:
      odooStage.length >= 1 &&
      odooAssignee.length >= 1 &&
      /Stage:.*→/i.test(pageText) &&
      /Assigned to:.*→/i.test(pageText),
    odooStage: odooStage.length,
    odooAssignee: odooAssignee.length,
    sample: [...odooStage, ...odooAssignee].slice(0, 3).map((h) => h.summary),
  });
  await shot(page, "tickets-history-odoo-tracking.png");

  // Rich chatter still has emails + Odoo stages
  const richId = 7559;
  await page.goto(`${BASE}/inbox?ticket=${richId}`, {
    waitUntil: "networkidle",
  });
  await page.waitForSelector('[data-testid="view-history"]', { timeout: 10000 });
  await page.getByTestId("view-history").click();
  await page.waitForSelector('[data-testid="history-list"]', { timeout: 5000 });
  const richHist = await api(page, "GET", `/api/inbox/t-${richId}`);
  const kinds = (richHist.data.conversation?.history || []).map((h) => h.kind);
  const sources = (richHist.data.conversation?.history || []).map(
    (h) => h.source
  );
  const rowCount = await page.locator("[data-history-kind]").count();
  report.checks.push({
    id: "john-history-chatter",
    ok:
      rowCount >= 5 &&
      kinds.includes("email_in") &&
      sources.includes("odoo") &&
      (kinds.includes("sla") ||
        kinds.includes("email_out") ||
        kinds.includes("note")),
    rowCount,
    sampleKinds: [...new Set(kinds)].slice(0, 8),
  });
  await shot(page, "tickets-history-chatter-john.png");

  // —— Email-style conversation (pure email ticket with note) ——
  const emailId = 25558; // Felix — replies + notes, no WA link
  await page.goto(`${BASE}/inbox?ticket=${emailId}`, {
    waitUntil: "networkidle",
  });
  await page.waitForSelector('[data-testid="email-thread"]', { timeout: 10000 });
  const emailKinds = await page.locator("[data-email-kind]").evaluateAll((els) =>
    els.map((e) => e.getAttribute("data-email-kind"))
  );
  const noBubbles = (await page.locator(".bg-\\[\\#DCF8C6\\]").count()) === 0;
  report.checks.push({
    id: "email-thread-style",
    ok:
      noBubbles &&
      emailKinds.includes("in") &&
      emailKinds.includes("out") &&
      emailKinds.includes("note"),
    emailKinds: [...new Set(emailKinds)],
    noBubbles,
  });
  await shot(page, "tickets-email-thread-felix.png");

  // Composer fields
  if (await page.getByTestId("composer-input").isVisible().catch(() => false)) {
    await page.getByTestId("composer-reply").click().catch(() => {});
    await page.getByTestId("composer-input").click();
    const hasTo = await page.getByTestId("composer-to").isVisible();
    const hasSubject = await page.getByTestId("composer-subject").isVisible();
    report.checks.push({
      id: "email-composer-fields",
      ok: hasTo && hasSubject,
      hasTo,
      hasSubject,
    });
    await shot(page, "tickets-email-composer.png");
  } else {
    // Open an editable ticket for composer shot
    await page.goto(
      `${BASE}/inbox?ticket=${johnOpenMine.primary_ticket_id}`,
      { waitUntil: "networkidle" }
    );
    await page.waitForSelector('[data-testid="composer-input"]', {
      timeout: 10000,
    });
    const hasTo = await page.getByTestId("composer-to").isVisible();
    report.checks.push({
      id: "email-composer-fields",
      ok: hasTo,
      hasTo,
    });
    await shot(page, "tickets-email-composer.png");
  }

  // Vidhi WA-linked: single WA card, no chat bubbles in Conversation
  const vidhiId = 23626;
  await page.goto(`${BASE}/inbox?ticket=${vidhiId}`, {
    waitUntil: "networkidle",
  });
  await page.waitForSelector('[data-testid="email-thread"]', { timeout: 10000 });
  const vidhiWa = await page.getByTestId("linked-wa-card").count();
  const vidhiBubbles = await page.locator(".bg-\\[\\#DCF8C6\\]").count();
  const vidhiEmails = await page.locator("[data-email-kind]").count();
  const vidhiDetail = await api(page, "GET", `/api/inbox/t-${vidhiId}`);
  const vidhiHistWa = (vidhiDetail.data.conversation?.history || []).filter(
    (h) => h.kind === "whatsapp"
  );
  report.checks.push({
    id: "vidhi-wa-card-not-bubbles",
    ok: vidhiWa === 1 && vidhiBubbles === 0 && vidhiEmails > 0,
    vidhiWa,
    vidhiBubbles,
    vidhiEmails,
  });
  report.checks.push({
    id: "history-wa-collapsed-session",
    ok: vidhiHistWa.length <= 2 && vidhiHistWa.length >= 1,
    waHistoryEntries: vidhiHistWa.length,
    sample: vidhiHistWa[0]?.summary,
  });
  await shot(page, "tickets-vidhi-wa-card.png");
} else {
  report.checks.push({ id: "john-canned-colon-menu", ok: false });
  report.checks.push({ id: "john-history-chatter", ok: false });
  report.checks.push({ id: "john-history-live-stage-append", ok: false });
  report.checks.push({ id: "john-history-odoo-tracking", ok: false });
  report.checks.push({ id: "email-thread-style", ok: false });
  report.checks.push({ id: "email-composer-fields", ok: false });
  report.checks.push({ id: "vidhi-wa-card-not-bubbles", ok: false });
  report.checks.push({ id: "history-wa-collapsed-session", ok: false });
}

// ——— Prasad: Open My is 0; Support many ———
await login(page, "prasad", pw.prasad);
await page.goto(`${BASE}/inbox`, { waitUntil: "networkidle" });
await page.waitForSelector('[data-testid="ticket-scope-tabs"]');

const prasadMineOpen = await api(page, "GET", "/api/inbox?scope=mine&tab=open");
const prasadSupport = await api(
  page,
  "GET",
  "/api/inbox?scope=support&tab=all"
);
report.checks.push({
  id: "prasad-mine-open-zero",
  ok:
    prasadMineOpen.status === 200 &&
    (prasadMineOpen.data.items || []).length === 0,
  openCount: prasadMineOpen.data.items?.length,
});
report.checks.push({
  id: "prasad-support-many",
  ok: (prasadSupport.data.items || []).length >= 50,
  support: prasadSupport.data.items?.length,
});

await page.getByTestId("scope-mine").click();
await page.waitForTimeout(400);
await shot(page, "tickets-scope-mine-prasad.png");
await page.getByTestId("scope-support").click();
await page.waitForTimeout(500);
await shot(page, "tickets-scope-support-prasad.png");

// ——— Satya: My Tickets own-only; All foreign read-only ———
await login(page, "satya", pw.satya);
await page.goto(`${BASE}/inbox`, { waitUntil: "networkidle" });
await page.waitForSelector('[data-testid="ticket-scope-tabs"]');

const satyaMine = await api(page, "GET", "/api/inbox?scope=mine&tab=open");
const satyaMineOk =
  satyaMine.status === 200 &&
  (satyaMine.data.items || []).length > 0 &&
  (satyaMine.data.items || []).every((i) => nameStarts(i.assignee, "Satya"));
report.checks.push({
  id: "satya-mine-only-own",
  ok: satyaMineOk,
  count: satyaMine.data.items?.length,
});
await page.getByTestId("scope-mine").click();
await page.waitForTimeout(400);
await shot(page, "tickets-scope-mine-satya.png");

const satyaSupport = await api(
  page,
  "GET",
  "/api/inbox?scope=support&tab=all"
);
report.checks.push({
  id: "satya-support-from-snapshot",
  ok: (satyaSupport.data.items || []).length >= 10,
  count: satyaSupport.data.items?.length,
});
await page.getByTestId("scope-support").click();
await page.waitForTimeout(400);
await shot(page, "tickets-scope-support-satya.png");

const satyaAll = await api(page, "GET", "/api/inbox?scope=all&tab=all");
const satyaMineIds = new Set(
  (
    await api(page, "GET", "/api/inbox?scope=mine&tab=all")
  ).data.items?.map((i) => i.primary_ticket_id) || []
);
const satyaMentionIds = new Set(
  (satyaSupport.data.items || []).map((i) => i.primary_ticket_id)
);
const satyaForeign = (satyaAll.data.items || []).find(
  (i) =>
    !satyaMineIds.has(i.primary_ticket_id) &&
    !satyaMentionIds.has(i.primary_ticket_id) &&
    i.can_edit === false
);
report.checks.push({
  id: "satya-all-has-foreign",
  ok: Boolean(satyaForeign),
  foreign: satyaForeign
    ? { id: satyaForeign.primary_ticket_id, assignee: satyaForeign.assignee }
    : null,
});
await page.getByTestId("scope-all").click();
await page.waitForTimeout(400);
await shot(page, "tickets-scope-all-satya.png");

if (satyaForeign) {
  await page.goto(
    `${BASE}/inbox?ticket=${satyaForeign.primary_ticket_id}&scope=all&tab=all`,
    { waitUntil: "networkidle" }
  );
  await page.waitForSelector('[data-testid="readonly-banner"]', {
    timeout: 15000,
  });
  await shot(page, "tickets-readonly-satya.png");
  const patch403 = await api(
    page,
    "PATCH",
    `/api/tickets/${satyaForeign.primary_ticket_id}`,
    { priority: 2 }
  );
  const msg403 = await api(
    page,
    "POST",
    `/api/tickets/${satyaForeign.primary_ticket_id}/messages`,
    { body: "should fail", internal: false }
  );
  report.checks.push({
    id: "satya-readonly-api-403",
    ok: patch403.status === 403 && msg403.status === 403,
    patch: patch403.status,
    message: msg403.status,
  });
}

await ctx.close();
await browser.close();

const failed = report.checks.filter((c) => c.ok === false);
report.passed = failed.length === 0;
report.failed = failed.map((c) => c.id);
report.consoleErrors = report.consoleErrors.filter(
  (e) => !/favicon|Download the React DevTools|status of 403/i.test(e)
);
report.consoleErrorCount = report.consoleErrors.length;

fs.writeFileSync(
  path.join(OUT, "ticket-scopes-report.json"),
  JSON.stringify(report, null, 2)
);
console.log(JSON.stringify(report, null, 2));
if (!report.passed || report.consoleErrorCount) process.exit(1);
console.log("OK");
