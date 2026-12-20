'use strict';

exports.version = '0007';
exports.name = 'payment_receipts';

/**
 * Adds temporary receipt tracking to the payments table and a small
 * cleanup queue for orphaned/abandoned Storage objects.
 *
 * Idempotent — every ALTER is guarded by an INFORMATION_SCHEMA check.
 */

exports.up = async ({ conn, log }) => {
  async function columnExists(table, column) {
    const [[row]] = await conn.execute(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column]
    );
    return row.c > 0;
  }

  async function addColumnIfMissing(table, column, def) {
    if (await columnExists(table, column)) {
      log(`skip: ${table}.${column} already exists`);
      return;
    }
    log(`add: ${table}.${column}`);
    await conn.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
  }

  async function tableExists(table) {
    const [[row]] = await conn.execute(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [table]
    );
    return row.c > 0;
  }

  // ── 1. payments: temporary receipt metadata ───────────────────────
  log('updating payments table with temporary receipt columns');
  await addColumnIfMissing('payments', 'receipt_storage_path', "VARCHAR(255) NULL AFTER `proof_mime_type`");
  await addColumnIfMissing('payments', 'receipt_content_type', "VARCHAR(64) NULL AFTER `receipt_storage_path`");
  await addColumnIfMissing('payments', 'receipt_size_bytes', "INT UNSIGNED NULL AFTER `receipt_content_type`");
  await addColumnIfMissing('payments', 'receipt_uploaded_at', "DATETIME(6) NULL AFTER `receipt_size_bytes`");
  await addColumnIfMissing('payments', 'receipt_deleted_at', "DATETIME(6) NULL AFTER `receipt_uploaded_at`");
  await addColumnIfMissing('payments', 'receipt_cleanup_pending', "TINYINT(1) NOT NULL DEFAULT 0 AFTER `receipt_deleted_at`");

  // Ensure existing payments that already carried a proof_storage_path are
  // treated as receipts under the new naming convention.
  if (await columnExists('payments', 'proof_storage_path') && await columnExists('payments', 'receipt_storage_path')) {
    const [[{ c }]] = await conn.execute(
      `SELECT COUNT(*) AS c FROM payments
        WHERE proof_storage_path IS NOT NULL AND receipt_storage_path IS NULL`
    );
    if (c > 0) {
      log(`migrating ${c} legacy proof_storage_path rows to receipt_storage_path`);
      await conn.execute(
        `UPDATE payments
            SET receipt_storage_path = proof_storage_path,
                receipt_content_type = proof_mime_type,
                receipt_uploaded_at = submitted_at,
                receipt_deleted_at = CASE WHEN status IN ('verified','rejected') THEN reviewed_at ELSE NULL END
          WHERE proof_storage_path IS NOT NULL AND receipt_storage_path IS NULL`
      );
    }
  }

  // ── 2. payment_methods: size tracking for QR assets ───────────────
  log('updating payment_methods table with QR size tracking');
  await addColumnIfMissing('payment_methods', 'qr_size_bytes', "INT UNSIGNED NULL AFTER `qr_mime_type`");

  // ── 3. receipt_cleanup_queue table ────────────────────────────────
  if (!(await tableExists('receipt_cleanup_queue'))) {
    log('creating receipt_cleanup_queue table');
    await conn.execute(
      `CREATE TABLE receipt_cleanup_queue (
         id              BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         object_path     VARCHAR(255) NOT NULL,
         source          VARCHAR(64) NOT NULL COMMENT 'approval|rejection|replacement|expiry|orphan',
         payment_id      BIGINT UNSIGNED NULL,
         order_id        BIGINT UNSIGNED NULL,
         attempt_count   INT UNSIGNED NOT NULL DEFAULT 0,
         max_attempts    INT UNSIGNED NOT NULL DEFAULT 5,
         last_error      VARCHAR(512) NULL,
         resolved_at     DATETIME(6) NULL,
         created_at      DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at      DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         INDEX ix_cleanup_pending (resolved_at, attempt_count, max_attempts),
         INDEX ix_cleanup_payment (payment_id),
         INDEX ix_cleanup_order (order_id)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
  }

  log('migration 0007 complete');
};
