# STEA VPN

Marketing site + customer portal + admin panel for STEA VPN.

The frontend is a **Next.js static export** (`output: 'export'` → `out/`), served by a
**Cloudflare Worker** that also exposes the JSON API (`/api/*`), reads/writes **D1**,
sends transactional email via **Resend**, and receives **Dodo Payments** webhooks.

Live site: https://steavpn.stea.africa

## Requirements

- Node.js 20+ and npm
- A Cloudflare account with Wrangler (`npx wrangler login`)
- No database server is needed locally — D1 is embedded

## Quick start

```bash
npm ci
cp .env.example .env.local     # fill in values (see below)
npm run dev                    # http://localhost:3000
```

`npm run dev` runs plain `next dev`, so `/api/*` calls go to whatever
`NEXT_PUBLIC_MASTER_API_URL` points at. For API development against D1, build and
run the Worker locally instead:

```bash
npm run build          # static export into out/
npx wrangler dev       # serves out/ + /api/* with the local D1 binding
```

## Environment variables

Tracked sample: `.env.example`. Never commit `.env`, `.env.local`, or `.dev.vars`.

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_MASTER_API_URL` | build | Leave **empty** in production so the browser calls same-origin `/api/*`. |
| `AUTH_SECRET` | Worker secret | JWT signing key (session + admin cookies). Required. |
| `ADMIN_API_TOKEN` | Worker secret | Bearer token for scripted admin API calls. Optional. |
| `DODO_PAYMENTS_API_KEY` | Worker secret | Dodo Payments API key. |
| `DODO_PAYMENTS_WEBHOOK_KEY` | Worker secret | Webhook signature key. |
| `RESEND_API_KEY`, `RESEND_FROM` | Worker secret / var | Outgoing email. |
| `SITE_URL` | `wrangler.jsonc` vars | Canonical origin used in emails and redirects. |

Set production secrets with `npx wrangler secret put <NAME>`; for local Worker runs
put the same values in `.dev.vars`.

## Database (Cloudflare D1)

The Worker binds `DB` → database `steavpn-db` (`wrangler.jsonc`). Schema lives in
`migrations/` and must be applied in order.

```bash
npx wrangler d1 migrations apply steavpn-db --remote   # production
npx wrangler d1 migrations apply steavpn-db --local    # local dev
npx wrangler d1 execute steavpn-db --remote --command "SELECT name FROM sqlite_master"
```

For a fresh clone, create your own database and point `d1_databases[0].database_id`
in `wrangler.jsonc` at it — the committed ID is the production one.

## Build and deploy

```bash
rm -rf out .next
NEXT_PUBLIC_MASTER_API_URL= npm run build   # 221 static routes + offline service worker
npx wrangler deploy
```

`wrangler.jsonc` serves `./out` as static assets and runs the Worker first for
`/api/*`, `/dashboard*` and `/admin*`. After deploying, purge the Cloudflare cache
so the new hashed bundles and `sw.js` reach browsers.

## Admin panel

`/admin/login` — the first visit offers password setup, stored as a bcrypt hash in D1.
Admin pages live under `app/admin/*` and call `/api/admin/*` with an HttpOnly session
cookie. Customer plans are managed in `app/admin/customers`.

## Checks

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # node --test services/master-api/tests/*.test.js
```

`npm test` covers the legacy Express/Master API in `services/master-api` (kept for
reference and its test suite). It currently reports **516 passing, 8 failing** — the
failures assert against files that were removed during the move to the Worker
backend, so they are known-broken, not regressions.

## Layout

```
app/            Next.js App Router pages (public site, dashboard, admin)
components/     Shared UI (Header, SiteChrome, sections, admin shell + primitives)
lib/            Client helpers, i18n dictionaries, admin types/cache
worker/         Cloudflare Worker: index.ts (routing), admin.ts, auth.ts, dodo.ts, email.ts
migrations/     D1 SQL migrations
public/         Static assets, _headers/_redirects, client-app icons
scripts/        Build helpers (offline service worker) and maintenance scripts
services/master-api/  Legacy Express + MySQL backend, reference only
```

## Conventions

- No secrets, customer data, VPN configs, subscription URLs or QR codes in git.
- API responses are `Cache-Control: no-store`; never cache customer data.
- Keep the static export working: no server-only APIs in `app/` pages.
