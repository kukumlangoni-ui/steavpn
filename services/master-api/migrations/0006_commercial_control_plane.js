'use strict';

exports.version = '0006';
exports.name = 'commercial_control_plane';

/**
 * Adds admin-controllable columns to plans, creates payment_methods and
 * business_settings tables, and adds order snapshot columns for financial
 * immutability.  Idempotent — every ALTER is guarded by an INFORMATION_SCHEMA
 * column-existence check.
 */
exports.up = async ({ conn, log }) => {
  // ── Helper: check if a column exists ──────────────────────────────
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
      log(`  skip: ${table}.${column} already exists`);
      return;
    }
    log(`  add:  ${table}.${column}`);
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

  // ── 1. plans: add admin-controllable columns ──────────────────────
  log('updating plans table with commercial control columns');
  await addColumnIfMissing('plans', 'short_description', "VARCHAR(255) NULL AFTER `description`");
  await addColumnIfMissing('plans', 'max_devices', 'INT UNSIGNED NOT NULL DEFAULT 0 AFTER `bandwidth_limit_gb`');
  await addColumnIfMissing('plans', 'featured', 'TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_trial`');
  await addColumnIfMissing('plans', 'badge_text', 'VARCHAR(64) NULL AFTER `featured`');
  await addColumnIfMissing('plans', 'archived_at', 'DATETIME(6) NULL AFTER `updated_at`');

  // ── 2. orders: add snapshot columns for financial immutability ────
  log('updating orders table with commercial snapshot columns');
  await addColumnIfMissing('orders', 'plan_name_snapshot', 'VARCHAR(128) NULL AFTER `plan_id`');
  await addColumnIfMissing('orders', 'plan_code_snapshot', 'VARCHAR(64) NULL AFTER `plan_name_snapshot`');
  await addColumnIfMissing('orders', 'bandwidth_gb_snapshot', 'INT UNSIGNED NULL AFTER `plan_code_snapshot`');
  await addColumnIfMissing('orders', 'max_devices_snapshot', 'INT UNSIGNED NULL AFTER `bandwidth_gb_snapshot`');

  // ── 3. payment_methods table ──────────────────────────────────────
  if (!(await tableExists('payment_methods'))) {
    log('creating payment_methods table');
    await conn.execute(
      `CREATE TABLE payment_methods (
         id              BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         code            VARCHAR(32) NOT NULL,
         display_name    VARCHAR(128) NOT NULL,
         enabled         TINYINT(1) NOT NULL DEFAULT 0,
         recipient_name  VARCHAR(128) NULL,
         instructions    TEXT NULL,
         qr_storage_path VARCHAR(255) NULL,
         qr_mime_type    VARCHAR(64) NULL,
         sort_order      INT NOT NULL DEFAULT 0,
         created_at      DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at      DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         updated_by      BIGINT UNSIGNED NULL,
         CONSTRAINT ux_payment_methods_code UNIQUE (code)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );

    log('seeding initial payment methods');
    await conn.execute(
      `INSERT INTO payment_methods (code, display_name, enabled, recipient_name, instructions, sort_order)
       VALUES
         ('alipay', 'Alipay', 0, NULL, 'Scan the QR code with Alipay to pay the exact amount shown.', 1),
         ('wechat_pay', 'WeChat Pay', 0, NULL, 'Scan the QR code with WeChat to pay the exact amount shown.', 2)`
    );
  }

  // ── 4. business_settings table (key-value) ────────────────────────
  if (!(await tableExists('business_settings'))) {
    log('creating business_settings table');
    await conn.execute(
      `CREATE TABLE business_settings (
         id           BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         setting_key  VARCHAR(64) NOT NULL,
         setting_value TEXT NULL,
         updated_by   BIGINT UNSIGNED NULL,
         created_at   DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at   DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         CONSTRAINT ux_business_settings_key UNIQUE (setting_key)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );

    log('seeding initial business settings');
    await conn.execute(
      `INSERT INTO business_settings (setting_key, setting_value) VALUES
         ('default_currency', 'CNY'),
         ('payment_instructions', 'Please pay the exact amount and include your order number in the payment note.'),
         ('payment_support_text', 'If you have trouble paying, contact support via WhatsApp or email.'),
         ('order_expiry_hours', '24'),
         ('trial_enabled', '1'),
         ('trial_duration_hours', '72'),
         ('checkout_notice', '')`
    );
  }

  // Ensure seed rows exist even if a previous failed migration created
  // the tables but rolled back their INSERT statements.
  log('ensuring payment method seed rows exist');
  await conn.execute(
    `INSERT IGNORE INTO payment_methods
       (code, display_name, enabled, recipient_name, instructions, sort_order)
     VALUES
       ('alipay', 'Alipay', 0, NULL, 'Scan the QR code with Alipay to pay the exact amount shown.', 1),
       ('wechat_pay', 'WeChat Pay', 0, NULL, 'Scan the QR code with WeChat to pay the exact amount shown.', 2)`
  );

  log('ensuring business setting seed rows exist');
  await conn.execute(
    `INSERT IGNORE INTO business_settings (setting_key, setting_value) VALUES
       ('default_currency', 'CNY'),
       ('payment_instructions', 'Please pay the exact amount and include your order number in the payment note.'),
       ('payment_support_text', 'If you have trouble paying, contact support via WhatsApp or email.'),
       ('order_expiry_hours', '24'),
       ('trial_enabled', '1'),
       ('trial_duration_hours', '72'),
       ('checkout_notice', '')`
  );

  // ── 5. Update existing plans with target commercial values ────────
  log('updating existing plans with target max_devices / featured / badge');

  // Helper to update a plan by code if it exists
  async function updatePlanIfCode(code, patch) {
    const [result] = await conn.execute(
      `UPDATE plans SET ${patch.sql} WHERE code = ?`,
      [...patch.params, code]
    );
    return result.affectedRows > 0;
  }

  // Starter (200gb) — 100 GB/mo, 2 devices, ¥19/49/169
  await updatePlanIfCode('starter', {
    sql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = ?',
    params: [2, 0, null, 'Perfect for everyday browsing and light streaming.'],
  });
  await updatePlanIfCode('200gb', {
    sql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = ?',
    params: [2, 0, null, 'Perfect for everyday browsing and light streaming.'],
  });

  // Pro (500gb) — 300 GB/mo, 5 devices, ¥29/79/269, Most Popular
  await updatePlanIfCode('pro', {
    sql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = ?',
    params: [5, 1, 'Most Popular', 'Best value for most users with streaming and AI access.'],
  });
  await updatePlanIfCode('500gb', {
    sql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = ?',
    params: [5, 1, 'Most Popular', 'Best value for most users with streaming and AI access.'],
  });

  // Ultimate (1000gb) — 800 GB/mo, 8 devices, ¥49/129/449
  await updatePlanIfCode('ultimate', {
    sql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = ?',
    params: [8, 0, null, 'Maximum capacity for power users and heavy streaming.'],
  });
  await updatePlanIfCode('1000gb', {
    sql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = ?',
    params: [8, 0, null, 'Maximum capacity for power users and heavy streaming.'],
  });

  // Trial
  await updatePlanIfCode('trial', {
    sql: 'is_trial = ?, trial_days = ?, max_devices = ?, short_description = ?',
    params: [1, 3, 1, 'Try STEA VPN free for 3 days.'],
  });

  log('migration 0006 complete');
};
