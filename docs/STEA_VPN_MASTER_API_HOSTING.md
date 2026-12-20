# STEA VPN Master API Hosting Recommendation

Date: 2026-08-15

## Recommendation

Deploy the master API as a dedicated containerized Node.js service on **Google Cloud Run**, fronted by the existing Firebase Hosting site through an `/api/**` rewrite after explicit approval and staging validation.

Do not convert the public Next.js site away from static export for this milestone. Keep the working frontend on Firebase Hosting and deploy one authoritative master API implementation separately.

## Why Cloud Run fits this system

- The existing public site is already a reliable static Firebase export.
- The master needs HTTPS endpoints for browsers and outbound node-agent polling.
- A container can run the existing Node/Express direction without forcing business logic into frontend bundles.
- Cloud Run supports private environment configuration, Secret Manager, Cloud SQL connectivity, IAM, revision rollbacks, structured logs, and autoscaling.
- Cloud Scheduler can call authenticated maintenance endpoints for expiry, usage-cycle, and retry work.
- Durable provisioning state will live in MySQL; Cloud Run instances may restart without losing jobs.
- The node agent remains outbound-only and wg-easy TCP 51821 remains private.

Firebase Functions is not the first recommendation because the planned service includes a larger Express API, MySQL pooling, node-agent polling, scheduled maintenance, and future operational diagnostics. Functions could work, but would add packaging/runtime constraints without improving the current static frontend. Hosting the legacy server on an unspecified VM is rejected because no managed deployment, health, rollback, TLS, or secret-management configuration exists.

## Proposed deployment architecture

```text
Browser
  -> https://steavpn.web.app
  -> Firebase Hosting static assets
  -> /api/** rewrite (same origin)
  -> Cloud Run: stea-master-api
  -> Cloud SQL/MySQL or approved existing private MySQL

VPN node agent
  -> HTTPS outbound
  -> Cloud Run internal node API
  -> durable jobs in MySQL

Cloud Scheduler
  -> authenticated maintenance endpoints
  -> expiry / retries / usage-cycle processing
```

The Firebase rewrite should only be added when the Cloud Run service is approved and deployed. Until then production `/api/**` remains unavailable rather than pointing to an unreviewed backend.

## Environment and secrets

Non-secret configuration:

- `APP_BASE_URL`
- `ADMIN_ALLOWED_ORIGIN`
- `AUTH_COOKIE_NAME`
- `AUTH_SESSION_TTL_SECONDS`
- job and health intervals

Secret Manager values:

- `AUTH_SECRET`
- database credentials or connection material
- `CONFIG_ENCRYPTION_KEY`
- node-token signing/hashing keys
- SMTP credentials
- payment instructions if they contain private account data

`ADMIN_BOOTSTRAP_PASSWORD` should be supplied only to a controlled one-time Cloud Run Job or administrator workstation, then removed/rotated. It must not be a permanent service environment variable.

## Database connectivity

Preferred order:

1. Inspect the existing MySQL/MariaDB service read-only and establish a tested backup.
2. If it is Cloud SQL-compatible, connect Cloud Run through the Cloud SQL connector with a least-privilege service identity.
3. If it is external, require TLS, IP/private-network controls, certificate validation, and a dedicated least-privilege application user.
4. Never expose a database broadly to the internet solely to simplify Cloud Run access.

Connection pools must be bounded because Cloud Run scales horizontally. Migrations should run as an explicit Cloud Run Job or controlled CI step, never automatically on every application startup.

## HTTPS and routing

- Browser traffic should remain same-origin through Firebase Hosting `/api/**` rewrites, allowing host-only HttpOnly cookies without localStorage tokens.
- The API must trust only the intended proxy path and allowed origin.
- Node-agent endpoints use the Cloud Run HTTPS URL or a future dedicated API domain.
- Do not change DNS during Phase 0.5.

## Complexity and migration impact

Estimated complexity: moderate.

Required work after approval:

- Containerize `services/master-api`.
- Provision Cloud Run/Secret Manager/service accounts.
- Confirm MySQL network connectivity and pool limits.
- Add Firebase Hosting rewrite and staging configuration.
- Add Cloud Scheduler jobs.
- Add CI/CD, health checks, revision rollback, and monitoring.
- Retire or quarantine `server.js` so there is one API implementation.

The public UI can remain unchanged except for its API base configuration. Admin and future customer APIs should use the same master service.

## Decision status

Recommendation only. No Cloud Run service, Firebase rewrite, DNS change, secret, database, or production API was created in Phase 0.5.

