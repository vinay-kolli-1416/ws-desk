# WaterScience Helpdesk (Phase 1 Demo)

Clean agent workspace for WaterScience Customer Care (Bengaluru water purifiers & softeners). Replaces the cluttered Odoo 18 Helpdesk UI for day-to-day ticket + WhatsApp triage.

**Demo only:** nothing is sent to customers or production Odoo. `ODOO_WRITE_ENABLED=false` keeps all writes in a local override store.

## Features

- **One customer = one conversation** — email tickets + WhatsApp chats merge into a single timeline (match by phone/name), with a channel icon per message
- **Clean titles** — never show raw Odoo names like `WhatsApp: 9188…` or `Shopify 8647…`; show first name + short subject from tag/first message
- **Simple statuses** — Odoo stages map to Open / Waiting on customer / Waiting on us / Done (original stage stays in details)
- **Quiet by default** — system/stage-change noise hidden; optional “Show activity” toggle
- Unified Inbox views: My open, Unassigned, SLA / due today, Waiting on customer/us, Return & Refund, WhatsApp, All
- Keyboard: `j`/`k` navigate, `r` reply, `n` note, `e` done
- Composer: Reply vs Note, templates, **AI suggest** (templates; Gemini if `GEMINI_API_KEY` set)
- **Role-based demo logins** — lead (`helpdesk`) sees the full team inbox/dashboard and can filter by agent; agents (Satya, Sairam, Pavithra, John, Koushik) only see their assigned tickets plus an **Unassigned queue**, with a personal dashboard (server-enforced)
- Dashboard: personal or team metrics; avg first response shown as readable duration (e.g. `16h 13m`)
- Adapter layer (`SnapshotOdooAdapter` + stubbed `XmlRpcOdooAdapter`) for Phase 2 live XML-RPC

### Before → after (Odoo naming pain)

| Raw Odoo title | What agents see |
|----------------|-----------------|
| `WhatsApp: +91 ******6683` | **Vikram** — `Installation · Need installation slot this week` |
| `Shopify 8647780794486` | **Arun** — `Order status · Where is my order?` |
| `🔥🔥🔥` | **WhatsApp customer · 5437** — subject from tag/first message |

## Run locally

```bash
cp .env.example .env.local   # or use existing .env.local
npm install
npm run build
npm start                    # http://127.0.0.1:43147
```

Dev server: `npm run dev`

### Login (demo accounts)

| Username | Role |
|----------|------|
| `helpdesk` | Team lead (full team view) |
| `satya` · `sairam` · `pavithra` · `john` · `koushik` | Agents (own tickets + Unassigned queue) |

Passwords are generated into **`.secrets/demo-accounts.env`** (gitignored). Do not commit or paste them into chat.

## Data

**Real masked Odoo snapshots** in `data/` (not synthetic):

- `helpdesk_snapshot.json` — teams, stages, tags, ~299 tickets with message threads
- `whatsapp_snapshot.json` — 80 recent WhatsApp chats

Field mapping from Odoo tuples (`team_id: [id, name]`, etc.) happens in `src/lib/normalize-snapshots.ts`.

Local demo mutations only: `data/demo-overrides.json` (gitignored). Nothing writes to Odoo.

## Scripts

| Script | Purpose |
|--------|---------|
| `npm run build` | Production build |
| `npm start` | Serve on port 43147 |
| `npm run screenshots` | Playwright screenshots + console check |

## Phase 2 (not enabled)

Set Odoo XML-RPC credentials and `ODOO_WRITE_ENABLED=true` only after wiring `XmlRpcOdooAdapter`. Live reads must go through `RateLimitedCache` (TTL + token bucket) to avoid flooding Odoo.
