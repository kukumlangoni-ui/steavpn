-- Additive, nullable metadata only. Apply to a backed-up isolated D1 first.
ALTER TABLE orders ADD COLUMN supplier_id TEXT;
ALTER TABLE orders ADD COLUMN access_method TEXT NOT NULL DEFAULT 'link';
ALTER TABLE customers ADD COLUMN supplier_id TEXT;
ALTER TABLE customers ADD COLUMN access_method TEXT NOT NULL DEFAULT 'link';
