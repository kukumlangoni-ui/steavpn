-- Future automatic delivery reservations. Apply only after approved gateway,
-- supplier rights, verified stock validity, isolated rehearsal and backup.
-- Neither raw credentials nor card/billing details belong in D1.
CREATE TABLE IF NOT EXISTS climax_auto_sales (
 sale_id TEXT PRIMARY KEY,
 stock_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 gateway TEXT NOT NULL,
 product_id TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
 currency TEXT NOT NULL,
 state TEXT NOT NULL CHECK (state IN ('reserved','paid','void')),
 payment_id TEXT,
 reserved_at TEXT NOT NULL,
 paid_at TEXT,
 UNIQUE(gateway, payment_id),
 CHECK ((state='paid' AND payment_id IS NOT NULL AND paid_at IS NOT NULL)
   OR (state!='paid' AND payment_id IS NULL AND paid_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_climax_sales_owner ON climax_auto_sales(user_id);
