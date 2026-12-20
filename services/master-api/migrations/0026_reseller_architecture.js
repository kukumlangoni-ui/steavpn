'use strict';

exports.version = '0026';
exports.name = 'reseller_architecture';

exports.up = async (context) => {
  const conn = context && context.conn ? context.conn : context;
  const log = context && context.log ? context.log : console.log;
  log('migration 0026: reseller architecture starting');

  // 1. upstream_subscriptions table
  const [[upstreamExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'upstream_subscriptions'`
  );

  if (!Number(upstreamExists.c)) {
    log('creating upstream_subscriptions table');
    await conn.execute(
      `CREATE TABLE upstream_subscriptions (
         id               BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         name             VARCHAR(128) NOT NULL,
         provider         VARCHAR(128) NOT NULL,
         subscription_url TEXT NULL,
         cost             DECIMAL(10,2) NOT NULL DEFAULT 0.00,
         currency         VARCHAR(10) NOT NULL DEFAULT 'CNY',
         purchase_date    DATETIME(6) NULL,
         expiry_date      DATETIME(6) NULL,
         status           ENUM('active','suspended','expired') NOT NULL DEFAULT 'active',
         capacity_notes   TEXT NULL,
         internal_notes   TEXT NULL,
         created_at       DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at       DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         INDEX ix_upstream_status (status),
         INDEX ix_upstream_expiry (expiry_date)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
    log('created upstream_subscriptions table');
  } else {
    log('upstream_subscriptions table already exists');
  }

  // 2. Add columns to subscriptions table if missing
  const [[colUpstream]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'subscriptions' AND COLUMN_NAME = 'upstream_subscription_id'`
  );

  if (!Number(colUpstream.c)) {
    log('adding upstream assignment columns to subscriptions table');
    await conn.execute(
      `ALTER TABLE subscriptions
         ADD COLUMN upstream_subscription_id BIGINT UNSIGNED NULL AFTER billing_period,
         ADD COLUMN assigned_at DATETIME(6) NULL AFTER upstream_subscription_id,
         ADD COLUMN assigned_by BIGINT UNSIGNED NULL AFTER assigned_at,
         ADD INDEX ix_subs_upstream (upstream_subscription_id)`
    );
    log('added upstream assignment columns to subscriptions table');
  } else {
    log('subscriptions upstream assignment columns already exist');
  }

  log('migration 0026 reseller_architecture complete');
};
