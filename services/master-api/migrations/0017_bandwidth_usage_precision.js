'use strict';

/**
 * Migration 0017 — preserve fractional VPN bandwidth usage.
 *
 * Problem:
 * subscriptions.bandwidth_used_gb was originally INT UNSIGNED while
 * the runtime accounting code increments usage using fractional GB.
 *
 * Example:
 *   25 MB = 0.025 GB
 *
 * An integer column cannot faithfully preserve these small increments.
 *
 * Fix:
 *   INT UNSIGNED
 *      ->
 *   DECIMAL(14,6) UNSIGNED
 *
 * Existing values are preserved automatically by MySQL.
 * No usage is reset.
 * No plan limits are changed.
 */

exports.version = '0017';
exports.name = 'bandwidth_usage_precision';

async function tableExists(conn, table) {
  const [[row]] = await conn.execute(
    `SELECT COUNT(*) AS c
       FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?`,
    [table]
  );

  return Number(row.c) > 0;
}

async function getColumn(conn, table, column) {
  const [[row]] = await conn.execute(
    `SELECT COLUMN_TYPE AS columnType,
            DATA_TYPE AS dataType,
            NUMERIC_PRECISION AS numericPrecision,
            NUMERIC_SCALE AS numericScale
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND COLUMN_NAME = ?
      LIMIT 1`,
    [table, column]
  );

  return row || null;
}

exports.up = async ({ conn, log }) => {
  if (!(await tableExists(conn, 'subscriptions'))) {
    throw new Error(
      'subscriptions table does not exist; refusing migration 0017.'
    );
  }

  const current = await getColumn(
    conn,
    'subscriptions',
    'bandwidth_used_gb'
  );

  if (!current) {
    throw new Error(
      'subscriptions.bandwidth_used_gb does not exist.'
    );
  }

  const alreadyDecimal =
    String(current.dataType || '').toLowerCase() === 'decimal' &&
    Number(current.numericScale) >= 6;

  if (alreadyDecimal) {
    log(
      `0017: bandwidth_used_gb already ${current.columnType}; no change needed`
    );
    return;
  }

  log(
    `0017: changing bandwidth_used_gb from ${current.columnType} to DECIMAL(14,6) UNSIGNED`
  );

  await conn.execute(`
    ALTER TABLE subscriptions
    MODIFY COLUMN bandwidth_used_gb
      DECIMAL(14,6) UNSIGNED NOT NULL DEFAULT 0
  `);

  log(
    '0017: fractional VPN bandwidth accounting enabled'
  );
};

exports.down = async () => {
  /*
   * Intentionally no automatic downgrade.
   *
   * Converting DECIMAL back to INT would discard fractional usage.
   */
};
