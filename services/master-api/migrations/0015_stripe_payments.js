'use strict';

exports.version = '0015';
exports.name = 'stripe_payments';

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

async function indexExists(conn, table, indexName) {
  const [[row]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, indexName]
  );
  return Number(row.c) > 0;
}

exports.up = async ({ conn, log }) => {
  log('adding Stripe provider columns to payments');
  if (!(await columnExists(conn, 'payments', 'provider'))) {
    await conn.execute(`ALTER TABLE payments ADD COLUMN provider VARCHAR(32) NOT NULL DEFAULT 'manual' AFTER method`);
  }
  if (!(await columnExists(conn, 'payments', 'external_payment_id'))) {
    await conn.execute(`ALTER TABLE payments ADD COLUMN external_payment_id VARCHAR(128) NULL AFTER provider`);
  }
  if (!(await columnExists(conn, 'payments', 'external_payment_status'))) {
    await conn.execute(`ALTER TABLE payments ADD COLUMN external_payment_status VARCHAR(64) NULL AFTER external_payment_id`);
  }
  if (!(await columnExists(conn, 'payments', 'verified_at'))) {
    await conn.execute(`ALTER TABLE payments ADD COLUMN verified_at DATETIME(6) NULL AFTER reviewed_by`);
  }
  if (!(await columnExists(conn, 'payments', 'provider_metadata'))) {
    await conn.execute(`ALTER TABLE payments ADD COLUMN provider_metadata JSON NULL AFTER admin_note`);
  }
  if (!(await indexExists(conn, 'payments', 'ux_payments_provider_external'))) {
    await conn.execute(`ALTER TABLE payments ADD UNIQUE KEY ux_payments_provider_external (provider, external_payment_id)`);
  }
  if (!(await indexExists(conn, 'payments', 'ix_payments_provider_order'))) {
    await conn.execute(`ALTER TABLE payments ADD KEY ix_payments_provider_order (provider, order_id)`);
  }

  if (!(await tableExists(conn, 'stripe_webhook_events'))) {
    log('creating stripe_webhook_events table');
    await conn.execute(`
      CREATE TABLE stripe_webhook_events (
        id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        stripe_event_id    VARCHAR(255) NOT NULL,
        event_type         VARCHAR(128) NOT NULL,
        payment_intent_id  VARCHAR(128) NULL,
        order_id           BIGINT UNSIGNED NULL,
        status             ENUM('processing','processed','failed','ignored') NOT NULL DEFAULT 'processing',
        processed_at       DATETIME(6) NULL,
        created_at         DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        updated_at         DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        last_error         VARCHAR(500) NULL,

        PRIMARY KEY (id),
        UNIQUE KEY ux_stripe_events_event_id (stripe_event_id),
        KEY ix_stripe_events_intent (payment_intent_id),
        KEY ix_stripe_events_order (order_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }
};
