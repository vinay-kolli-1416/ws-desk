# Audit Progress Log

Read-only discovery. Nothing in this phase touched production, modified the
reference Odoo source, installed packages, or started any service.

## 2026-12-08 — Phase 1 + Phase 2 (partial)

### Confirmed findings

- **Reference Odoo repo location**: `C:\Users\vinay\Downloads\odoo18\waterscience-odoo-WaterScience_Live`
  - Current branch: `feature/whatsapp-lead-qual`
  - HEAD commit: `acac8efae66a50f0c4c5a858096163de670e0692` — "cs-dashboard-app: remove Total/Closed/Open stat tiles from Transcripts" (2026-12-05)
  - This branch has **uncommitted local changes** (`crm-dashboard/.gitignore`, `crm-dashboard/.vercel/project.json`, `crm-dashboard/api/shopify-worker-sync.js`, etc.) — not touched, not inspected further, unrelated to this audit's scope (CRM/Shopify, not Helpdesk/WhatsApp).
  - Did not switch branches or stage/commit anything.

- **Architecture correction (important)**: the real agent console is **not** plain JSON-RPC from browser to Odoo, as previously assumed. The actual chain is:
  1. Browser (`whatsapp-console-app`, a Vite/React SPA) calls its own same-origin endpoint `POST /api/console`.
  2. That's a Vercel serverless function (`whatsapp-console-app/api/console.js`) which is a thin allow-listed proxy. It forwards to `https://waterscience.odoo.com/ws_console_v2/<route>` with a server-side-only shared secret header (`X-WS-Console-Secret`, from env var `WS_CONSOLE_API_SECRET`), adding short in-memory caching for `queue` (2s) and `channels` (30s).
  3. `/ws_console_v2/*` is a **custom Odoo HTTP controller**, not Odoo's standard web/JSON-RPC2 endpoint.
  4. `cs-dashboard-app` (the manager analytics app) uses the exact same proxy pattern, same env vars, same `/ws_console_v2/*` base, different allow-listed routes (`login`, `dashboard`, `transcripts_list`, `thread`, `set_manager_feedback`).

