-- Remembered ("trusted") devices for skipping the email OTP on return visits.
-- Only a SHA-256 hash of the device token is stored; the raw token lives in an
-- HttpOnly cookie. Apply with:
--   npx wrangler d1 migrations apply steavpn-db --remote

CREATE TABLE IF NOT EXISTS trusted_devices (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  -- Epoch milliseconds; matches the convention used by otp_codes.expires_at.
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_trusted_devices_user ON trusted_devices (user_id);
