'use strict';

exports.version = '0022';
exports.name = 'customer_temp_password';

exports.up = async function up(context) {
  const conn = context && context.conn ? context.conn : context;
  if (!conn || typeof conn.execute !== 'function') {
    throw new Error('migration 0022 requires a database connection');
  }
  const [rows] = await conn.execute(`
    SELECT COUNT(*) AS n
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'users'
       AND COLUMN_NAME = 'must_change_password'
  `);

  if (!Number(rows?.[0]?.n || 0)) {
    await conn.execute(`
      ALTER TABLE users
      ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0
      AFTER auth_version
    `);
  }
};
