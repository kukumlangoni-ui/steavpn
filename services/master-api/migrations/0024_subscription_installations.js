'use strict';

exports.version = '0024';
exports.name = 'subscription_installations';

exports.up = async function up(context) {
  const conn = context && context.conn ? context.conn : context;

  if (!conn || typeof conn.execute !== 'function') {
    throw new Error('migration 0024 requires a database connection');
  }

  const [cols] = await conn.execute(`
    SELECT COUNT(*) AS n
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'subscription_access_tokens'
       AND COLUMN_NAME = 'device_id'
  `);

  if (!Number(cols?.[0]?.n || 0)) {
    await conn.execute(`
      ALTER TABLE subscription_access_tokens
      ADD COLUMN device_id BIGINT UNSIGNED NULL AFTER subscription_id
    `);
  }

  const [idx] = await conn.execute(`
    SELECT COUNT(*) AS n
      FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'subscription_access_tokens'
       AND INDEX_NAME = 'idx_subscription_access_device'
  `);

  if (!Number(idx?.[0]?.n || 0)) {
    await conn.execute(`
      ALTER TABLE subscription_access_tokens
      ADD INDEX idx_subscription_access_device (device_id)
    `);
  }

  const [fk] = await conn.execute(`
    SELECT COUNT(*) AS n
      FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE()
       AND TABLE_NAME = 'subscription_access_tokens'
       AND CONSTRAINT_NAME = 'fk_subscription_access_device'
       AND CONSTRAINT_TYPE = 'FOREIGN KEY'
  `);

  if (!Number(fk?.[0]?.n || 0)) {
    await conn.execute(`
      ALTER TABLE subscription_access_tokens
      ADD CONSTRAINT fk_subscription_access_device
        FOREIGN KEY (device_id)
        REFERENCES vpn_devices(id)
        ON DELETE SET NULL
    `);
  }
};
