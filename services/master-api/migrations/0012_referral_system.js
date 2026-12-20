'use strict';

exports.version = '0012';
exports.name = 'referral_system';

/**
 * Phase 2 — Referral / Affiliate system (V1).
 *
 * Three tables:
 *   referral_codes         — one short uppercase code per customer (shareable)
 *   referral_attributions  — immutable "referred_user_id -> referrer_user_id" link
 *   referral_commissions   — financial record, one per referred customer's first
 *                            approved paid order. Rate and amount are snapshotted.
 *
 * Idempotency guarantees are enforced at the DB layer:
 *   - referral_codes: UNIQUE(user_id)        -> one code per customer
 *   - referral_codes: UNIQUE(code)           -> globally unique codes
 *   - referral_attributions: UNIQUE(referred_user_id)
 *                                               -> one referrer per customer, immutable
 *   - referral_commissions: UNIQUE(attribution_id)
 *                                               -> exactly one first-purchase commission
 *                                                 per referred customer; approval retry
 *                                                 cannot create a duplicate.
 *   - referral_commissions: UNIQUE(qualifying_order_id)
 *                                               -> second safety net against duplicate
 *                                                 commission for the same order.
 *
 * Money uses DECIMAL(10,2) to match orders.amount / payments.amount_claimed.
 * commission_rate is DECIMAL(5,4) so 0.3000 is stored exactly.
 */
exports.up = async ({ conn, log }) => {
  // ==== referral_codes ====
  const [[codesExist]] = await conn.execute(`
    SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'referral_codes'
  `);
  if (!codesExist.c) {
    log('creating referral_codes table');
    await conn.execute(`
      CREATE TABLE referral_codes (
        id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id      BIGINT UNSIGNED NOT NULL,
        code         VARCHAR(16) NOT NULL,
        status       ENUM('active','revoked') NOT NULL DEFAULT 'active',
        created_at   DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        updated_at   DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),

        PRIMARY KEY (id),

        UNIQUE KEY uq_referral_codes_user (user_id),
        UNIQUE KEY uq_referral_codes_code (code),
        KEY idx_referral_codes_status (status),

        CONSTRAINT fk_referral_codes_user
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB
        DEFAULT CHARSET=utf8mb4
        COLLATE=utf8mb4_unicode_ci
    `);
  }

  // ==== referral_attributions ====
  const [[attrExist]] = await conn.execute(`
    SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'referral_attributions'
  `);
  if (!attrExist.c) {
    log('creating referral_attributions table');
    await conn.execute(`
      CREATE TABLE referral_attributions (
        id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        referred_user_id   BIGINT UNSIGNED NOT NULL,
        referrer_user_id   BIGINT UNSIGNED NOT NULL,
        referral_code_id   BIGINT UNSIGNED NOT NULL,
        registration_source VARCHAR(32) NULL,
        status             ENUM('active','voided') NOT NULL DEFAULT 'active',
        attributed_at      DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        voided_at          DATETIME(6) NULL,
        voided_reason      VARCHAR(255) NULL,

        PRIMARY KEY (id),

        UNIQUE KEY uq_referral_attributions_referred (referred_user_id),
        KEY idx_referral_attributions_referrer (referrer_user_id, status),

        CONSTRAINT fk_ref_attr_referred
          FOREIGN KEY (referred_user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_ref_attr_referrer
          FOREIGN KEY (referrer_user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_ref_attr_code
          FOREIGN KEY (referral_code_id) REFERENCES referral_codes(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB
        DEFAULT CHARSET=utf8mb4
        COLLATE=utf8mb4_unicode_ci
    `);
  }

  // ==== referral_commissions ====
  const [[commExist]] = await conn.execute(`
    SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'referral_commissions'
  `);
  if (!commExist.c) {
    log('creating referral_commissions table');
    await conn.execute(`
      CREATE TABLE referral_commissions (
        id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        attribution_id       BIGINT UNSIGNED NOT NULL,
        referrer_user_id      BIGINT UNSIGNED NOT NULL,
        referred_user_id      BIGINT UNSIGNED NOT NULL,
        qualifying_order_id  BIGINT UNSIGNED NOT NULL,
        order_amount          DECIMAL(10,2) NOT NULL,
        order_currency        VARCHAR(10) NOT NULL DEFAULT 'CNY',
        commission_rate       DECIMAL(5,4) NOT NULL,
        commission_amount     DECIMAL(10,2) NOT NULL,
        status                ENUM('pending','paid','voided') NOT NULL DEFAULT 'pending',
        created_at            DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        paid_at               DATETIME(6) NULL,
        paid_by               BIGINT UNSIGNED NULL,
        payout_reference      VARCHAR(255) NULL,
        payout_note           TEXT NULL,
        voided_at             DATETIME(6) NULL,
        voided_by             BIGINT UNSIGNED NULL,
        voided_reason         VARCHAR(255) NULL,

        PRIMARY KEY (id),

        UNIQUE KEY uq_referral_commissions_attribution (attribution_id),
        UNIQUE KEY uq_referral_commissions_order (qualifying_order_id),
        KEY idx_referral_commissions_referrer_status (referrer_user_id, status),
        KEY idx_referral_commissions_status (status),
        KEY idx_referral_commissions_paid (paid_at),

        CONSTRAINT fk_ref_comm_attribution
          FOREIGN KEY (attribution_id) REFERENCES referral_attributions(id) ON DELETE RESTRICT,
        CONSTRAINT fk_ref_comm_referrer
          FOREIGN KEY (referrer_user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_ref_comm_referred
          FOREIGN KEY (referred_user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_ref_comm_order
          FOREIGN KEY (qualifying_order_id) REFERENCES orders(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB
        DEFAULT CHARSET=utf8mb4
        COLLATE=utf8mb4_unicode_ci
    `);
  }

  log('0012 referral_system applied');
};
