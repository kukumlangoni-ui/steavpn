# STEA VPN Current Architecture

Audit date: 2026-08-15

This document records what is actually present in the repository before the production-system build begins. It distinguishes working production code from disconnected, placeholder, or unsafe code. No VPN node was contacted or modified during this audit.

## Executive summary

The working production application is a Next.js 14 App Router site exported as static HTML and deployed to Firebase Hosting (`steavpn.web.app`). It has a polished public website, translated pricing, a client-only checkout demonstration, a client-only Firestore trial flow, and static admin pages.

The repository also contains a standalone Express/MySQL prototype in `server.js` and a legacy schema in `database.sql`. That backend is not part of the Next.js build, has no deployment configuration, cannot currently start because required direct dependencies are missing, and is not reachable through Firebase Hosting. The production `/api/admin/dashboard` and `/api/health` URLs return HTTP 404.

Therefore the current system is not an end-to-end VPN control system. The public website is live, but account creation, customer login, persistent orders, private proof uploads, payment review, subscriptions, VPN provisioning, node heartbeats, usage enforcement, and customer configuration delivery do not currently exist as working production services.

## Repository and source-control state

- Workspace: `/Users/mac/Desktop/steavpn`
- No `.git` directory is present. `git status`, branch inspection, and history inspection all fail because this is not a Git repository.
- A safety checkpoint cannot be created until the project is restored to or initialized as a repository.
- There is no `.gitignore`. A populated `.env` file exists in the project root. This must be corrected before introducing source control or sharing the directory.
- Existing user work was preserved. Phase 0 added only this documentation file.

## Application runtime and deployment

### Working frontend

- Next.js 14.2.35, React 18.3.1, TypeScript 5.4.5.
- App Router under `app/`.
- Tailwind CSS and Framer Motion.
- English, Chinese, and Swahili dictionaries under `lib/i18n/dictionaries/`.
- Firebase client SDK is used for Analytics and the trial feature.
- `next.config.mjs` sets `output: 'export'` and `trailingSlash: true`.
- Production output is the `out/` directory.
- Firebase Hosting deploys only static files from `out/` to site `steavpn`.
- Firebase Hosting has no rewrite to Cloud Functions, Cloud Run, or another API service.

### Current deployment commands

- `npm run build`
- `firebase deploy --only hosting`
- `npm run deploy` combines those two commands.
- `deploy_now.sh` references `_e2e_mini.js`, but that file is missing, so this script is currently broken.

### Generated application routes

Working static routes include the public website, guide pages, trial pages, checkout pages, and the admin UI. The relevant business routes currently generated are:

- `/pricing/`
- `/checkout/200gb/`, `/checkout/500gb/`, `/checkout/1000gb/`
- `/checkout/pending/`
- `/trial/`, `/trial/success/`, `/trial/expired/`
- `/admin/login/`, `/admin/dashboard/`, `/admin/orders/`, `/admin/plans/`, `/admin/servers/`, `/admin/settings/`, `/admin/users/`

Missing customer routes include registration, customer login, `/dashboard`, `/dashboard/orders`, `/payment/[orderId]`, and device/configuration management.

## Public pricing and checkout

### Pricing

`lib/pricing.ts` is the active production pricing source. It contains the correct static Starter (200 GB), Pro (500 GB), and Ultimate (1000 GB) prices for all three billing cycles. The translated cards render through `components/sections/Pricing.tsx`.

The legacy MySQL seed does not match production pricing. It seeds Basic/Pro/Premium with different bandwidth and prices. The admin plan pages target the legacy database API, so plan edits are not connected to the live pricing page.

### Checkout

`app/checkout/[plan]/CheckoutClient.tsx` is a visual client-side demonstration, not a payment system:

- The plan and price come from the browser-side static pricing object.
- The order number is generated in the browser.
- The displayed QR is explicitly a visual placeholder.
- An uploaded image is read into browser memory for preview only.
- No order or payment record is created.
- No file is uploaded or securely stored.
- Submit only navigates to `/checkout/pending` with query parameters.
- The pending page trusts query parameters and displays a simulated review state.

The server-side price snapshot and private payment-proof flow required by the production design do not exist.

## Authentication and authorization

### Customer authentication

No customer registration, login, session, password reset, or protected dashboard implementation exists.

### Admin authentication prototype

