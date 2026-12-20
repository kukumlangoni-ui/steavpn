'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MIG = path.resolve(__dirname, '..', 'migrations', '0016_multicurrency_order_snapshots.js');
const migSource = fs.readFileSync(MIG, 'utf8');

test('0016 version and name are set', () => {
  // eslint-disable-next-line global-require
  const mig = require(MIG);
  assert.equal(mig.version, '0016');
  assert.equal(mig.name, 'multicurrency_order_snapshots');
});

test('0016 migration adds five snapshot columns idempotently', () => {
  const columns = [
    'base_amount',
    'base_currency',
    'exchange_rate',
    'country_code',
    'pricing_version',
  ];
  for (const col of columns) {
    const pat = new RegExp(`ADD COLUMN\\s+${col}\\s+`);
    assert.match(migSource, pat, `missing ADD COLUMN ${col}`);
    const guardPat = new RegExp(
      `if\\s*\\(\\s*!\\s*\\(await\\s+columnExists\\(\\s*conn\\s*,\\s*['"]orders['"]\\s*,\\s*['"]${col}['"]\\s*\\)\\s*\\)`
    );
    assert.match(migSource, guardPat, `missing columnExists guard for ${col}`);
  }
  assert.match(migSource, /base_amount\s+DECIMAL\(\s*14\s*,\s*4\s*\)\s+NULL/i);
  assert.match(migSource, /base_currency\s+VARCHAR\(\s*10\s*\)\s+NULL/i);
  assert.match(migSource, /exchange_rate\s+DECIMAL\(\s*16\s*,\s*8\s*\)\s+NULL/i);
  assert.match(migSource, /country_code\s+CHAR\(\s*2\s*\)\s+NULL/i);
  assert.match(migSource, /pricing_version\s+VARCHAR\(\s*32\s*\)\s+NULL/i);
});

test('0016 backfill sets legacy pricing_version, base_amount=amount, exchange_rate=1', () => {
  assert.match(migSource, /base_amount\s*=\s*amount/i);
  assert.match(migSource, /base_currency\s*=\s*currency/i);
  assert.match(migSource, /exchange_rate\s*=\s*1/);
  assert.match(migSource, /pricing_version\s*=\s*['"]legacy['"]/i);
  assert.match(
    migSource,
    /WHERE\s+base_amount\s+IS\s+NULL\s+OR\s+base_currency\s+IS\s+NULL\s+OR\s+exchange_rate\s+IS\s+NULL\s+OR\s+pricing_version\s+IS\s+NULL/i
  );
});

test('0016 up function is present + async + safe (no DROP, no destructive schema changes)', () => {
  assert.match(migSource, /exports\.up\s*=\s*async\s*\(/);
  assert.doesNotMatch(migSource, /DROP\s+COLUMN/i);
  assert.doesNotMatch(migSource, /DROP\s+TABLE/i);
  assert.doesNotMatch(migSource, /RENAME\s+COLUMN/i);
  // Migration is not run automatically: no child_process.exec(mysql) calls
  assert.doesNotMatch(migSource, /child_process|\.exec\(/);
});
