# Local Environment Setup Report (read-only — nothing below has been run)

## Headline finding: this repo is not set up to run Odoo locally

- There is no `odoo-bin`, no `*.conf`/`*.cfg` Odoo config, and no
  `docker-compose.yml` anywhere in `waterscience-odoo-WaterScience_Live`.
- The root `Dockerfile` is **not** an Odoo image — its own comment says it's
  "Test dashboard (`tools/test_dashboard`) + its Playwright bridge," built on
  `mcr.microsoft.com/playwright:v1.48.0-jammy`, for running a Playwright test
  suite, not Odoo itself.
- The root `requirements.txt` is explicitly commented `# Python dependencies
  for Odoo.sh build` — i.e. it's the Python package list Odoo.sh installs
  into its own managed Odoo runtime, not a local pip env.
- `backups/README.md` confirms the real deployment model: Odoo itself runs
  on **Odoo.sh** (hosted), with named Staging branches (e.g. the
  `waterscience-staging-37205533` host seen in `demo-agent-app/.env.example`)
  and a production branch (`waterscience-waterscience-live-...`, matched to
  what you gave me earlier for the read-only XML-RPC check). Staging DBs are
  explicitly *not* backed up by Odoo.sh itself, which is why that folder
  exists.

**Conclusion**: there is no "start Odoo locally with docker-compose" path
available from this repo as it stands. The realistic options are:
1. Treat an **Odoo.sh Staging branch** as the "local" environment for this
   audit (not actually local — a hosted dev DB), reached the same way the
   earlier read-only XML-RPC check reached production, OR
2. Build your own from-scratch local Odoo 18 instance (install Odoo core +
   point its addons-path at this repo + create/restore a database), which
   this repo doesn't automate anywhere I've found.

I have not picked one of these or acted on either — flagging for you to
choose before Phase 3.

## The two standalone frontends: what they need to run

Both `whatsapp-console-app` and `cs-dashboard-app` are Vite/React SPAs with a
Vercel serverless `api/console.js` proxy in front of Odoo's custom
`/ws_console_v2/*` controller (see `audit-progress.md` for the full chain).

Environment variables needed (names only — no values read or revealed):

| Var | Used by | Purpose |
|---|---|---|
| `ODOO_BASE_URL` | `api/console.js` (both apps, server-side) | Base URL of the Odoo instance to proxy to. Defaults to `https://waterscience.odoo.com` if unset. |
| `WS_CONSOLE_API_SECRET` | `api/console.js` (both apps, server-side) | Shared secret the `/ws_console_v2/*` controller checks via `X-WS-Console-Secret`. Never exposed to the browser. |
| `VITE_SUPABASE_URL` | `whatsapp-console-app/src/api/supabaseClient.js` (browser-side) | Supabase project URL — realtime "new message" signal bus only, not a data store. App degrades gracefully (`supabaseConfigured === false`) if unset. |
| `VITE_SUPABASE_ANON_KEY` | same file | Supabase anon key for the realtime client. |

`cs-dashboard-app/.env.local` and `razorpay-reconciliation/.env.local`
already exist in the repo (gitignored, presumably holding real values) — I
have **not opened either file**, per the no-secrets instruction.

### Commands I would run, if/once you approve (not executed)

For the standalone WhatsApp console app only (assuming you point
`ODOO_BASE_URL` at a Staging or local Odoo you've separately stood up):

```
cd whatsapp-console-app
npm install
npm run dev
```

This starts only the Vite dev server (`vite`), which serves the SPA but does
**not** run the `/api/console.js` serverless function — that needs either
`vercel dev` (Vercel CLI) or a small local proxy standing in for it. I have
not confirmed the Vercel CLI is set up anywhere in this repo, and have not
run anything.

For the CS dashboard app, same shape:

```
cd cs-dashboard-app
npm install
npm run dev
```

(exact script name not yet re-verified against `cs-dashboard-app/package.json`
— flagged, not confirmed.)

## Still open / not yet determined

- Whether you want Phase 3+ discovery to target a Staging Odoo.sh branch
  (closest thing to "the real system, safely") or a from-scratch local Odoo
  install — this changes the rest of the audit's practical steps.
- `cs-dashboard-app`'s own `package.json`/scripts have not been re-confirmed
  in this pass (only its `api/console.js` was read).
- Contents of `.env.local` files — intentionally not opened.
