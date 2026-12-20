'use strict';

exports.version = '0011';
exports.name = 'subscription_access_tokens';

exports.up = async ({ conn, log }) => {
  log('creating secure subscription access token table');

  await conn.execute(`
    CREATE TABLE IF NOT EXISTS subscription_access_tokens (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id BIGINT UNSIGNED NOT NULL,
      subscription_id BIGINT UNSIGNED NOT NULL,
      token_hash CHAR(64) NOT NULL,
      token_prefix VARCHAR(16) NOT NULL,
      status ENUM('active','revoked') NOT NULL DEFAULT 'active',
      created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      last_used_at DATETIME(6) NULL,
      revoked_at DATETIME(6) NULL,

      PRIMARY KEY (id),

      UNIQUE KEY uq_subscription_access_token_hash (token_hash),

      KEY idx_subscription_access_user (user_id),
      KEY idx_subscription_access_subscription (subscription_id),
      KEY idx_subscription_access_status (status),

      CONSTRAINT fk_subscription_access_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

      CONSTRAINT fk_subscription_access_subscription
        FOREIGN KEY (subscription_id)
        REFERENCES subscriptions(id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB
      DEFAULT CHARSET=utf8mb4
      COLLATE=utf8mb4_unicode_ci
  `);

  log('0011 subscription_access_tokens applied');
};

exports.down = async ({ conn, log }) => {
  log('dropping subscription_access_tokens');

  await conn.execute(`
    DROP TABLE IF EXISTS subscription_access_tokens
  `);
};
