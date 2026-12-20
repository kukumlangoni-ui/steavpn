'use strict';

exports.version = '0002';
exports.name = 'commercial_core';

exports.up = async ({ pool: _pool, conn, log }) => {
  // 1. Widen users.role ENUM to support 'customer'
  log('updating users role ENUM to support customer');
  await conn.execute(
    `ALTER TABLE users MODIFY COLUMN role ENUM('user','customer','admin','superAdmin') NOT NULL DEFAULT 'customer'`
  );

  // 2. plans table
  const [[plansExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'plans'`
  );
  if (!plansExists.c) {
    log('creating plans table');
    await conn.execute(
      `CREATE TABLE plans (
         id                 BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         code               VARCHAR(64) NOT NULL,
         name               VARCHAR(128) NOT NULL,
         description        TEXT NULL,
         bandwidth_limit_gb INT UNSIGNED NOT NULL DEFAULT 0,
         monthly_price      DECIMAL(10,2) NOT NULL DEFAULT 0.00,
         quarterly_price    DECIMAL(10,2) NOT NULL DEFAULT 0.00,
         yearly_price       DECIMAL(10,2) NOT NULL DEFAULT 0.00,
         currency           VARCHAR(10) NOT NULL DEFAULT 'CNY',
         is_trial           TINYINT(1) NOT NULL DEFAULT 0,
         trial_days         INT UNSIGNED NOT NULL DEFAULT 0,
         is_active          TINYINT(1) NOT NULL DEFAULT 1,
         sort_order         INT NOT NULL DEFAULT 0,
         created_at         DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at         DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         CONSTRAINT ux_plans_code UNIQUE (code)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );

    log('seeding initial plans');
    await conn.execute(
      `INSERT INTO plans (code, name, description, bandwidth_limit_gb, monthly_price, quarterly_price, yearly_price, currency, is_trial, trial_days, is_active, sort_order)
       VALUES 
       ('trial', 'Free Trial', '3-day trial plan with 10GB high-speed data', 10, 0.00, 0.00, 0.00, 'CNY', 1, 3, 1, 1),
       ('starter', '200GB Plan', '200GB monthly high-speed data for all devices', 200, 15.00, 40.00, 135.00, 'CNY', 0, 0, 1, 2),
       ('200gb', '200GB Plan', '200GB monthly high-speed data for all devices', 200, 15.00, 40.00, 135.00, 'CNY', 0, 0, 1, 3),
       ('pro', '500GB Plan', '500GB monthly high-speed data with 4K support', 500, 28.00, 75.00, 252.00, 'CNY', 0, 0, 1, 4),
       ('500gb', '500GB Plan', '500GB monthly high-speed data with 4K support', 500, 28.00, 75.00, 252.00, 'CNY', 0, 0, 1, 5),
       ('ultimate', '1000GB Plan', '1000GB monthly data for heavy streaming & power users', 1000, 45.00, 121.00, 405.00, 'CNY', 0, 0, 1, 6),
       ('1000gb', '1000GB Plan', '1000GB monthly data for heavy streaming & power users', 1000, 45.00, 121.00, 405.00, 'CNY', 0, 0, 1, 7)`
    );
  }

  // 3. orders table
  const [[ordersExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders'`
  );
  if (!ordersExists.c) {
    log('creating orders table');
    await conn.execute(
      `CREATE TABLE orders (
         id              BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         order_number    VARCHAR(64) NOT NULL,
         user_id         BIGINT UNSIGNED NOT NULL,
         plan_id         BIGINT UNSIGNED NOT NULL,
         billing_period  ENUM('trial','monthly','quarterly','yearly') NOT NULL,
         amount          DECIMAL(10,2) NOT NULL,
         currency        VARCHAR(10) NOT NULL DEFAULT 'CNY',
         status          ENUM('pending_payment','payment_review','approved','rejected','cancelled','expired') NOT NULL DEFAULT 'pending_payment',
         payment_status  ENUM('unpaid','submitted','verified','rejected') NOT NULL DEFAULT 'unpaid',
         subscription_id BIGINT UNSIGNED NULL,
         customer_note   TEXT NULL,
         admin_note      TEXT NULL,
         created_at      DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at      DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         approved_at     DATETIME(6) NULL,
         rejected_at     DATETIME(6) NULL,
         cancelled_at    DATETIME(6) NULL,
         CONSTRAINT ux_orders_number UNIQUE (order_number),
         INDEX ix_orders_user (user_id),
         INDEX ix_orders_status (status)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
  }

  // 4. payments table
  const [[paymentsExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payments'`
  );
  if (!paymentsExists.c) {
    log('creating payments table');
    await conn.execute(
      `CREATE TABLE payments (
         id                  BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         order_id            BIGINT UNSIGNED NOT NULL,
         user_id             BIGINT UNSIGNED NOT NULL,
         method              VARCHAR(32) NOT NULL DEFAULT 'manual_wechat',
         payer_name          VARCHAR(128) NULL,
         payment_reference   VARCHAR(128) NULL,
         proof_storage_path  VARCHAR(255) NULL,
         proof_original_name VARCHAR(255) NULL,
         proof_mime_type     VARCHAR(64) NULL,
         amount_claimed      DECIMAL(10,2) NULL,
         currency            VARCHAR(10) NOT NULL DEFAULT 'CNY',
         status              ENUM('submitted','verified','rejected') NOT NULL DEFAULT 'submitted',
         submitted_at        DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         reviewed_at         DATETIME(6) NULL,
         reviewed_by         BIGINT UNSIGNED NULL,
         admin_note          TEXT NULL,
         created_at          DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at          DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         INDEX ix_payments_order (order_id),
         INDEX ix_payments_user (user_id)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
  }

  // 5. subscriptions table
  const [[subsExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'subscriptions'`
  );
  if (!subsExists.c) {
    log('creating subscriptions table');
    await conn.execute(
      `CREATE TABLE subscriptions (
         id                 BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         user_id            BIGINT UNSIGNED NOT NULL,
         plan_id            BIGINT UNSIGNED NOT NULL,
         order_id           BIGINT UNSIGNED NOT NULL,
         status             ENUM('pending','active','suspended','expired','cancelled','exhausted') NOT NULL DEFAULT 'pending',
         bandwidth_limit_gb INT UNSIGNED NOT NULL DEFAULT 0,
         bandwidth_used_gb  INT UNSIGNED NOT NULL DEFAULT 0,
         billing_period     ENUM('trial','monthly','quarterly','yearly') NOT NULL,
         starts_at          DATETIME(6) NOT NULL,
         expires_at         DATETIME(6) NOT NULL,
         activated_at       DATETIME(6) NULL,
         cancelled_at       DATETIME(6) NULL,
         suspended_at       DATETIME(6) NULL,
         created_at         DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at         DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         INDEX ix_subs_user (user_id),
         INDEX ix_subs_status (status)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
  }

  // 6. vpn_devices table
  const [[devicesExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vpn_devices'`
  );
  if (!devicesExists.c) {
    log('creating vpn_devices table');
    await conn.execute(
      `CREATE TABLE vpn_devices (
         id              BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         user_id         BIGINT UNSIGNED NOT NULL,
         subscription_id BIGINT UNSIGNED NOT NULL,
         device_name     VARCHAR(128) NOT NULL,
         platform        VARCHAR(64) NULL,
         status          ENUM('pending','active','revoked') NOT NULL DEFAULT 'pending',
         created_at      DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at      DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         revoked_at      DATETIME(6) NULL,
         INDEX ix_devices_user (user_id),
         INDEX ix_devices_sub (subscription_id)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
  }

  // 7. vpn_nodes table
  const [[nodesExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vpn_nodes'`
  );
  if (!nodesExists.c) {
    log('creating vpn_nodes table');
    await conn.execute(
      `CREATE TABLE vpn_nodes (
         id              BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         code            VARCHAR(64) NOT NULL,
         name            VARCHAR(128) NOT NULL,
         country         VARCHAR(64) NOT NULL,
         city            VARCHAR(64) NULL,
         region          VARCHAR(64) NULL,
         provider        VARCHAR(64) NOT NULL,
         status          ENUM('active','maintenance','offline','disabled') NOT NULL DEFAULT 'active',
         public_hostname VARCHAR(255) NULL,
         protocol        VARCHAR(32) NOT NULL DEFAULT 'wireguard',
         capacity_status VARCHAR(64) NULL,
         metadata_json   JSON NULL,
         created_at      DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at      DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         CONSTRAINT ux_nodes_code UNIQUE (code)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );

    log('seeding test vpn node');
    await conn.execute(
      `INSERT INTO vpn_nodes (code, name, country, city, provider, status, public_hostname, protocol)
       VALUES ('us-01', 'STEA USA 01', 'US', 'San Jose', 'GCP', 'active', '34.122.235.239', 'wireguard')`
    );
  }

  // 8. provisioning_jobs table
  const [[jobsExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'provisioning_jobs'`
  );
  if (!jobsExists.c) {
    log('creating provisioning_jobs table');
    await conn.execute(
      `CREATE TABLE provisioning_jobs (
         id                 BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         user_id            BIGINT UNSIGNED NOT NULL,
         subscription_id    BIGINT UNSIGNED NOT NULL,
         device_id          BIGINT UNSIGNED NULL,
         job_type           ENUM('provision_subscription') NOT NULL DEFAULT 'provision_subscription',
         status             ENUM('pending','processing','completed','failed','cancelled') NOT NULL DEFAULT 'pending',
         attempt_count      INT UNSIGNED NOT NULL DEFAULT 0,
         max_attempts       INT UNSIGNED NOT NULL DEFAULT 5,
         idempotency_key    VARCHAR(128) NOT NULL,
         lease_owner        VARCHAR(128) NULL,
         lease_expires_at   DATETIME(6) NULL,
         last_error_code    VARCHAR(64) NULL,
         last_error_message TEXT NULL,
         created_at         DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at         DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         started_at         DATETIME(6) NULL,
         completed_at       DATETIME(6) NULL,
         CONSTRAINT ux_jobs_idempotency UNIQUE (idempotency_key),
         INDEX ix_jobs_status (status)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
  }

  // 9. order_status_history table
  const [[oshExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_status_history'`
  );
  if (!oshExists.c) {
    log('creating order_status_history table');
    await conn.execute(
      `CREATE TABLE order_status_history (
         id            BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         order_id      BIGINT UNSIGNED NOT NULL,
         old_status    VARCHAR(64) NULL,
         new_status    VARCHAR(64) NOT NULL,
         actor_user_id BIGINT UNSIGNED NULL,
         actor_role    VARCHAR(64) NOT NULL,
         note          TEXT NULL,
         created_at    DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         INDEX ix_osh_order (order_id)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
  }
};
