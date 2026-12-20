'use strict';

exports.version = '0021';
exports.name = 'admin_account_type';

exports.up = async ({ conn, log }) => {
  log('adding production/test account distinction');

  const [[col]] = await conn.execute(
    `SELECT COUNT(*) AS c
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'users'
        AND COLUMN_NAME = 'account_type'`
  );

  if (!Number(col.c)) {
    await conn.execute(
      `ALTER TABLE users
         ADD COLUMN account_type ENUM('production','test','unknown')
         NOT NULL DEFAULT 'unknown'
         AFTER customer_class`
    );
  }

  const [[idx]] = await conn.execute(
    `SELECT COUNT(*) AS c
       FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'users'
        AND INDEX_NAME = 'ix_users_account_type'`
  );

  if (!Number(idx.c)) {
    await conn.execute(`CREATE INDEX ix_users_account_type ON users (account_type, role, id)`);
  }

  log('0021 admin_account_type applied');
};
