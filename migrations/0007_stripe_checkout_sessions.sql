-- Stripe card checkout order proofs. No card numbers, credentials or secret keys.
CREATE TABLE IF NOT EXISTS stripe_checkout_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  plan_code TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
  currency TEXT NOT NULL CHECK(currency='cny'),
  session_id TEXT UNIQUE,
  payment_intent_id TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at TEXT
);

-- Review flags are recorded even when webhook delivery is out of order.
CREATE TABLE IF NOT EXISTS stripe_payment_reviews (
  payment_intent_id TEXT PRIMARY KEY,
  reason TEXT NOT NULL CHECK(reason IN ('payment_review','refunded')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