The admin UI posts to `/api/admin/login`, expects a JWT, stores it in `localStorage` as `adminToken`, and sends it in an Authorization header. This is incompatible with the desired protection because:

- Production has no API at that path.
- The static admin HTML is publicly reachable.
- Tokens in `localStorage` are exposed to script execution and do not satisfy the preferred HTTP-only cookie design.
- The login screen publishes a default credential hint.
- Client-side redirects are the only route guard in the UI.

The standalone Express prototype verifies an `admin` role from MySQL, but has no `superAdmin` role, no customer authentication, no CSRF model, no rate limiting, open CORS defaults, and returns internal error details to clients. It also has an unsafe fallback JWT secret in source.

## Database layer

### What exists

`database.sql` defines these legacy MySQL tables:

- `users`
- `plans`
- `orders`
- `vpn_peers`
- `subscriptions`
- `servers`
- `settings`
- `api_logs`

The root `.env` has non-empty DB configuration values, but no MySQL/MariaDB client is installed and the Node MySQL driver is absent. Consequently the live database contents and migration history could not be queried during Phase 0. The only auditable database contract is `database.sql`.

### Schema limitations

- No migration framework or migration history.
- No `payments`, usage cycles, VPN nodes, devices, client bindings, jobs, usage samples, audit logs, or notification delivery tables.
- Orders have no public order number, billing cycle, order type, immutable plan/price snapshots, actor fields, rejection reason, or production state machine.
- Subscriptions use a Boolean active flag, GB decimals, and one expiry timestamp rather than explicit statuses and byte counters.
- WireGuard configurations are stored as plaintext in `vpn_peers.config_file`.
- Server API keys are stored as plaintext in the `servers` table.
- Tables generally lack `updated_at`, operational indexes, and required uniqueness/idempotency constraints.
- Seeded plans and servers have no unique keys, making their `ON DUPLICATE KEY` clauses ineffective and repeated imports capable of creating duplicates.
- The seeded admin password hash is a placeholder, while the UI advertises a default password.
- Seed data contains personal payment/support details and placeholder public wg-easy API URLs; these do not belong in a production migration.
- No safe forward-only migration exists. Running the schema against an unknown production database has not been validated.

## Standalone Express/MySQL backend prototype

`server.js` contains legacy admin endpoints for login, dashboard data, orders, plans, servers, settings, users, renewal, and bandwidth monitoring.

It is currently dormant:

- It is not referenced by `package.json` scripts.
- It is not deployed by Firebase Hosting.
- No Cloud Run, Functions, VM service, PM2, systemd, or container deployment artifact exists.
- `bcrypt`, `mysql2`, and `axios` are required by the file but are not declared/installed direct dependencies.
- Starting it fails immediately on the missing `bcrypt` module.

Its approval implementation must not be reused as-is:

- It makes direct, invented remote `/wireguard/client` calls while processing approval.
- It stores API keys and returned VPN configurations in plaintext.
- It provisions every server and continues after partial failures.
- It uses no database transaction, row lock, state-transition validator, unique idempotency key, or duplicate-subscription protection.
- A repeated approval can create duplicate peers and subscriptions.
- It hardcodes every subscription and renewal to 30 days.
- It marks orders approved even when provisioning or Sub-Store calls fail.
- It includes customer email in the Sub-Store subscription name.
- It trusts raw cumulative counters and does not calculate restart-safe deltas.
- It performs remote network calls inline rather than through durable jobs.
- It exposes implementation error messages in API responses and may persist sensitive remote response data in generic logs.

This file is useful only as evidence of earlier intent and UI payload shapes. It is duplicate/dangerous functionality, not a production foundation.

## Firebase and trial flow

Firebase Authentication is not configured in application code. Firestore is used only for browser-created trial records.

The current trial flow is explicitly incomplete:

- Anonymous clients write email-keyed trial documents directly.
- The subscription URL is a generated placeholder under `/api/sub/...`; no such API route exists.
- Firestore rules allow unauthenticated reads/writes for the trial document shape and warn that production hardening is required.
- Trial enforcement can be bypassed and no real VPN credential is provisioned.

This Firestore trial model must not be confused with the planned MySQL customer/order/subscription system.

## Admin UI status

The admin pages are substantial visual shells wired to the dormant Express API paths. In production those requests return 404. Additional concerns:

