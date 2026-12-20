'use strict';

exports.version = '0019';
exports.name = 'trial_schema_repair';

exports.up = async ({ conn, log }) => {
  log('repairing payments.payment_reference if missing');

  const [[paymentReferenceColumn]] = await conn.execute(
    `SELECT COUNT(*) AS c
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'payments'
        AND COLUMN_NAME = 'payment_reference'`
  );

  if (!Number(paymentReferenceColumn.c)) {
    await conn.execute(
      `ALTER TABLE payments
         ADD COLUMN payment_reference VARCHAR(128) NULL AFTER payer_name`
    );
    log('added payments.payment_reference');
  } else {
    log('payments.payment_reference already exists');
  }

  log('locking trial plan to 10 GB and 1 device');

  await conn.execute(
    `UPDATE plans
        SET bandwidth_limit_gb = 10,
            max_devices = 1,
            is_trial = 1,
            is_active = 1,
            description = '3-hour free trial with 10GB high-speed data and 1 device',
            short_description = '3 hours · 10 GB · 1 device · all servers'
      WHERE code = 'trial'`
  );

  log('confirming trial runtime duration is 3 hours');

  await conn.execute(
    `INSERT INTO business_settings (setting_key, setting_value)
     VALUES ('trial_duration_hours', '3')
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`
  );

  log('migration 0019 complete');
};
