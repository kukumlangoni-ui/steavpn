-- Overrides only; existing orders and payment sessions remain immutable.
CREATE TABLE IF NOT EXISTS plan_controls (
  plan_id TEXT PRIMARY KEY,
  amount_minor INTEGER NOT NULL CHECK(amount_minor BETWEEN 1 AND 10000000),
  payment_mode TEXT NOT NULL CHECK(payment_mode IN ('contact','card','both','paused')),
  revision INTEGER NOT NULL CHECK(revision > 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
