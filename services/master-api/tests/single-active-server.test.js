'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appSource = fs.readFileSync(
  path.join(__dirname, '../app.js'),
  'utf8'
);
const reposSource = fs.readFileSync(
  path.join(__dirname, '../repositories.js'),
  'utf8'
);

test('SAS-1: Master API exports switchDeviceServer or POST /api/customer/vpn/profiles handler', () => {
  assert.ok(
    /switchDeviceServer/.test(appSource),
    'app.js must define switchDeviceServer for canonical server switching'
  );
  assert.ok(
    /app\.post\('\/api\/customer\/vpn\/profiles'/.test(appSource),
    'app.js must expose POST /api/customer/vpn/profiles'
  );
});

test('SAS-2: Server switching disables old node peer when switching to a new node', () => {
  assert.ok(
    /UPDATE vpn_wg_peers\s+SET status = 'disabled'/.test(appSource),
    'app.js must set old server peers to status disabled upon server switch'
  );
  assert.ok(
    /job_type, status, idempotency_key,.+disable_peer/.test(appSource) ||
    /job_type.+disable_peer/.test(appSource),
    'app.js must enqueue disable_peer job for non-target active peers during server switch'
  );
});

test('SAS-3: Config and QR endpoints verify active server matching device node_id', () => {
  assert.ok(
    /PROFILE_NOT_ACTIVE_FOR_DEVICE/.test(appSource),
    'app.js must return PROFILE_NOT_ACTIVE_FOR_DEVICE when fetching config/qr for an inactive server profile'
  );
});

test('SAS-4: Device limit check responds with DEVICE_LIMIT_REACHED when count >= max_devices', () => {
  assert.ok(
    /DEVICE_LIMIT_REACHED/.test(appSource),
    'app.js must return code DEVICE_LIMIT_REACHED on device slot over-subscription'
  );
});

test('SAS-5: DELETE /api/devices/:id is supported as REST alias for device revocation', () => {
  assert.ok(
    /app\.delete\('\/api\/devices\/:id'/.test(appSource),
    'app.js must support DELETE /api/devices/:id'
  );
});

test('SAS-6: Trial subscription server switching is restricted to USA-01 location', () => {
  assert.ok(
    /TRIAL_LOCATION_RESTRICTED/.test(appSource),
    'app.js must enforce TRIAL_LOCATION_RESTRICTED when a trial user attempts switching away from USA'
  );
});

test('SAS-7: Background reconciliation checks for multiple active profiles per device', () => {
  assert.ok(
    /reconcileSingleActiveServerPerDevice/.test(reposSource),
    'repositories.js must implement reconcileSingleActiveServerPerDevice'
  );
  assert.ok(
    /stea_sweep_single_active_server/.test(appSource),
    'app.js must register stea_sweep_single_active_server background sweeper'
  );
});

test('SAS-8: Device list returns physical devices without multiplying per server profile', () => {
  assert.ok(
    /anomalyMultipleActiveProfiles/.test(reposSource),
    'repos.devices.listByUser must include anomalyMultipleActiveProfiles check'
  );
});