- Approval/rejection lacks the required explicit payment-verification confirmation.
- Proof images and subscription URLs are opened directly, with no private-storage authorization layer.
- Several dashboard change labels are hardcoded demo values (`+5 this month`, `+29% this month`, `76% of users`).
- API errors are often swallowed, making an empty screen look like valid zero data.
- New admin strings are English-only and do not use the public i18n dictionaries.

## VPN and node integration

There is no node agent, durable job queue, wg-easy adapter, contract probe, heartbeat endpoint, version detection, encryption service, binding model, usage ingestion, expiry task, or retry system in this repository.

The known working Google WireGuard node described in the project specification is not represented by current production application data. The only server seeds are obsolete Kenya/Singapore placeholders that imply public management URLs. They must not be deployed.

No network call, SSH action, Docker command, firewall change, wg-easy mutation, or Google Cloud mutation was performed during Phase 0. TCP 51821 was not exposed or contacted.

## Duplicate and conflicting functionality

1. Production pricing is static and correct; legacy database pricing is different and disconnected.
2. The checkout/pending UI simulates orders while the legacy backend expects database orders that the UI never creates.
3. Static admin pages expect API routes that Firebase Hosting cannot serve.
4. Firestore trials generate fake subscription URLs independently of the MySQL subscription prototype.
5. `components/Pricing.tsx` and `components/sections/Pricing.tsx` are two pricing components; `/pricing` uses the latter.
6. The legacy backend assumes direct public VPS management APIs, conflicting with the required outbound-only node-agent architecture.
7. The public guides discuss subscription-link clients, while the immediate milestone is WireGuard configuration delivery.

## Baseline validation results

- `npm run typecheck`: PASS.
- `npm run build`: PASS; 34 static pages generated.
- Next build's integrated TypeScript/validity checks: PASS.
- `npm run lint`: BLOCKED; `next lint` launches the interactive first-time ESLint configuration prompt because no ESLint config exists.
- `npm test`: FAIL; no test script is defined.
- `node --check server.js`: PASS syntax only.
- `node server.js`: FAIL; missing `bcrypt` (and `mysql2`/`axios` are also absent).
- Live `GET /api/admin/dashboard`: HTTP 404.
- Live `GET /api/health`: HTTP 404.
- Live database structure/data: NOT VERIFIED because no database client/driver is available to the audited runtime.

## Security-critical findings

1. A populated `.env` exists without a `.gitignore`; treat its values as secrets and do not commit them.
2. The legacy source contains an unsafe fallback JWT secret and default credential disclosure.
3. Admin tokens are designed for `localStorage`.
4. Payment proof handling is only a browser preview; no private storage exists.
5. Legacy VPN configuration and node API credential storage is plaintext.
6. Direct node-management calls conflict with the required private wg-easy boundary.
7. Firestore trial writes are anonymous and create nonfunctional placeholder credentials.
8. No server-side authorization currently protects customer, admin, device, configuration, or node operations in production.

## Safe boundary for Phase 1

Phase 1 must not simply edit `database.sql` and run it. Before any production migration:

1. Decide and document where the dynamic master API will run. Static Firebase Hosting alone cannot execute Next.js route handlers or the Express service.
2. Obtain read-only access to the actual MySQL/MariaDB instance and inventory its live schema, engine/version, row counts, constraints, and backups.
3. Restore Git/source-control safety, add `.gitignore`, and rotate any secrets if this directory has ever been shared.
4. Choose a migration tool compatible with the existing database and create a baseline migration without dropping tables.
5. Decide whether the dormant Express prototype will be retired or isolated while a new master service is introduced. It must never be exposed as-is.
6. Add an automated test runner and noninteractive lint configuration.
7. Define master-service secrets and private payment-proof storage before implementing uploads.
8. Keep wg-easy v15.4.0 and the working node untouched until Phase 6 contract discovery and a verified backup procedure.

## Phase 0 acceptance decision

Phase 0 repository audit: **PASS WITH EXTERNAL-DATABASE VERIFICATION REQUIRED BEFORE PHASE 1 MIGRATIONS**.

The current repository builds, the declared schema and authentication prototype are understood, and duplicate/dormant functionality is identified. The live database itself is not yet verified, so no migration may be authored or applied against production until read-only database access and a backup are confirmed.

