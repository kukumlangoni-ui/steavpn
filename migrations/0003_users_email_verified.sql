-- Track whether an account has completed email verification (signup OTP).
-- Existing accounts are treated as already verified (DEFAULT 1) so nobody is
-- locked out; new signups are inserted with email_verified = 0.
--   npx wrangler d1 migrations apply steavpn-db --remote

ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1;
