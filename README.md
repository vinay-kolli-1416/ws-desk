# WaterScience Helpdesk (Demo)

Calm Customer Care demo. `ODOO_WRITE_ENABLED=false` — changes stay local only.

## What you get

- **Inbox — Support Tickets views** (this slice):
  - **My Tickets** / **Support Tickets** / **All Tickets** (Odoo menu is “Support Ticket”)
  - My & All default to **Open**; Support shows every mentioned ticket (open + closed) with Open/Closed/All filters
  - Mentions from `data/ticket_mentions_snapshot.json` → `mentioned_user_ids` (72 tickets)
  - Edit/reply on My + Support; **All Tickets is read-only** unless assigned or @mentioned (API-enforced). Managers retain full edit.
  - Composer canned responses: type `:wsrefund` (Odoo) or `/wsrefund`
- **WhatsApp Console** and overview/Active-Away are present in the demo build but out of scope for this pass.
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