- **Found the controller's source** (previously missing from the 8 addons I'd listed): it lives in a 9th addon, **`ws_whatsapp_helpdesk_console`** (manifest name "WaterScience WhatsApp Helpdesk Console", version `18.0.1.8.55`). It does **not exist in the main checkout's working tree** — it only exists inside a separate git worktree at:
  `C:\Users\vinay\Downloads\odoo18\waterscience-odoo-WaterScience_Live\.claude\worktrees\cs-dashboard-agent-filter`
  - Worktree branch: `fix/cs-dashboard-agent-filter`
  - HEAD commit: `253b3b9162c67534f6fa475f85508fde2821e3ff` — "[FIX] ws_whatsapp_helpdesk_console: honour agent filter on CS dashboard" (2026-11-10), working tree clean.
  - Depends on: `mail`, `helpdesk`, `whatsapp` (Odoo's own official WhatsApp integration module), `ws_whatsapp_bot`, `ws_helpdesk_customization`.
  - **This module also ships its own native-Odoo-backend UI** (JS/XML/SCSS assets under `web.assets_backend`) — i.e. there may be *two* parallel agent-console UIs: the standalone React app, and a native Odoo backend screen built by the same addon. This needs visual confirmation once a local instance is running (Phase 3+), not yet seen running.
  - Key model files present: `helpdesk_agent_roster.py`, `helpdesk_ticket.py`, `mail_message.py`, `whatsapp_account.py`, `whatsapp_bot_session.py`, `whatsapp_bot_session_escalation.py`, `whatsapp_chat_cap.py` — not yet read in full (next step).
  - Has its own test suite (11 test files) — useful as a second source of truth for expected behavior, not yet read.

- **`whatsapp-console-app` structure** (`whatsapp-console-app/src/`):
  - `pages/Console.jsx` — main agent console screen (tabs: Open, Queue, Bot Handoff, Mine, Bot, Missed, Closed-with-3-way-breakdown — already captured in full in an earlier audit pass).
  - `pages/Login.jsx` — login screen.
  - `api/console.js` — the `/api/console` browser-side client described above; every call after login carries `agent_user_id` from `localStorage`.
  - `api/supabaseClient.js` — a Supabase client is present in dependencies (`@supabase/supabase-js`); **not yet determined what it's used for** (candidates: realtime push notifications, presence, or an unrelated leftover — needs a read of this file and its call sites, not done yet).
  - `context/AuthContext.jsx`, `context/ToastContext.jsx` — standard React context providers.
  - `components/AssigneePicker.jsx`, `CreateTicketModal.jsx`, `CustomerInfoPanel.jsx`, `HeaderTagPicker.jsx`.
  - `utils/notificationSound.js`.
  - No local `.env` file present in this app's own directory; env vars (`ODOO_BASE_URL`, `WS_CONSOLE_API_SECRET`) are Vercel-side only (serverless function `api/console.js`), not needed by the Vite dev server itself unless running `vercel dev`.

- **`cs-dashboard-app`**: shares the identical `api/console.js` proxy pattern (same two env vars, same `/ws_console_v2` base). Not yet inspected for component-level overlap with the WhatsApp console (e.g. shared design system, shared auth) — flagged for Phase 2 continuation.

- **Local dev/setup documentation**: searched the whole reference-repo root for README/env-example/docker-compose files. Found:
  - `backups/README.md` (repo-root level — purpose not yet read)
  - `cs-dashboard-app/.env.local` and `razorpay-reconciliation/.env.local` exist (not opened/read — may contain secrets; flagged, not inspected)
  - `demo-agent-app/.env.example` exists — **this is likely the best lead for local-env variable names**; not yet opened.
  - No `docker-compose.yml` found anywhere in the repo.
  - No README specific to "how to run Odoo + this addon set locally" found yet at the root or in `ws_whatsapp_helpdesk_console`, `ws_whatsapp_bot`, or the other 6 originally-identified addons.
  - A root-level `Dockerfile` and `requirements.txt` exist (noted in a prior session) but have **not yet been opened/read** — still pending.

- **`cs-dashboard-app` structure confirmed**: `src/pages/Dashboard.jsx`, `Login.jsx`, `TabHealth.jsx`, `Transcripts.jsx`; `src/components/CountUp.jsx`, `ThemeToggle.jsx`; own `src/api/console.js` (same proxy pattern) and own `src/context/AuthContext.jsx` — **not a shared package with `whatsapp-console-app`**; both apps duplicate their own copies of the auth context and console-proxy client rather than sharing one. No Supabase dependency here (dashboard doesn't need realtime push). Uses `recharts` for charts. `npm run dev` → `vite` (same as the console app). Confirms there is currently no shared component library between the two standalone frontends — a Phase 7 architecture consideration if the new app wants to absorb both.

- **Local-run feasibility — headline finding**: this repo cannot run Odoo locally as-is. The root `Dockerfile` is for a Playwright test dashboard (not Odoo), and the root `requirements.txt` is explicitly commented "Python dependencies for Odoo.sh build" — i.e. Odoo itself is hosted on **Odoo.sh**, not run from this checkout. No `odoo-bin`, `*.conf`, or `docker-compose.yml` exists anywhere in the repo. Full detail and the env-var table for the two standalone apps is in `setup-report.md` (same folder). This needs your decision before Phase 3: target an Odoo.sh Staging branch as the "local" environment, or stand up a from-scratch local Odoo install (not automated by anything in this repo).

## 2026-12-08 — Phase 3: local Odoo instance (user-directed: "Build local Odoo")

### Confirmed findings

- **A fully configured local Odoo 18 instance already existed** on this machine — not built from scratch. Found at:
  - Odoo core: `C:\Users\vinay\Downloads\odoo18\odoo18` (git checkout, has its own `.venv`, not used by the run — the run script uses the system Python 3.12 install directly)
  - Config: `C:\Users\vinay\Downloads\odoo18\odoo18\odoo.conf` — `db_name = waterscience_live_local`, `http_port = 8017`, `db_user = odoo` / `db_password = odoo` (local dev-only Postgres role, not a secret worth protecting), `addons_path` = `sid-bot-addons`, `waterscience-odoo-prod`, `odoo18/ent18` (Enterprise), `odoo18/addons` (Community) — **four locations**, in that priority order.
  - Start script: `C:\Users\vinay\Downloads\odoo18\restart_sid_bot_local.ps1` (stops anything on :8017, patches one module's installed-version row directly in Postgres to avoid a known stale-view upgrade bug, then starts `odoo-bin -c odoo.conf -d waterscience_live_local`).
  - Data dir: `C:\Users\vinay\Downloads\odoo18\odoo-data` (filestore, sessions, prior run logs — evidence this has been run and used extensively before, e.g. with ngrok for webhook testing).
  - **The addons_path points at `waterscience-odoo-prod`, not the `waterscience-odoo-WaterScience_Live` repo** I'd been auditing — a separate local clone, currently in detached-HEAD state at commit `0a29bd5` ("[IMP] ws_airtel_iq_sms: optional proxy URL..." 2026-11-23). This clone **does** contain `ws_whatsapp_helpdesk_console` directly (no separate worktree needed, unlike `waterscience-odoo-WaterScience_Live`) — i.e. this is the more complete/current local source for the actual running system.
  - PostgreSQL 17 was already installed and running as a Windows service (`postgresql`) — not installed by me.

- **Started the existing instance successfully** via its own restart script. Confirmed serving: `GET /odoo/login` → `302` → `/web/login` (HTTP, via curl; verified twice). Did not create any database, did not run `-i`/`-u` module install/upgrade, did not change `odoo.conf`.

- **Non-fatal startup error, diagnosed, not fixed**: `psycopg2.errors.UndefinedFile: could not load library ".../unaccent.dll": An Application Control policy has blocked this file.` Root cause: Windows **Smart App Control** is enabled and enforcing (`VerifiedAndReputablePolicyState: 1` in registry) on this machine, and it's blocking Postgres's bundled `unaccent.dll` as an unrecognized binary. This happened inside an unrelated custom module's (`ws_product_skills`) `_register_hook`, calling `product.product.search()`. The server still booted and serves `/web/login` normally — **not fixed, and deliberately not touched**: Smart App Control is a whole-machine security feature that, once enabled, Windows only lets you fully disable via OS reset, not a scoped exception — too broad a change to make for a local dev quirk without you explicitly asking for it. Flagging as a known limitation: any Odoo feature relying on Postgres's `unaccent` (fuzzy/accent-insensitive search) may fail; Helpdesk/WhatsApp console testing hasn't hit this yet.

- Could not get a visual browser-pane check of the login page this pass — the built-in browser pane's localhost access needs an in-app approval prompt, and this session wasn't in an open window to show it. Verified via `curl` instead (sufficient for read-only structural checks; a prior session).

### Not yet done (explicitly incomplete, not to be assumed)

- Have not opened `demo-agent-app/.env.example`, root `Dockerfile`, or `requirements.txt` yet — needed to write the setup-report's command list.
- Have not read `ws_whatsapp_helpdesk_console`'s models (`whatsapp_bot_session.py`, `whatsapp_chat_cap.py`, etc.) or its views/XML.
- Have not inspected `cs-dashboard-app`'s own `src/` tree for shared components.
- Have not confirmed whether the native-Odoo-backend UI shipped by this addon is actually used by real agents today, or is dead/in-progress code — requires either a running instance or a closer read of the JS action file (`whatsapp_console_action.js`).
- Have not re-confirmed the originally-identified 8 addons' full contents beyond directory names, except `ws_helpdesk_suite` and `ws_whatsapp_helpdesk`'s controller files (grepped only for `@http.route`).
- No local Odoo instance has been started. No database has been restored. Everything above is static source reading only.

### Assumptions vs. confirmed (explicit separation)

| Item | Status |
|---|---|
| `/ws_console_v2/*` is the real controller both standalone apps use | **Confirmed** (read source on both sides) |
| `WS_CONSOLE_API_SECRET` / `ODOO_BASE_URL` are the only env vars the proxy layer needs | **Confirmed** for the proxy function itself; local Odoo server-side config (DB name, filestore, addons path, etc.) still unknown |
| A native-Odoo-backend WhatsApp console UI exists in parallel to the standalone app | **Confirmed the code exists** (assets in manifest); **not confirmed** it's actually used in production today — assumption flagged |
| Supabase is used for realtime/presence only | **Assumption, unverified** — file not yet read |
| `feature/whatsapp-lead-qual` is the correct branch to treat as current reference | **Assumption** — this was simply the branch already checked out; not confirmed as canonical with the user |
