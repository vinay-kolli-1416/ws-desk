#!/usr/bin/env node
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const BASE = process.env.BASE_URL || "http://127.0.0.1:43147";
const OUT = process.env.SCREENSHOT_DIR || "/opt/cursor/artifacts";
const envPath = path.join(process.cwd(), ".env.local");
const env = Object.fromEntries(
  fs
    .readFileSync(envPath, "utf8")
    .split("\n")
    .filter((l) => l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1)];
    })
);
const password = env.HELPDESK_PASSWORD;
if (!password) {
  console.error("HELPDESK_PASSWORD missing in .env.local");
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });
const consoleErrors = [];

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});
page.on("pageerror", (err) => consoleErrors.push(String(err)));

async function shot(name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log("saved", file);
}

await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.fill('[data-testid="login-username"]', "helpdesk");
await page.fill('[data-testid="login-password"]', password);
await page.click('[data-testid="login-submit"]');
await page.waitForURL("**/inbox**", { timeout: 20000 });
await page.waitForSelector('[data-testid="inbox-workspace"]');
await page.waitForTimeout(800);
await shot("01-inbox.png");

// open first ticket
const first = page.locator('[data-testid^="inbox-item-"]').first();
await first.click();
await page.waitForSelector('[data-testid="conversation-pane"]');
await page.waitForTimeout(600);
await shot("02-ticket-conversation.png");

// AI suggest
await page.click('[data-testid="ai-suggest"]');
await page.waitForTimeout(1200);
await shot("03-composer-ai-suggest.png");

// WhatsApp view
await page.click('[data-testid="view-whatsapp"]');
await page.waitForTimeout(900);
const wa = page.locator('[data-testid^="inbox-item-w-"]').first();
if (await wa.count()) {
  await wa.click();
  await page.waitForTimeout(700);
}
await shot("04-whatsapp-chat.png");

// Dashboard
await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
await page.waitForSelector('[data-testid="dashboard"]');
await page.waitForTimeout(600);
await shot("05-dashboard.png");

// Mobile inbox
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/inbox`, { waitUntil: "networkidle" });
await page.waitForSelector('[data-testid="inbox-workspace"]');
await page.waitForTimeout(700);
await shot("06-mobile-inbox.png");

await browser.close();

const report = {
  base: BASE,
  consoleErrors,
  consoleErrorCount: consoleErrors.length,
  screenshots: [
    "01-inbox.png",
    "02-ticket-conversation.png",
    "03-composer-ai-suggest.png",
    "04-whatsapp-chat.png",
    "05-dashboard.png",
    "06-mobile-inbox.png",
  ],
};
fs.writeFileSync(path.join(OUT, "playwright-report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (consoleErrors.length) {
  console.error("Console errors detected");
  process.exit(2);
}
console.log("OK — 0 console errors");
