'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const migration = require('../migrations/0020_orders_payment_reference');

function createConn({ hasColumn }) {
  const alterStatements = [];

  return {
    alterStatements,
    async execute(sql) {
      if (/INFORMATION_SCHEMA\.COLUMNS/i.test(sql)) {
        return [[{ c: hasColumn ? 1 : 0 }]];
      }

      if (/ALTER\s+TABLE\s+orders/i.test(sql)) {
        alterStatements.push(sql);
        hasColumn = true;
        return [{ affectedRows: 0 }];
      }

      return [[]];
    },
  };
}

test('0020 adds orders.payment_reference when missing', async () => {
  const conn = createConn({ hasColumn: false });
  const logs = [];

  await migration.up({ conn, log: (msg) => logs.push(msg) });

  assert.equal(conn.alterStatements.length, 1);
  assert.match(conn.alterStatements[0], /ADD COLUMN payment_reference VARCHAR\(128\) NULL/i);
  assert.match(conn.alterStatements[0], /AFTER payment_provider/i);
  assert.ok(logs.includes('added orders.payment_reference'));
});

test('0020 is idempotent when orders.payment_reference already exists', async () => {
  const conn = createConn({ hasColumn: true });

  await migration.up({ conn, log: () => {} });

  assert.equal(conn.alterStatements.length, 0);
});
