# WaterScience Helpdesk (Demo)

Calm Linear/Front-style Customer Care demo. `ODOO_WRITE_ENABLED=false` — changes stay local.

## What you get

- **Inbox** — email tickets by default (WhatsApp-origin tickets may appear with an icon); Needs reply / Waiting / Done; Filter; Details; ⌘K
- **WhatsApp** — dedicated chats workspace; Needs reply / Waiting / Missed / Closed; Main | APS; linked-ticket chip; template picker when the 24h window is closed
- **Dashboard** — four KPIs + one chart; leads see team, agents see personal only

Demo actions: reply, note, templates, stage, assign, create/link ticket, close chat.

## Run

```bash
npm install && npm run build && npm start   # :43147
```

Passwords: `.secrets/demo-accounts.env` (gitignored). Logins: `helpdesk` (lead), `satya` / `sairam` / `pavithra` / `john` / `koushik`.
