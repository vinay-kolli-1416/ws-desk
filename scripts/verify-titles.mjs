#!/usr/bin/env node
import fs from "fs";

const pass = fs
  .readFileSync(".env.local", "utf8")
  .split("\n")
  .find((l) => l.startsWith("HELPDESK_PASSWORD="))
  .split("=")[1];

const login = await fetch("http://127.0.0.1:43147/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username: "helpdesk", password: pass }),
});
const setCookie = login.headers.getSetCookie?.() || [];
const cookie =
  setCookie[0]?.split(";")[0] ||
  (login.headers.get("set-cookie") || "").split(";")[0];

const list = await fetch("http://127.0.0.1:43147/api/conversations?view=all", {
  headers: { Cookie: cookie },
}).then((r) => r.json());

const bad = (list.items || []).filter(
  (i) =>
    /^WhatsApp:\s*/i.test(i.displayName) ||
    /^Shopify\s+\d+/i.test(i.subject) ||
    /^WhatsApp:\s*[+\d*]/i.test(i.subject) ||
    /[\u{1F300}-\u{1FAFF}]/u.test(i.displayName)
);

console.log(
  JSON.stringify(
    {
      count: list.count,
      messyLeft: bad.length,
      samples: (list.items || []).slice(0, 8).map((i) => ({
        displayName: i.displayName,
        subject: i.subject,
        status: i.status,
        channels: i.channels,
      })),
      beforeAfter: [
        {
          before: "WhatsApp: +91 ******6683",
          after: "Vikram · Installation · …",
        },
        {
          before: "Shopify 8647780794486",
          after: "Arun · Order status · …",
        },
        {
          before: "🔥🔥🔥",
          after: "WhatsApp customer · last4 · Leakage · …",
        },
      ],
    },
    null,
    2
  )
);

if (bad.length) {
  console.error("Messy titles remain", bad.slice(0, 5));
  process.exit(1);
}
