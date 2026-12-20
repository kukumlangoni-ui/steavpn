'use strict';

/**
 * Migration 0016 — multi-currency order snapshot columns + legacy backfill.
 *
 * Adds five metadata columns to `orders`:
 *   base_amount      DECIMAL(14,4)   — plan base price (canonical currency)
 *   base_currency    VARCHAR(10)     — CNY = STEA catalog default
 *   exchange_rate    DECIMAL(16,8)   — 1 base_currency = X charge currency
 *   country_code     CHAR(2)         — detected ISO 3166-1 alpha-2 at order
 *   pricing_version  VARCHAR(32)     — 'legacy' for historical rows,
 *                                       'v1-fx-rounded' for new orders.
 *
 * All columns are NULLable so the ALTER TABLE is safe / online-friendly.
 * New code paths fill every column on order creation; a backfill UPDATE
 * snapshots legacy rows using base_amount=amount, base_currency=currency,
 * exchange_rate=1, pricing_version='legacy'.
 *
 * Idempotent: uses columnExists() before each ADD COLUMN.  Re-running the
 * backfill UPDATE only touches rows that still have missing values (never
 * overwrites new orders with real snapshots).
 *
 * MIGRATION NOT EXECUTED HERE.  Ops runs this manually via the standard
 * migration runner on a maintenance window before deploying new code that
 * reads the new columns.
 */

exports.version = '0016';
exports.name = 'multicurrency_order_snapshots';

async function tableExists(conn, table) {
  const [[row]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [table]
  );
  return Number(row.c) > 0;
}

async function columnExists(conn, table, column) {
  const [[row]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return Number(row.c) > 0;
}

exports.up = async ({ conn, log }) => {
  if (!(await tableExists(conn, 'orders'))) {
    throw new Error('orders table does not exist; refusing to migrate.');
  }

  log('0016: adding multi-currency snapshot columns to orders');

  if (!(await columnExists(conn, 'orders', 'base_amount'))) {
    await conn.execute(`ALTER TABLE orders ADD COLUMN base_amount DECIMAL(14,4) NULL AFTER currency`);
  }
  if (!(await columnExists(conn, 'orders', 'base_currency'))) {
    await conn.execute(`ALTER TABLE orders ADD COLUMN base_currency VARCHAR(10) NULL AFTER base_amount`);
  }
  if (!(await columnExists(conn, 'orders', 'exchange_rate'))) {
    await conn.execute(`ALTER TABLE orders ADD COLUMN exchange_rate DECIMAL(16,8) NULL AFTER base_currency`);
  }
  if (!(await columnExists(conn, 'orders', 'country_code'))) {
    await conn.execute(`ALTER TABLE orders ADD COLUMN country_code CHAR(2) NULL AFTER exchange_rate`);
  }
  if (!(await columnExists(conn, 'orders', 'pricing_version'))) {
    await conn.execute(`ALTER TABLE orders ADD COLUMN pricing_version VARCHAR(32) NULL AFTER country_code`);
  }

  log('0016: backfilling legacy orders with base=charge, rate=1, pricing_version=legacy');
  const [result] = await conn.execute(`
    UPDATE orders
       SET base_amount     = amount,
           base_currency   = currency,
           exchange_rate   = 1,
           pricing_version = 'legacy'
     WHERE base_amount IS NULL
        OR base_currency IS NULL
        OR exchange_rate IS NULL
        OR pricing_version IS NULL
  `);
  log(`0016: backfill touched ${result.affectedRows ?? 0} rows`);

  // Note: fx_rates cache table is intentionally created lazily on demand by
  // the fxRates module (configureStorage with the MySQL pool).  This keeps
  // migration rollback simple: we only touch orders (one table).  If and
  // when ops decides to persist FX rates in MySQL, they can run the
  // separate FX helper that creates fx_rates.
};

exports.down = async () => {
  // Down migration intentionally left as a no-op.  New snapshot columns
  // are backwards compatible: older code simply ignores them.
};
