# WaterScience Helpdesk (Demo)

Calm Customer Care demo. `ODOO_WRITE_ENABLED=false` — changes stay local only.

## What you get

- **Inbox** — email tickets by Odoo helpdesk stages (New → Closed).
- **WhatsApp Console** — Odoo `ws_whatsapp_helpdesk_console` parity:
  - Tabs: **Open · Mine · Closed · Bot · Missed**
  - Managers also get **Unassigned** + **Agents** (load vs cap 7, Active/Away, CSAT Great 855 / Okay 321 / Not good 311)
  - Transfer with internal note, tag-required Close (unless exempt), Reopen ▾ Message/Templates, Create Ticket, Close → CSAT template + ticket
  - Agent Active pulls queued Unassigned FIFO up to cap; least-loaded auto-assign simulation
  - Settings (read-only): cap 7, business hours 09:30–18:30 IST
- **Dashboard** — team KPIs for managers; personal only for agents.

## Run

```bash
npm install && npm run build && PORT=43147 npm start
```

Demo logins (passwords in `.secrets/demo-accounts.env`, gitignored):

| Username   | Role                         |
|------------|------------------------------|
| `helpdesk` | Lead / console manager       |
| `prasad`   | Manager                      |
| `satya`    | Agent                        |
| `sairam`   | Agent                        |
| `pavithra` | Agent                        |
| `john`     | Agent                        |
| `koushik`  | Agent                        |

Snapshots: `data/whatsapp_snapshot.json`, `data/helpdesk_snapshot.json`.
