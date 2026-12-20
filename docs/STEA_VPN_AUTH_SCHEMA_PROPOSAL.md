# STEA VPN Auth Schema Proposal

Status: proposal only — **not a migration and not approved for production execution**.

The live database must be inspected and backed up before translating this proposal into a forward-only migration.

## Users

Required logical columns:

| Column | Purpose |
| --- | --- |
| `id` | Stable primary key |
| `email` | Normalized unique login identity |
| `password_hash` | Scrypt/bcrypt/Argon2 encoded hash only |
| `role` | `user`, `admin`, or `superAdmin` |
| `status` | `active`, `suspended`, or `disabled` |
| `auth_version` | Incremented to invalidate older sessions |
| `created_at` | Creation timestamp |
| `updated_at` | Last account/security update |
| `last_login_at` | Last successful login |

Required constraints/indexes:

- Unique normalized email.
- Index on `(role, status)` for authorization/administration.
- Non-null password hash, role, status, auth version, and timestamps.
- Application and database validation restricting role/status values.

The current `users` table has some overlapping columns, but lacks `superAdmin`, `disabled`, `updated_at`, `last_login_at`, and `auth_version`. Its exact live definition is unknown, so it must not be altered yet.

## Audit log

Required logical columns:

- `id`
- `event_type`
- `actor_user_id` (nullable for failed login)
- `subject_hash` (nullable privacy-preserving identifier for failed login correlation)
- `metadata` (safe JSON without secrets)
- `created_at`

Phase 0.5 events:

- `ADMIN_LOGIN_SUCCESS`
- `ADMIN_LOGIN_FAILED`
- `ADMIN_PASSWORD_CHANGED`

Audit metadata must never contain submitted passwords, session cookies, password hashes, VPN configurations, node secrets, or payment credentials.

## Bootstrap behavior

`npm run admin:bootstrap` is designed to:

- read the approved email and password from environment variables;
- enforce a strong password policy;
- hash before persistence;
- lock the matching email row in a transaction;
- create exactly one active `superAdmin` if absent;
- no-op if that superAdmin already exists;
- refuse to promote an existing different role unless `ADMIN_BOOTSTRAP_ALLOW_PROMOTION=true` was set after explicit review.

The command cannot be executed successfully until the live schema is inspected, the proposal becomes an approved migration, the MySQL driver is installed, and the operator supplies `ADMIN_BOOTSTRAP_PASSWORD` locally.

