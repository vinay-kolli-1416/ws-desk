import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:43147";
const SECRETS = path.join(process.cwd(), ".secrets", "demo-accounts.env");
const OUT = process.env.ARTIFACT_DIR || "/cursor/stores/self/artifacts";

function pw() {
  const out = {};
  for (const line of fs.readFileSync(SECRETS, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i > 0) out[t.slice(0, i)] = t.slice(i + 1);
  }
  return out;
}

async function login(page, user, password) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.getByTestId("login-username").fill(user);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
  await page.waitForURL(/\/(tickets|whatsapp|dashboard)/, { timeout: 20000 });
}

const report = { checks: [], consoleErrors: [] };

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
page.on("console", (m) => {
  if (m.type() === "error") report.consoleErrors.push(m.text());
});
page.on("pageerror", (e) => report.consoleErrors.push(String(e)));

const passwords = pw();
await login(page, "helpdesk", passwords.helpdesk);

const api = await page.evaluate(async () => {
  const chat = await (await fetch("/api/whatsapp/7393")).json();
  const reasons = (chat.chat?.link_candidates || []).map((l) => l.reasons);
  const patelList = await (
    await fetch("/api/whatsapp?queue=needs_reply&q=Patel")
  ).json();
  const patel = (patelList.items || []).find(
    (i) => i.id === 11097 || /patel/i.test(i.display_name)
  );
  const waiting = await (await fetch("/api/whatsapp?queue=waiting")).json();
  const tickets = await (await fetch("/api/tickets?view=all_open")).json();
  const previews = [
    ...(waiting.items || []).map((i) => i.preview),
    ...(tickets.items || []).slice(0, 40).map((i) => i.preview),
    patel?.preview,
  ].filter(Boolean);
  return { reasons, patelPreview: patel?.preview || null, previews };
});

const reasonsOk = api.reasons.every(
  (r) => Array.isArray(r) && r.length === new Set(r).size && !r.join(" ").match(/Same phone · Same phone/)
);
report.checks.push({
  id: "deduped-reasons",
  sample: api.reasons[0],
  ok: reasonsOk && (api.reasons[0] || []).includes("Same phone"),
});

const addrLeak = /Floor|Sarkhej|Binori|Bsquare|Sindhu Bhavan|tradebulls/i.test(
  api.patelPreview || ""
);
report.checks.push({
  id: "patel-no-address-preview",
  preview: api.patelPreview,
  ok: Boolean(api.patelPreview) && !addrLeak,
});

const unmasked = api.previews.filter((p) => {
  if (/X/i.test(p)) return false;
  return /\d{8,}/.test(p) || /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(p);
});
report.checks.push({
  id: "previews-masked",
  unmaskedCount: unmasked.length,
  sample: unmasked.slice(0, 3),
  ok: unmasked.length === 0,
});

await page.goto(`${BASE}/whatsapp?id=7393`, { waitUntil: "networkidle" });
await page.waitForTimeout(600);
const bannerText = (await page.getByTestId("related-ticket-banner").textContent()) || "";
const sideReasons = await page.evaluate(() => {
  const els = [...document.querySelectorAll("aside section li p, [class*='Related']")];
  return els.map((e) => e.textContent || "").join(" | ");
});
report.checks.push({
  id: "ui-no-dup-same-phone",
  ok: !/Same phone · Same phone|Same phone · Same phone/.test(
    bannerText + " " + sideReasons
  ),
});

await page.goto(`${BASE}/whatsapp`, { waitUntil: "networkidle" });
await page.getByTestId("wa-queue-needs_reply").click();
await page.waitForTimeout(500);
const listText = (await page.getByTestId("wa-list").textContent()) || "";
report.checks.push({
  id: "ui-patel-list-no-address",
  ok: !/12th Floor|Sarkhej|Binori|Sindhu Bhavan/i.test(listText),
});

await browser.close();
report.consoleErrors = [...new Set(report.consoleErrors)].filter(
  (e) => !/favicon|React DevTools/i.test(e)
);
report.ok =
  report.checks.every((c) => c.ok) && report.consoleErrors.length === 0;
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(
  path.join(OUT, "playwright-preview-fix.json"),
  JSON.stringify(report, null, 2)
);
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);
