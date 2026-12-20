-- Optional contact phone number for customers. NULL is allowed, so a customer
-- can always be saved without one.
--   npx wrangler d1 migrations apply steavpn-db --remote

ALTER TABLE customers ADD COLUMN phone TEXT;
