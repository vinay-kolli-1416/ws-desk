# WaterScience Helpdesk (Demo)

Calm Linear/Front-style Customer Care demo. `ODOO_WRITE_ENABLED=false` — changes stay local.

## What you get

- **Inbox** — email tickets by default (WhatsApp-origin tickets may appear with an icon). Tabs use real Odoo helpdesk stages for Customer Care: New, In Progress, Follow-Up Pending Customer, Follow-Up Pending Internal, On Hold, Return & Refund, plus Closed (Solved / Closed / Converted / Cancelled / Merged).
- **WhatsApp** — one conversation per customer per number (Main / APS), sessions merged with dividers. Tabs use Odoo console states: Needs Reply, Waiting on Customer, Missed, Bot Handling, Closed.
- **Details** — Stage / Priority / Assignee / Team labels, searchable Tags, Tickets + WhatsApp chats linked sections.
- **Dashboard** — four KPIs + chart; leads see team, agents see personal only.

## Run

```bash
npm install && npm run build && npm start   # :43147
```

Passwords: `.secrets/demo-accounts.env` (gitignored). Logins: `helpdesk` (lead), `satya` / `sairam` / `pavithra` / `john` / `koushik`.
