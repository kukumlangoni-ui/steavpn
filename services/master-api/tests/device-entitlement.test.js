'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');

const repoSource = fs.readFileSync(
  path.join(ROOT, 'services/master-api/repositories.js'),
  'utf8'
);

const appSource = fs.readFileSync(
  path.join(ROOT, 'services/master-api/app.js'),
  'utf8'
);

const migrationSource = fs.readFileSync(
  path.join(
    ROOT,
    'services/master-api/migrations/0014_device_entitlement_backfill.js'
  ),
  'utf8'
);

function entitlement(snapshot, plan) {
  const snap = Number(snapshot || 0);
  const planLimit = Number(plan || 0);

  if (snap > 0) return Math.max(1, Math.trunc(snap));
  if (planLimit > 0) return Math.max(1, Math.trunc(planLimit));

  return 1;
}

test('device entitlement: purchased snapshot wins over changed plan', () => {
  assert.equal(entitlement(5, 8), 5);
});

test('device entitlement: legacy NULL snapshot falls back to plan', () => {
  assert.equal(entitlement(null, 5), 5);
});

test('device entitlement: zero snapshot falls back to plan', () => {
  assert.equal(entitlement(0, 5), 5);
});

test('device entitlement: malformed/missing values defensively fall back to 1', () => {
  assert.equal(entitlement(null, null), 1);
  assert.equal(entitlement(0, 0), 1);
});

test('subscription repositories prioritize orders.max_devices_snapshot', () => {
  const matches =
    repoSource.match(/NULLIF\(o\.max_devices_snapshot,\s*0\)/g) || [];

  assert.ok(
    matches.length >= 3,
    `expected >=3 repository snapshot entitlement queries, found ${matches.length}`
  );
});

test('device registration backend prioritizes purchased snapshot', () => {
  assert.match(
    appSource,
    /NULLIF\(o\.max_devices_snapshot,\s*0\)[\s\S]{0,200}NULLIF\(p\.max_devices,\s*0\)/
  );
});

test('admin VPN client backend prioritizes purchased snapshot', () => {
  assert.match(
    appSource,
    /NULLIF\(o\.max_devices_snapshot,\s*0\)[\s\S]{0,200}NULLIF\(pl\.max_devices,\s*0\)/
  );
});

test('0014 only backfills NULL or zero snapshots', () => {
  assert.match(
    migrationSource,
    /max_devices_snapshot IS NULL/
  );

  assert.match(
    migrationSource,
    /max_devices_snapshot = 0/
  );

  assert.doesNotMatch(
    migrationSource,
    /SET\s+o\.max_devices_snapshot[\s\S]*WHERE\s+1\s*=\s*1/i
  );
});
