'use strict';

exports.version = '0020';
exports.name = 'orders_payment_reference';

exports.up = async ({ conn, log }) => {
  log('checking orders.payment_reference');

  const [[column]] = await conn.execute(
    `SELECT COUNT(*) AS c
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'orders'
        AND COLUMN_NAME = 'payment_reference'`
  );

  if (!Number(column.c)) {
    log('adding orders.payment_reference');

    await conn.execute(
      `ALTER TABLE orders
         ADD COLUMN payment_reference VARCHAR(128) NULL
         AFTER payment_provider`
    );

    log('added orders.payment_reference');
  } else {
    log('orders.payment_reference already exists');
  }

  log('migration 0020 complete');
};
