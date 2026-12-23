-- Only assignment metadata; credentials remain in a Cloudflare Worker secret.
CREATE TABLE IF NOT EXISTS climax_stock_assignments (
  stock_id TEXT PRIMARY KEY,
  reference TEXT NOT NULL COLLATE NOCASE UNIQUE,
  reserved_at TEXT NOT NULL,
  revealed_at TEXT,
  delivered_at TEXT,
  CHECK (delivered_at IS NULL OR revealed_at IS NOT NULL)
);
