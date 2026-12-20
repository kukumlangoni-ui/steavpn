'use strict';

exports.version = '0010';
exports.name = 'customer_crm';

exports.up = async ({ conn, log }) => {
  log('adding customer CRM fields');

  const addCol = async (name, def) => {
    const [[row]] = await conn.execute(
      `SELECT COUNT(*) AS c
         FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'users'
          AND COLUMN_NAME = ?`,
      [name]
    );

    if (!Number(row.c)) {
      await conn.execute(`ALTER TABLE users ADD COLUMN ${name} ${def}`);
    }
  };

  await addCol('full_name', 'VARCHAR(160) NULL');
  await addCol('phone', 'VARCHAR(40) NULL');
  await addCol('whatsapp_number', 'VARCHAR(40) NULL');
  await addCol('wechat_id', 'VARCHAR(100) NULL');
  await addCol('country', 'VARCHAR(100) NULL');
  await addCol('customer_class', "VARCHAR(30) NOT NULL DEFAULT 'normal'");
  await addCol('preferred_language', "VARCHAR(10) NOT NULL DEFAULT 'en'");
  await addCol('admin_notes', 'TEXT NULL');
  await addCol('deactivated_at', 'DATETIME(6) NULL');

  log('0010 customer_crm applied');
};
