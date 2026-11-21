# WaterScience Helpdesk (Demo)

External helpdesk for WaterScience Customer Care — separate **Tickets** and **WhatsApp** workspaces plus a role-aware **Dashboard**. Demo only: `ODOO_WRITE_ENABLED=false`, all writes go to a local override store.

## Workspaces

| Screen | What it does |
|--------|----------------|
| **Tickets** | Real Odoo stages (New → … → Return & Refund → Solved/Closed), list + kanban, SLA policy lines, grouped tags, linked WhatsApp, merge / assign / priority / reply / note |
| **WhatsApp** | Needs Reply / Waiting / Missed / Bot / Closed · Main/APS accounts · 24h window lock + utility templates · related-ticket banner |
| **Dashboard** | Lead: team KPIs, stage bars, agent workload, Bot CSAT. Agent: personal stats only |

## Run

```bash
cp .env.example .env.local   # optional
# Passwords live in .secrets/demo-accounts.env (gitignored)
npm install
npm run build
npm start                    # http://127.0.0.1:43147
```

### Demo logins

| Username | Role |
|----------|------|
| `helpdesk` | Team lead |
| `satya` · `sairam` · `pavithra` · `john` · `koushik` | Agents |

## Data

Refreshed masked snapshots in `data/`:

- `helpdesk_snapshot.json` — 342 tickets, stages, SLA, tag taxonomy, 66 canned responses, 21 mail templates
- `whatsapp_snapshot.json` — 138 chats with `chat_status`, `window_status`, `link_candidates`, templates

Local mutations: `data/demo-overrides.json` (gitignored).

## Scripts

| Script | Purpose |
|--------|---------|
| `npm run build` / `npm start` | Production on port 43147 |
| `node scripts/playwright-rebuild.mjs` | RBAC + UX smoke test |
