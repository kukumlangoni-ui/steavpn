'use strict';

/**
 * STEA VPN — Multi-Server WireGuard regression suite (Phase 20).
 *
 * Covers MS-1 .. MS-26:
 *   - Pure helper logic (eligibility, recommendation, naming, projection)
 *     via the canonical multiServerVpn.js module.
 *   - Source-level guarantees (ownership checks, idempotency, device-revoke
 *     safety, heartbeat backward compatibility, bounded auth recovery) via
 *     regex assertions against app.js / repositories.js / migrations /
 *     lib/customerAuth.tsx — same convention used by device-entitlement.test.js.
 *
 * No database, no network. Deterministic.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const multi = require('../multiServerVpn.js');

const ROOT = path.resolve(__dirname, '../../..');
const appSource = fs.readFileSync(
  path.join(ROOT, 'services/master-api/app.js'),
  'utf8'
);
const reposSource = fs.readFileSync(
  path.join(ROOT, 'services/master-api/repositories.js'),
  'utf8'
);
const migrationSource = fs.readFileSync(
  path.join(ROOT, 'services/master-api/migrations/0003_phase2a_nodeops.js'),
  'utf8'
);
const customerAuthSource = fs.readFileSync(
  path.join(ROOT, 'lib/customerAuth.tsx'),
  'utf8'
);

const installationMigrationSource = fs.readFileSync(
  path.join(ROOT, 'services/master-api/migrations/0024_subscription_installations.js'),
  'utf8'
);

// ── Test fixtures ───────────────────────────────────────────────────────────

const BASE_SETTINGS = {
  heartbeat_online_seconds: 60,
  heartbeat_offline_seconds: 180,
};

function makeNode(overrides = {}) {
  const now = Date.now();
  return {
    id: 1,
    code: 'SG-01',
    name: 'Singapore 01',
    country: 'SG',
    city: 'Singapore',
    region: 'asia',
    provider: 'acme',
    status: 'active',
    peer_capacity: 200,
    peer_capacity_admin: 200,
    last_heartbeat_at: new Date(now - 5_000).toISOString(),
    ...overrides,
  };
}

function makeHealthyRuntime(overrides = {}) {
  return {
    executionMode: 'live',
    dryRun: false,
    wireguardHealthy: true,
    peerCountCurrent: 23,
    peerEnabledCount: 23,
    peerConnectedCount: 10,
    ...overrides,
  };
}

function evaluate(node, runtime, settings) {
  return multi.evaluateVpnNode(node, runtime || {}, settings || BASE_SETTINGS);
}

// A fully-eligible node fixture.
function eligibleNode(overrides = {}) {
  return evaluate(makeNode(overrides), makeHealthyRuntime(), BASE_SETTINGS);
}

// ── MS-1: same device may have peer on node A and node B ────────────────────

test('MS-1: same device may have a peer on node A and node B (eligibility is per-node, not per-device)', () => {
  const nodeA = eligibleNode({ id: 1, code: 'SG-01' });
  const nodeB = eligibleNode({ id: 2, code: 'US-01' });
  assert.equal(nodeA.eligible, true);
  assert.equal(nodeB.eligible, true);
  // The DB UNIQUE(device_id, node_id) allows one peer per (device, node) —
  // so the same device can hold a peer on both. Eligibility does not gate on
  // device identity.
  assert.notEqual(nodeA.node.id, nodeB.node.id);
});

// ── MS-2: same device + same node remains unique/idempotent ─────────────────

test('MS-2: same device + same node uniqueness is enforced by DB constraint', () => {
  // The uniqueness is DB-enforced; verify the migration declares it.
  assert.match(
    migrationSource,
    /UNIQUE\s*\(\s*device_id,\s*node_id\s*\)/i,
    'migration 0003 must declare UNIQUE(device_id, node_id)'
  );
  // And the helper classifyProfileStatus is deterministic for the same peer.
  const peer = { status: 'active' };
  assert.equal(multi.classifyProfileStatus(peer), multi.classifyProfileStatus(peer));
});

// ── MS-3: different devices on same node are allowed ───────────────────────

test('MS-3: different devices on the same node are allowed', () => {
  const node = makeNode({ id: 1, code: 'SG-01' });
  const rt = makeHealthyRuntime();
  const ev = evaluate(node, rt, BASE_SETTINGS);
  assert.equal(ev.eligible, true);
  // Eligibility has no concept of "device already used this node" — multiple
  // devices may each get a peer here.
  assert.equal(ev.reasons.length, 0);
});

// ── MS-4: offline node not customer eligible ────────────────────────────────

test('MS-4: offline node is not customer eligible', () => {
  const node = makeNode({ last_heartbeat_at: new Date(Date.now() - 600_000).toISOString() });
  const ev = evaluate(node, makeHealthyRuntime(), BASE_SETTINGS);
  assert.equal(ev.eligible, false);
  assert.ok(ev.reasons.includes('heartbeat_offline'));
});

// ── MS-5: degraded node not customer eligible ───────────────────────────────

test('MS-5: degraded node is not customer eligible', () => {
  const node = makeNode({ last_heartbeat_at: new Date(Date.now() - 120_000).toISOString() });
  const ev = evaluate(node, makeHealthyRuntime(), BASE_SETTINGS);
  assert.equal(ev.eligible, false);
  assert.ok(ev.reasons.includes('heartbeat_degraded'));
});

// ── MS-6: WireGuard unhealthy node not eligible ─────────────────────────────

test('MS-6: WireGuard-unhealthy node is not eligible', () => {
  const ev = evaluate(makeNode(), makeHealthyRuntime({ wireguardHealthy: false }), BASE_SETTINGS);
  assert.equal(ev.eligible, false);
  assert.ok(ev.reasons.includes('wireguard_unhealthy'));
});

// ── MS-7: SAFE node not eligible ────────────────────────────────────────────

test('MS-7: SAFE (dry-run) node is not eligible', () => {
  const ev = evaluate(makeNode(), makeHealthyRuntime({ executionMode: 'safe', dryRun: true }), BASE_SETTINGS);
  assert.equal(ev.eligible, false);
  assert.ok(ev.reasons.includes('execution_safe'));
});


test('MS-7A: fresh persisted node health remains eligible when local runtime cache is empty', () => {
  const node = makeNode({
    wireguardHealthy: true,
    executionMode: 'live',
  });

  const ev = evaluate(node, {}, BASE_SETTINGS);

  assert.equal(ev.eligible, true);
  assert.equal(ev.health.wireguardHealthy, true);
  assert.equal(ev.health.executionMode, 'live');
});

test('MS-7B: persisted WireGuard unhealthy state still blocks with empty local runtime cache', () => {
  const node = makeNode({
    wireguardHealthy: false,
    executionMode: 'live',
  });

  const ev = evaluate(node, {}, BASE_SETTINGS);

  assert.equal(ev.eligible, false);
  assert.ok(ev.reasons.includes('wireguard_unhealthy'));
});

test('MS-7C: persisted SAFE execution mode still blocks with empty local runtime cache', () => {
  const node = makeNode({
    wireguardHealthy: true,
    executionMode: 'safe',
  });

  const ev = evaluate(node, {}, BASE_SETTINGS);

  assert.equal(ev.eligible, false);
  assert.ok(ev.reasons.includes('execution_safe'));
});

// ── MS-8: provisioning-disabled node not eligible ───────────────────────────

test('MS-8: provisioning-disabled node is not eligible', () => {
  const ev = evaluate(makeNode({ provisioning_enabled: 0 }), makeHealthyRuntime(), BASE_SETTINGS);
  assert.equal(ev.eligible, false);
  assert.ok(ev.reasons.includes('provisioning_disabled'));
});

// ── MS-9: maintenance node not eligible ─────────────────────────────────────

test('MS-9: maintenance node is not eligible', () => {
  const ev = evaluate(makeNode({ status: 'maintenance' }), makeHealthyRuntime(), BASE_SETTINGS);
  assert.equal(ev.eligible, false);
  assert.ok(ev.reasons.includes('maintenance'));
});

// ── MS-10: capacity-full node not eligible ──────────────────────────────────

test('MS-10: capacity-full node is not eligible', () => {
  const ev = evaluate(
    makeNode({ peer_capacity: 200, peer_capacity_admin: 200 }),
    makeHealthyRuntime({ peerCountCurrent: 200 }),
    BASE_SETTINGS
  );
  assert.equal(ev.eligible, false);
  assert.ok(ev.reasons.includes('capacity_full'));
});

// ── MS-11: recommendation chooses an eligible node ──────────────────────────

test('MS-11: recommendation chooses an eligible node and skips ineligible ones', () => {
  const eligible = eligibleNode({ id: 2, code: 'US-01' });
  const ineligible = evaluate(
    makeNode({ id: 1, code: 'JP-01', last_heartbeat_at: new Date(Date.now() - 600_000).toISOString() }),
    makeHealthyRuntime(),
    BASE_SETTINGS
  );
  const pick = multi.recommendNode([ineligible, eligible]);
  assert.ok(pick, 'should return a recommendation');
  assert.equal(pick.node.id, 2);
  assert.equal(pick.evaluated.eligible, true);
});

// ── MS-12: lower utilization improves score ─────────────────────────────────

test('MS-12: lower utilization yields a higher recommendation score', () => {
  const lowUtil = evaluate(
    makeNode({ peer_capacity: 200, peer_capacity_admin: 200 }),
    makeHealthyRuntime({ peerCountCurrent: 10 }),
    BASE_SETTINGS
  );
  const highUtil = evaluate(
    makeNode({ peer_capacity: 200, peer_capacity_admin: 200 }),
    makeHealthyRuntime({ peerCountCurrent: 190 }),
    BASE_SETTINGS
  );
  const lowScore = multi.recommendationScore(lowUtil);
  const highScore = multi.recommendationScore(highUtil);
  assert.ok(lowScore > highScore, `low-util (${lowScore}) must outrank high-util (${highScore})`);
});

// ── MS-13: unhealthy regional-preference node does not win ──────────────────

test('MS-13: unhealthy regional-preference node does not win over a healthy non-preferred node', () => {
  // SG-01 is in the default region preference list but is offline.
  const preferredButOffline = evaluate(
    makeNode({ id: 1, code: 'SG-01', last_heartbeat_at: new Date(Date.now() - 600_000).toISOString() }),
    makeHealthyRuntime(),
    BASE_SETTINGS
  );
  // ZA-01 is NOT region-preferred but is healthy.
  const healthyNonPreferred = eligibleNode({ id: 2, code: 'ZA-01' });
  const pick = multi.recommendNode([preferredButOffline, healthyNonPreferred]);
  assert.ok(pick);
  assert.equal(pick.node.id, 2, 'healthy non-preferred node must win over unhealthy preferred node');
  assert.equal(pick.evaluated.eligible, true);
});

// ── MS-14: server catalog exposes no secrets ────────────────────────────────

test('MS-14: safeNodeFields exposes no secrets or private material', () => {
  const node = makeNode({
    token_hash: 'SECRET',
    private_key: 'SECRET',
    node_secret: 'SECRET',
    metadata_json: 'SECRET',
  });
  const projected = multi.safeNodeFields(node, multi.computeNodeHealthState(node, makeHealthyRuntime(), BASE_SETTINGS));
  assert.ok(projected, 'projection must return an object');
  const json = JSON.stringify(projected);
  for (const secret of ['SECRET', 'token_hash', 'private_key', 'node_secret', 'metadata_json', 'publicHostname', 'public_hostname']) {
    assert.ok(!json.includes(secret), `projected catalog must not expose ${secret}`);
  }
  // And the secret-field allowlist is non-empty.
  assert.ok(multi.NODE_SECRET_FIELDS.size > 0);
  assert.ok(multi.NODE_SECRET_FIELDS.has('private_key'));
  assert.ok(multi.NODE_SECRET_FIELDS.has('node_secret'));
});

// ── MS-15: customer cannot request profile for another customer's device ────

test('MS-15: POST /api/customer/vpn/profiles enforces device ownership', () => {
  const endpointBlock = appSource.slice(
    appSource.indexOf('async function switchDeviceServer'),
    appSource.indexOf('async function switchDeviceServer') + 1200
  );
  assert.match(endpointBlock, /repos\.devices\.findById/);
  assert.match(endpointBlock, /String\(dev\.user_id\)\s*!==\s*String\(userId\)/);
  assert.match(endpointBlock, /Device not found/);
});

// ── MS-16: customer cannot download another customer's config ───────────────

test('MS-16: node-scoped config/qr endpoints verify ownership + peer ownership', () => {
  const helper = appSource.slice(
    appSource.indexOf('async function resolveOwnedPeerByDeviceNode'),
    appSource.indexOf('async function resolveOwnedPeerByDeviceNode') + 2000
  );
  // device ownership
  assert.match(helper, /String\(dev\.user_id\)\s*!==\s*String\(userId\)/);
  // peer ownership (defense in depth)
  assert.match(helper, /String\(peer\.user_id\)\s*!==\s*String\(userId\)/);
  // both config + qr routes use the helper
  assert.match(appSource, /\/api\/customer\/vpn\/profiles\/:deviceId\/:nodeCode\/config/);
  assert.match(appSource, /\/api\/customer\/vpn\/profiles\/:deviceId\/:nodeCode\/qr/);
});

// ── MS-17: full device revoke handles all peers ─────────────────────────────

test('MS-17: full device revoke reaches every peer (no LIMIT 1) and enqueues revoke per node', () => {
  const block = appSource.slice(
    appSource.indexOf("app.post('/api/devices/:id/revoke'"),
    appSource.indexOf("app.post('/api/devices/:id/revoke'") + 2000
  );
  assert.match(block, /listByDeviceId/);
  assert.match(block, /peersToRevoke/);
  assert.match(block, /revoke_peer/);
  // The dangerous old "SELECT ... LIMIT 1" pattern must NOT be present here.
  const limitMatch = block.match(/FROM\s+vpn_wg_peers[\s\S]*?LIMIT\s+1/i);
  assert.equal(limitMatch, null, 'device revoke must not use LIMIT 1 on vpn_wg_peers');
});

// ── MS-18: single profile revoke does not revoke other peers ────────────────

test('MS-18: single profile revoke touches only one peer', () => {
  const block = appSource.slice(
    appSource.indexOf("app.post('/api/admin/peers/:id/revoke'"),
    appSource.indexOf("app.post('/api/admin/peers/:id/revoke'") + 1600
  );
  assert.ok(block.length > 0, 'single profile revoke endpoint must exist');
  // Sets status on the single peer id, no listByDeviceId (which would imply a sweep).
  assert.match(block, /repos\.vpnWgPeers\.setStatus\(peerId/);
  assert.ok(!/listByDeviceId/.test(block), 'single profile revoke must not sweep the whole device');
});

// ── MS-19: profiles do not count as devices ─────────────────────────────────

test('MS-19: hidden installations are not blocked by plan device-count limits during subscription rebind', () => {
  const start = appSource.indexOf('async function reconcileDeviceSubscription');
  const end = appSource.indexOf('async function ensureServerProfile', start);
  const block = appSource.slice(start, end);

  assert.ok(block.length > 0, 'reconcileDeviceSubscription must exist');
  assert.ok(!/DEVICE_LIMIT_EXCEEDED/.test(block));
  assert.ok(!/max_devices/.test(block));
  assert.ok(!/Plan device limit reached/.test(block));
  assert.match(block, /UPDATE vpn_devices/);
  assert.match(block, /UPDATE vpn_wg_peers/);
});

// ── MS-20: duplicate profile POST does not create a duplicate active peer ───

test('MS-20: ensureServerProfile reuses active/pending peers and restores disabled peers', () => {
  const start = appSource.indexOf('async function ensureServerProfile');
  const block = appSource.slice(start, start + 4200);

  assert.match(block, /findByDeviceAndNode\(device\.id,\s*node\.id\)/);

  // Active and pending profiles are already usable/in-flight and are reused.
  assert.match(
    block,
    /\['active',\s*'pending'\]\.includes\(String\(existing\.status\)\)/
  );
  assert.match(block, /created:\s*false/);

  // Disabled legacy profiles are restored, not treated as immediately active.
  assert.match(
    block,
    /String\(existing\.status\)\s*===\s*'disabled'/
  );
  assert.match(block, /job_type\s*=\s*'enable_peer'/);
});

// ── MS-21: existing pending device+node provisioning is reused ──────────────

test('MS-21: existing pending/processing enable job for device+node is reused', () => {
  const start = appSource.indexOf('async function ensureServerProfile');
  const block = appSource.slice(start, start + 4200);

  assert.match(block, /FROM provisioning_jobs/);
  assert.match(
    block,
    /WHERE\s+device_id\s*=\s*\?\s+AND\s+node_id\s*=\s*\?/
  );
  assert.match(block, /job_type\s*=\s*'enable_peer'/);
  assert.match(block, /status IN \('pending','processing'\)/);

  // Existing enable job id is reused; insertion happens only when no job exists.
  assert.match(
    block,
    /let jobId\s*=\s*enableRows\[0\][\s\S]*?if\s*\(!jobId\)/
  );
});

// ── MS-22: old peerId config/QR endpoints remain supported ──────────────────

test('MS-22: legacy peerId config/QR endpoints remain supported', () => {
  assert.match(appSource, /\/api\/customer\/config\/:peerId/);
  assert.match(appSource, /\/api\/customer\/qrcode\/:peerId/);
  assert.match(appSource, /\/api\/subscription\/:token\/wireguard\/:peerId/);
});

// ── MS-23: heartbeat schema accepts old payload without egress fields ───────

test('MS-23: heartbeat schema marks all egress fields optional/nullable (old payloads accepted)', () => {
  assert.match(appSource, /dnsReachable:\s*z\.boolean\(\)\.optional\(\)\.nullable\(\)/);
  assert.match(appSource, /egressReachable:\s*z\.boolean\(\)\.optional\(\)\.nullable\(\)/);
  assert.match(appSource, /internetReachable:\s*z\.boolean\(\)\.optional\(\)\.nullable\(\)/);
});

// ── MS-24: heartbeat schema accepts new optional egress fields ──────────────

test('MS-24: heartbeat schema stores new egress fields into runtime state when present', () => {
  const block = appSource.slice(
    appSource.indexOf("app.post('/api/node/heartbeat'"),
    appSource.indexOf("app.post('/api/node/heartbeat'") + 1600
  );
  assert.match(block, /dnsReachable:\s*parsed\.data\.dnsReachable\s*\?\?\s*null/);
  assert.match(block, /egressReachable:\s*parsed\.data\.egressReachable\s*\?\?\s*null/);
  assert.match(block, /internetReachable:\s*parsed\.data\.internetReachable\s*\?\?\s*null/);
});

// ── MS-25: traffic readiness unknown does not falsely become ready ──────────

test('MS-25: traffic readiness stays "unknown" until internetReachable === true', () => {
  // Source-level: the admin servers endpoint computes label as
  //   internetReachable === true ? 'ready'
  //     : internetReachable === false ? 'failed'
  //     : 'unknown'
  const block = appSource.slice(
    appSource.indexOf('const trafficReadiness ='),
    appSource.indexOf('const trafficReadiness =') + 700
  );
  assert.match(block, /internetReachable === true \? 'ready'/);
  assert.match(block, /internetReachable === false \? 'failed'/);
  assert.match(block, /:\s*'unknown'/);
  // And eligibility must NOT require traffic readiness (probe not deployed).
  const eligibleFn = multi.isNodeEligibleForCustomers.toString();
  assert.ok(!/traffic|egress|dns/i.test(eligibleFn), 'eligibility must not gate on traffic readiness');
});

// ── MS-26: customer auth has bounded recovery / no infinite loading state ───

test('MS-26: customerAuth has bounded timeout + recovery error state (no infinite loading)', () => {
  // 10_000 (numeric separator) or 10000 — both accepted.
  assert.match(customerAuthSource, /AUTH_VERIFY_TIMEOUT_MS\s*=\s*[\d_]+/);
  assert.match(customerAuthSource, /new AbortController\(\)/);
  assert.match(customerAuthSource, /setTimeout/);
  assert.match(customerAuthSource, /controller\.abort\(\)/);
  // On timeout/network failure: error state set, checking cleared, authenticated stays null.
  assert.match(customerAuthSource, /setError\('network'\)/);
  assert.match(customerAuthSource, /authenticated:\s*null/);
  // refetch exposed so recovery UI can retry.
  assert.match(customerAuthSource, /refetch/);
  // Recovery UI present in the shell.
  const shellSource = fs.readFileSync(
    path.join(ROOT, 'components/customer/CustomerPortalShell.tsx'),
    'utf8'
  );
  assert.match(shellSource, /error === 'network'/);
  assert.match(shellSource, /Try Again|tryAgain/i);
});

// ── Bonus: repositories expose listByDeviceId + findByDeviceAndNode ─────────

test('repositories: listByDeviceId and findByDeviceAndNode exist (multi-peer support)', () => {
  assert.match(reposSource, /listByDeviceId\s*\(/);
  assert.match(reposSource, /findByDeviceAndNode\s*\(/);
});


test('MS-DEVICE-CARDINALITY: devices.listByUser returns physical devices without peer-row multiplication', () => {
  const devicesStart = reposSource.indexOf('const devices = {');
  const devicesEnd = reposSource.indexOf('const provisioningJobs = {', devicesStart);

  assert.ok(devicesStart >= 0 && devicesEnd > devicesStart);

  const devicesSource = reposSource.slice(devicesStart, devicesEnd);
  const listStart = devicesSource.indexOf('async listByUser(userId)');
  const listEnd = devicesSource.indexOf('async rename(', listStart);

  assert.ok(listStart >= 0 && listEnd > listStart);

  const listSource = devicesSource.slice(listStart, listEnd);

  assert.match(listSource, /FROM vpn_devices[\s\S]*WHERE user_id = \?/);
  assert.doesNotMatch(
    listSource,
    /FROM vpn_devices d[\s\S]*LEFT JOIN vpn_wg_peers[\s\S]*p\.device_id\s*=\s*d\.id/
  );

  assert.match(listSource, /FROM vpn_wg_peers[\s\S]*GROUP BY device_id/);
  assert.match(listSource, /COUNT\(\*\) AS peerCount/);
  assert.match(listSource, /activePeerCount/);
  assert.match(listSource, /hasActivePeer/);
});

// ==========================================================================
// PHASE E — Recommendation hardening test matrix
// Covers 17 deterministic scenarios. All fixtures are fully in-memory with
// controlled timestamps so results are stable independent of wall clock.
// ==========================================================================

// Run Date.now() relative to the node's heartbeat so tests are deterministic.
// Helper: produce eligible fixtures with explicit, comparable parameters.
function freshTimestamp() {
  return new Date(Date.now() - 5_000).toISOString();
}

function staleDegradedTimestamp() {
  return new Date(Date.now() - 120_000).toISOString();
}

function staleOfflineTimestamp() {
  return new Date(Date.now() - 600_000).toISOString();
}

// Produce an evaluated node for ranking scenarios.
function rankable({
  id, code, country, city,
  peerCapacity = 200,
  peerCapacityAdmin = 200,
  peerCountCurrent = 20,
  wireguardHealthy = true,
  executionMode = 'live',
  status = 'active',
  provisioningEnabled = true,
  maintenance = false,
  lastHeartbeatAt = freshTimestamp(),
  runtimeOverrides = {},
  nodeOverrides = {},
}) {
  const node = makeNode({
    id,
    code,
    country,
    city,
    peer_capacity: peerCapacity,
    peer_capacity_admin: peerCapacityAdmin,
    status: maintenance ? 'maintenance' : status,
    provisioning_enabled: provisioningEnabled ? 1 : 0,
    last_heartbeat_at: lastHeartbeatAt,
    ...nodeOverrides,
  });
  const runtime = makeHealthyRuntime({
    wireguardHealthy,
    executionMode: executionMode === 'safe' ? 'safe' : 'live',
    peerCountCurrent,
    dryRun: executionMode === 'safe',
    ...runtimeOverrides,
  });
  return evaluate(node, runtime, BASE_SETTINGS);
}

// 1. offline node never recommended
test('R-01: offline node is never recommended', () => {
  const offline = rankable({ id: 1, code: 'SG-01', lastHeartbeatAt: staleOfflineTimestamp() });
  const healthy = rankable({ id: 2, code: 'ZA-01' });
  const pick = multi.recommendNode([offline, healthy]);
  assert.equal(pick.node.id, 2);
});

// 2. degraded heartbeat node never recommended
test('R-02: degraded heartbeat node is never recommended', () => {
  const degraded = rankable({ id: 1, code: 'SG-01', lastHeartbeatAt: staleDegradedTimestamp() });
  const healthy = rankable({ id: 2, code: 'ZA-01' });
  const pick = multi.recommendNode([degraded, healthy]);
  assert.equal(pick.node.id, 2);
  assert.equal(degraded.eligible, false);
  assert.ok(degraded.reasons.includes('heartbeat_degraded'));
});

// 3. WireGuard unhealthy node never recommended
test('R-03: WireGuard-unhealthy node is never recommended', () => {
  const wgBad = rankable({ id: 1, code: 'SG-01', wireguardHealthy: false });
  const healthy = rankable({ id: 2, code: 'ZA-01' });
  const pick = multi.recommendNode([wgBad, healthy]);
  assert.equal(pick.node.id, 2);
  assert.equal(wgBad.eligible, false);
  assert.ok(wgBad.reasons.includes('wireguard_unhealthy'));
});

// 4. SAFE execution node never recommended
test('R-04: SAFE execution node is never recommended', () => {
  const safe = rankable({ id: 1, code: 'SG-01', executionMode: 'safe' });
  const healthy = rankable({ id: 2, code: 'ZA-01' });
  const pick = multi.recommendNode([safe, healthy]);
  assert.equal(pick.node.id, 2);
  assert.equal(safe.eligible, false);
  assert.ok(safe.reasons.includes('execution_safe'));
});

// 5. provisioning-disabled node never recommended
test('R-05: provisioning-disabled node is never recommended', () => {
  const disabled = rankable({ id: 1, code: 'SG-01', provisioningEnabled: false });
  const healthy = rankable({ id: 2, code: 'ZA-01' });
  const pick = multi.recommendNode([disabled, healthy]);
  assert.equal(pick.node.id, 2);
  assert.equal(disabled.eligible, false);
  assert.ok(disabled.reasons.includes('provisioning_disabled'));
});

// 6. maintenance node never recommended
test('R-06: maintenance node is never recommended', () => {
  const maint = rankable({ id: 1, code: 'SG-01', maintenance: true });
  const healthy = rankable({ id: 2, code: 'ZA-01' });
  const pick = multi.recommendNode([maint, healthy]);
  assert.equal(pick.node.id, 2);
  assert.equal(maint.eligible, false);
  assert.ok(maint.reasons.includes('maintenance'));
});

// 7. capacity-full node never recommended
test('R-07: capacity-full node is never recommended', () => {
  const full = rankable({ id: 1, code: 'SG-01', peerCapacity: 200, peerCapacityAdmin: 200, peerCountCurrent: 200 });
  const healthy = rankable({ id: 2, code: 'ZA-01' });
  const pick = multi.recommendNode([full, healthy]);
  assert.equal(pick.node.id, 2);
  assert.equal(full.eligible, false);
  assert.ok(full.reasons.includes('capacity_full'));
  assert.equal(full.health.capacityAvailable, false);
});

// 8. healthy node beats ineligible node regardless of score
test('R-08: healthy eligible node always beats ineligible node (score -Infinity)', () => {
  // Healthy but low-capacity/utilization ranking (low score among healthy)
  const healthy = rankable({ id: 2, code: 'ZA-01', peerCountCurrent: 180, peerCapacity: 200, peerCapacityAdmin: 200 });
  // Ineligible regardless of how much fake signal it might have
  const offline = rankable({ id: 1, code: 'SG-01', peerCountCurrent: 10, peerCapacity: 200, peerCapacityAdmin: 200, lastHeartbeatAt: staleOfflineTimestamp() });
  assert.equal(multi.recommendationScore(offline), -Infinity);
  const pick = multi.recommendNode([offline, healthy]);
  assert.equal(pick.node.id, 2);
  assert.equal(pick.evaluated.eligible, true);
});

// 9. lower-utilization healthy node beats heavily-utilized healthy node
test('R-09: lower-utilization healthy node outranks heavily-utilized healthy node', () => {
  const low = rankable({ id: 1, code: 'ZA-01', peerCountCurrent: 20, peerCapacity: 200, peerCapacityAdmin: 200 });
  const high = rankable({ id: 2, code: 'SG-01', peerCountCurrent: 180, peerCapacity: 200, peerCapacityAdmin: 200 });
  const lowScore = multi.recommendationScore(low);
  const highScore = multi.recommendationScore(high);
  assert.ok(lowScore > highScore, `${lowScore} must beat ${highScore}`);
  const pick = multi.recommendNode([high, low]);
  assert.equal(pick.node.id, 1);
});

// 10. greater available headroom improves recommendation when otherwise comparable
test('R-10: greater headroom improves recommendation with equal utilization', () => {
  // Both at 10% utilization → utilization contribution identical. Large headroom diff.
  const big = rankable({ id: 1, code: 'ZA-01', peerCountCurrent: 20, peerCapacity: 500, peerCapacityAdmin: 500 });
  const small = rankable({ id: 2, code: 'SG-01', peerCountCurrent: 10, peerCapacity: 100, peerCapacityAdmin: 100 });
  // big.utilizationPct = 4, small.utilizationPct = 10 — both low but big has huge headroom
  const bigScore = multi.recommendationScore(big);
  const smallScore = multi.recommendationScore(small);
  // headroom(480 → 100 capped) + (96/2=48) = 148 > headroom(90) + (90/2=45) = 135
  assert.ok(bigScore > smallScore, `big(${bigScore}) > small(${smallScore}) due to headroom`);
  const pick = multi.recommendNode([small, big]);
  assert.equal(pick.node.id, 1);
});

// 11. fresher heartbeat improves recommendation when capacity/utilization are equal
test('R-11: fresher heartbeat improves recommendation when capacity/utilization are equal', () => {
  const fresh = rankable({ id: 1, code: 'ZA-01', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200, lastHeartbeatAt: freshTimestamp() });
  // 55 seconds old → freshness = 5 / 6 ≈ 0.83
  const older = rankable({ id: 2, code: 'SG-01', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200, lastHeartbeatAt: new Date(Date.now() - 55_000).toISOString() });
  const freshScore = multi.recommendationScore(fresh);
  const olderScore = multi.recommendationScore(older);
  assert.ok(freshScore > olderScore, `fresh(${freshScore}) > older(${olderScore})`);
  const pick = multi.recommendNode([older, fresh]);
  assert.equal(pick.node.id, 1);
});

// 12. no regional bias occurs when regionPreference is omitted
test('R-12: no regional preference bias when options.regionPreference is omitted or empty', () => {
  // With identical signals across SG-01 (previously default-favored) and ZA-01,
  // the ranking must be deterministic by code order. No geographic +5 should
  // apply when callers pass {} or omit regionPreference.
  const sg = rankable({ id: 2, code: 'SG-01', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200 });
  const za = rankable({ id: 1, code: 'ZA-01', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200 });
  // Default call: no options. Explicit empty options object.
  const scoreSG = multi.recommendationScore(sg);
  const scoreZA = multi.recommendationScore(za);
  assert.equal(scoreSG, scoreZA, 'scores must match without explicit preference');
  const pick = multi.recommendNode([sg, za]);
  // Tie-break rule: code then id. ZA-01 vs SG-01 → code order "SG-01" vs "ZA-01"? SG < ZA?
  // Actually let's compare lexicographically: S < Z so SG-01 wins the tie by code.
  // Use codes with defined order. Instead of relying on hard expectation, test determinism.
  const pick2 = multi.recommendNode([za, sg]);
  assert.equal(pick.node.id, pick2.node.id, 'deterministic regardless of input order');
});

// 13. explicit regionPreference gives only a small soft bump (+5)
test('R-13: explicit regionPreference gives a small soft bump (+5) only', () => {
  // Equal base signals. SG in preference list.
  const sg = rankable({ id: 1, code: 'SG-01', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200 });
  const za = rankable({ id: 2, code: 'ZA-01', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200 });
  const opts = { regionPreference: ['SG', 'SG-01'] };
  const scoreSG = multi.recommendationScore(sg, opts);
  const scoreZA = multi.recommendationScore(za, opts);
  // SG gets a +5 soft bump. Node evaluations are created a fraction of a
  // millisecond apart, so heartbeat freshness can introduce a tiny floating
  // point delta in their otherwise-equal base scores.
  const regionBump = scoreSG - scoreZA;
  assert.ok(
    Math.abs(regionBump - 5) < 0.001,
    `explicit region preference bumps approximately +5 among equal nodes (actual: ${regionBump})`
  );
});

// 14. region preference can never make an ineligible node win
test('R-14: region preference bump cannot make ineligible node win over eligible', () => {
  // SG-01 is OFFLINE and in CHINA_REGION_PREFERENCE. ZA-01 is healthy.
  const offlineSG = rankable({ id: 1, code: 'SG-01', lastHeartbeatAt: staleOfflineTimestamp() });
  const healthyZA = rankable({ id: 2, code: 'ZA-01' });
  const opts = { regionPreference: multi.CHINA_REGION_PREFERENCE.slice() };
  assert.equal(multi.recommendationScore(offlineSG, opts), -Infinity, 'ineligibles stay -Infinity regardless of region preference');
  const pick = multi.recommendNode([offlineSG, healthyZA], opts);
  assert.equal(pick.node.id, 2, 'region preference never lifts ineligible nodes');
});

// 15. exact score ties resolve deterministically by node code then ID
test('R-15: exact score ties resolve deterministically by node code then id', () => {
  // Two nodes with identical inputs and fixed timestamp.
  const fixedTs = freshTimestamp();
  const a = rankable({ id: 5, code: 'A-SRV', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200, lastHeartbeatAt: fixedTs });
  const b = rankable({ id: 3, code: 'B-SRV', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200, lastHeartbeatAt: fixedTs });
  assert.equal(multi.recommendationScore(a), multi.recommendationScore(b), 'scores tie');
  // Different input orders → same pick.
  const pick1 = multi.recommendNode([a, b]);
  const pick2 = multi.recommendNode([b, a]);
  assert.equal(pick1.node.id, pick2.node.id, 'deterministic');
  assert.equal(pick1.node.code, 'A-SRV', 'ties broken by code ascending first');

  // Now same code, different ids → id tiebreak.
  const x1 = rankable({ id: 1, code: 'SAME', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200 });
  const x2 = rankable({ id: 2, code: 'SAME', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200 });
  assert.equal(multi.recommendationScore(x1), multi.recommendationScore(x2), 'scores tie (same code)');
  const pickX = multi.recommendNode([x2, x1]);
  assert.equal(pickX.node.id, 1, 'same code → id ascending tiebreak');
});

// 16. unknown/unconfigured capacity does not produce fake utilization
test('R-16: unknown/unconfigured capacity does not produce fake utilizationPct', () => {
  // peer_capacity = 0, admin = 0 → capacity unknown.
  const unconfig = rankable({ id: 1, code: 'NEW-01', peerCapacity: 0, peerCapacityAdmin: 0, peerCountCurrent: 5 });
  assert.equal(unconfig.health.capacityConfigured, false, 'capacityConfigured must be false');
  assert.equal(unconfig.health.utilizationPct, null, 'utilizationPct must be null when capacity unknown');
  // Permissive: capacityAvailable is true (matches production permissive behavior).
  assert.equal(unconfig.health.capacityAvailable, true, 'capacityAvailable true (permissive) when unconfigured');
  // Effective capacity is 0 (not a fake measurement).
  assert.equal(unconfig.health.effectiveCapacity, 0, 'effectiveCapacity is 0 (unknown) not a made-up number');

  // A correctly-configured node still yields real percentages.
  const configured = rankable({ id: 2, code: 'SG-01', peerCapacity: 200, peerCapacityAdmin: 200, peerCountCurrent: 100 });
  assert.equal(configured.health.capacityConfigured, true);
  assert.equal(configured.health.utilizationPct, 50);
  assert.equal(configured.health.capacityAvailable, true);
});

// 17. recommendation returns null when no node is eligible
test('R-17: recommendNode returns null when every node is ineligible', () => {
  const a = rankable({ id: 1, code: 'SG-01', lastHeartbeatAt: staleOfflineTimestamp() });
  const b = rankable({ id: 2, code: 'JP-01', wireguardHealthy: false });
  const c = rankable({ id: 3, code: 'US-01', maintenance: true });
  assert.equal(a.eligible, false);
  assert.equal(b.eligible, false);
  assert.equal(c.eligible, false);
  const pick = multi.recommendNode([a, b, c]);
  assert.equal(pick, null, 'no eligible → must return null');
});

// --- Extra Phase C/D regressions --------------------------------------------

test('R-18: DEFAULT_REGION_PREFERENCE is empty (no global China/SG/KR/JP/US bias)', () => {
  assert.ok(Array.isArray(multi.DEFAULT_REGION_PREFERENCE));
  assert.equal(multi.DEFAULT_REGION_PREFERENCE.length, 0, 'default region preference must be empty');
});

test('R-19: CHINA_REGION_PREFERENCE exists as an exported optional constant (not applied automatically)', () => {
  const pref = multi.CHINA_REGION_PREFERENCE;
  assert.ok(Array.isArray(pref));
  assert.ok(pref.length > 0, 'optional China-oriented preference has entries');
  // Confirm none of them leak into the default by identity.
  assert.notEqual(pref.length, multi.DEFAULT_REGION_PREFERENCE.length);
  // Confirm score without explicit preference gives same ranking for two
  // identical nodes regardless of whether a node.code happens to match the
  // optional China-preference string list (no implicit influence).
  const sg = rankable({ id: 1, code: 'SG-01', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200 });
  const za = rankable({ id: 2, code: 'ZA-01', peerCountCurrent: 50, peerCapacity: 200, peerCapacityAdmin: 200 });
  assert.equal(multi.recommendationScore(sg), multi.recommendationScore(za));
});

test('R-20: safeNodeFields preserves current frontend contract (all 12 server.* fields present + types)', () => {
  const node = makeNode({
    id: 17, code: 'SG-01', country: 'SG', city: 'Singapore', region: 'asia',
    peer_capacity: 200, peer_capacity_admin: 200, status: 'active',
  });
  const health = multi.computeNodeHealthState(node, makeHealthyRuntime({ peerCountCurrent: 50, wireguardHealthy: true, executionMode: 'live' }), BASE_SETTINGS);
  const safe = multi.safeNodeFields(node, health);
  assert.equal(safe.id, 17);
  assert.equal(safe.code, 'SG-01');
  assert.equal(safe.name, 'Singapore 01');
  assert.equal(safe.country, 'SG');
  assert.equal(safe.city, 'Singapore');
  assert.equal(safe.region, 'asia');
  assert.equal(typeof safe.onlineState, 'string');
  assert.equal(safe.wireguardHealthy, true);
  assert.equal(safe.provisioningEnabled, true);
  assert.equal(safe.executionMode, 'live');
  assert.equal(safe.maintenance, false);
  assert.equal(safe.utilizationPct, 25);
  assert.equal(safe.capacityAvailable, true);
});

// ==========================================================================
// PHASE 2.2 — Stale subscription rebind + profile safety (prod 403 fix)
// Covers the 6 required scenarios plus repository defense-in-depth regressions.
// ==========================================================================

const REPOS_SOURCE = fs.readFileSync(
  path.join(ROOT, 'services/master-api/repositories.js'),
  'utf8'
);

// 1. stale same-user subscription -> allowed after reconcile (old 403 removed)
test('SUB-01: stale same-user device.subscription_id is reconciled instead of 403', () => {
  // Route must still lookup subscription then reconcile — NOT return 403
  // with "Device does not belong to active subscription" when device.owner
  // == authenticated user.
  const routeBlock = appSource.slice(
    appSource.indexOf('async function switchDeviceServer'),
    appSource.indexOf('async function switchDeviceServer') + 5000
  );
  // The blocking 403 pattern (dev.subscription_id !== sub.id 403) must
  // be GONE from this route.
  const legacyBlockPattern = /dev\.subscription_id[\s\S]{0,60}Device does not belong to active subscription\./;
  assert.doesNotMatch(
    routeBlock,
    legacyBlockPattern,
    'the stale-subscription 403 gate must be removed from customer ensure profile route'
  );
  // Reconcile helper must exist and be invoked by the route.
  assert.match(routeBlock, /reconcileDeviceSubscription/);
});

// 2. current subscription -> allowed (regression: current binding flows through)
test('SUB-02: device on current active subscription is a no-op reconcile and flows to ensureServerProfile', () => {
  const reconcileFn = appSource.slice(
    appSource.indexOf('async function reconcileDeviceSubscription'),
    appSource.indexOf('async function reconcileDeviceSubscription') + 1500
  );
  // beforeSubId === afterSubId returns immediately without DB writes.
  assert.match(reconcileFn, /beforeSubId === afterSubId/);
  assert.match(reconcileFn, /rebound:\s*false/);
  // Route then calls ensureServerProfile with subscription=sub and device=boundDevice.
  const routeBlock = appSource.slice(
    appSource.indexOf("app.post('/api/customer/vpn/profiles'"),
    appSource.indexOf("app.post('/api/customer/vpn/profiles'") + 6000
  );
  assert.match(routeBlock, /switchDeviceServer/);
});

// 3. another user's device -> rejected (ownership never weakened)
test('SUB-03: another users device is rejected (ownership never bypassed; route + reconcile depth layers)', () => {
  const routeBlock = appSource.slice(
    appSource.indexOf('async function switchDeviceServer'),
    appSource.indexOf('async function switchDeviceServer') + 2500
  );
  // Route layer: findById + user_id string compare -> Device not found
  assert.match(routeBlock, /String\(dev\.user_id\)\s*!==\s*String\(userId\)/);
  assert.match(routeBlock, /Device not found\./);
  // Reconcile defense in depth: device.user_id !== userId throws DEVICE_IDOR / 404 path.
  const reconcileFn = appSource.slice(
    appSource.indexOf('async function reconcileDeviceSubscription'),
    appSource.indexOf('async function reconcileDeviceSubscription') + 2200
  );
  assert.match(reconcileFn, /String\(device\.user_id\)\s*!==\s*String\(userId\)/);
  assert.match(reconcileFn, /DEVICE_IDOR/);
  // And the helper also validates subscription.user_id === userId (never cross-user subs).
  assert.match(reconcileFn, /String\(activeSubscription\.user_id\)\s*!==\s*String\(userId\)/);
  assert.match(reconcileFn, /SUB_IDOR/);
  // If old binding points to subscription owned by someone else: CROSS_USER_DEVICE_BIND 403.
  assert.match(reconcileFn, /CROSS_USER_DEVICE_BIND/);
});

// 4. no active subscription -> rejected
test('SUB-04: no active subscription is rejected before reconcile / profile creation', () => {
  const routeBlock = appSource.slice(
    appSource.indexOf('async function switchDeviceServer'),
    appSource.indexOf('async function switchDeviceServer') + 2000
  );
  // findActiveByUserId then 403 if missing.
  assert.match(routeBlock, /Active subscription required\./);
  // And the reconcile helper ALSO rejects if called without activeSubscription.
  const reconcileFn = appSource.slice(
    appSource.indexOf('async function reconcileDeviceSubscription'),
    appSource.indexOf('async function reconcileDeviceSubscription') + 700
  );
  assert.match(reconcileFn, /if \(!activeSubscription\)/);
  assert.match(reconcileFn, /NO_ACTIVE_SUB/);
});

// 5. provisioning job uses current active subscription.id (never stale device.subscription_id)
test('SUB-05: new provisioning job + peer creation uses the current active subscription.id, not a stale device binding', () => {
  const routeBlock = appSource.slice(
    appSource.indexOf("app.post('/api/customer/vpn/profiles'"),
    appSource.indexOf("app.post('/api/customer/vpn/profiles'") + 6500
  );
  // After reconcile, boundDevice is passed, but subscription is still `sub`
  // (freshly resolved active subscription) so ensureServerProfile uses it.
  assert.match(routeBlock, /switchDeviceServer/);

  // And ensureServerProfile inserts provisioning_jobs using subscription.id
  // (2nd positional bind parameter).
  const ensureFn = appSource.slice(
    appSource.indexOf('async function ensureServerProfile'),
    appSource.indexOf('async function ensureServerProfile') + 2200
  );
  assert.match(
    ensureFn,
    /INSERT INTO provisioning_jobs[\s\S]*VALUES[\s\S]*device\.user_id,\s*subscription\.id,\s*device\.id,\s*node\.id/,
    'ensureServerProfile must insert provisioning_jobs.subscription_id from the subscription arg (the active subscription)'
  );
});

// 6. same device+node remains idempotent (no duplicate peers / jobs after stale sub rebind)
test('SUB-06: same installation+node stays idempotent across subscription rebinds', () => {
  const start = appSource.indexOf('async function ensureServerProfile');
  const ensureFn = appSource.slice(start, start + 4200);

  assert.match(
    ensureFn,
    /findByDeviceAndNode\(device\.id,\s*node\.id\)/
  );

  // Existing active/pending peer is reused.
  assert.match(
    ensureFn,
    /\['active',\s*'pending'\]\.includes\(String\(existing\.status\)\)/
  );
  assert.match(ensureFn, /created:\s*false/);

  // Disabled peer is restored through an idempotent enable_peer job.
  assert.match(
    ensureFn,
    /String\(existing\.status\)\s*===\s*'disabled'/
  );
  assert.match(
    ensureFn,
    /WHERE\s+device_id\s*=\s*\?\s+AND\s+node_id\s*=\s*\?/
  );
  assert.match(ensureFn, /job_type\s*=\s*'enable_peer'/);
  assert.match(ensureFn, /status IN \('pending','processing'\)/);
});

// --- Repository safety regressions ------------------------------------------------

test('SUB-07: repositories.devices.rebindSubscription updates only rows where user_id matches (IDOR-safe)', () => {
  // Only writes WHERE id=? AND user_id=? (never a blind UPDATE by id alone).
  assert.match(
    REPOS_SOURCE,
    /async rebindSubscription\(id,\s*userId,\s*nextSubscriptionId\)\s*\{[\s\S]*?WHERE id = \? AND user_id = \?/
  );
});

test('SUB-08: peer rebind helper preserves latest_rx_bytes / latest_tx_bytes (no byte-baseline reset)', () => {
  const rebindBlock = REPOS_SOURCE.slice(
    REPOS_SOURCE.indexOf('async rebindPeersByDevice'),
    REPOS_SOURCE.indexOf('async rebindPeersByDevice') + 400
  );
  assert.match(rebindBlock, /SET subscription_id = \?/);
  assert.match(rebindBlock, /WHERE device_id = \? AND user_id = \?/);
  // Must NOT touch latest_rx_bytes / latest_tx_bytes.
  assert.ok(!/latest_rx_bytes\s*=/.test(rebindBlock), 'rebindPeersByDevice must not write to latest_rx_bytes');
  assert.ok(!/latest_tx_bytes\s*=/.test(rebindBlock), 'rebindPeersByDevice must not write to latest_tx_bytes');
});

test('SUB-09: reconcileDeviceSubscription preserves ownership-safe transactional rebind without device-limit rejection', () => {
  const start = appSource.indexOf('async function reconcileDeviceSubscription');
  const end = appSource.indexOf('async function ensureServerProfile', start);
  const reconcileFn = appSource.slice(start, end);

  assert.match(reconcileFn, /beginTransaction\(\)/);

  // Device and peer rows remain scoped to authenticated ownership.
  assert.match(
    reconcileFn,
    /WHERE id = \? AND user_id = \?/
  );
  assert.match(
    reconcileFn,
    /WHERE device_id = \? AND user_id = \?/
  );

  // Failure still rolls back the transaction.
  assert.match(reconcileFn, /await conn\.rollback\(\)/);

  // Unlimited installations: no plan cardinality rejection remains here.
  assert.ok(!/DEVICE_LIMIT_EXCEEDED/.test(reconcileFn));
  assert.ok(!/max_devices/.test(reconcileFn));
  assert.ok(!/FOR UPDATE/.test(reconcileFn));
});


// ── Installation-scoped subscription security ──────────────────────────────

test('INST-01: migration 0024 binds subscription access tokens to a hidden installation', () => {
  assert.match(
    installationMigrationSource,
    /ADD COLUMN device_id BIGINT UNSIGNED NULL/
  );
  assert.match(
    installationMigrationSource,
    /FOREIGN KEY \(device_id\)[\s\S]*REFERENCES vpn_devices\(id\)/
  );
  assert.match(
    installationMigrationSource,
    /ON DELETE SET NULL/
  );
});

test('INST-02: token repository persists and resolves device_id', () => {
  const start = reposSource.indexOf('const subscriptionAccessTokens =');
  const block = reposSource.slice(start, start + 5200);

  assert.match(
    block,
    /async create\(\{\s*userId,\s*subscriptionId,\s*deviceId\s*=\s*null/
  );
  assert.match(
    block,
    /\(user_id,\s*subscription_id,\s*device_id,\s*token_hash/
  );
  assert.match(
    block,
    /SELECT id,\s*user_id,\s*subscription_id,\s*device_id,\s*token_hash/
  );
});

test('INST-03: creating a customer install link creates a new hidden installation without revoking existing links', () => {
  const start = appSource.indexOf(
    "app.post('/api/customer/subscription-link'"
  );
  const end = appSource.indexOf(
    "app.delete('/api/customer/subscription-link'",
    start
  );
  const block = appSource.slice(start, end);

  assert.match(block, /repos\.devices\.create/);
  assert.match(block, /deviceName:\s*'STEA Installation'/);
  assert.match(block, /deviceId:\s*installation\.id/);
  assert.match(block, /ensureInstallationServerProfiles/);

  assert.ok(
    !/revokeAllForSubscription/.test(block),
    'creating installation B must not revoke installation A'
  );
});

test('INST-04: subscription resolver rejects legacy tokens without installation identity', () => {
  const start = appSource.indexOf('async function resolveSubscriptionAccess');
  const end = appSource.indexOf('async function resolvePrimaryPeer', start);
  const block = appSource.slice(start, end);

  assert.match(block, /Number\(access\.device_id \|\| 0\)/);
  assert.match(block, /VPN installation link must be regenerated/);
  assert.match(block, /repos\.devices\.findById\(installationId\)/);
  assert.match(
    block,
    /String\(installation\.subscription_id\)\s*!==\s*String\(access\.subscription_id\)/
  );
});

test('INST-05: default token profile resolves peers only from access.device_id', () => {
  const start = appSource.indexOf('async function resolvePrimaryPeer');
  const end = appSource.indexOf('async function deliverSubscriptionProfile', start);
  const block = appSource.slice(start, end);

  assert.match(
    block,
    /listByDeviceId\(access\.device_id\)/
  );
  assert.match(
    block,
    /String\(peer\.subscription_id\)\s*===\s*String\(access\.subscription_id\)/
  );
  assert.match(
    block,
    /String\(peer\.user_id\)\s*===\s*String\(access\.user_id\)/
  );
});

test('INST-06: explicit peer URL cannot cross installation boundary inside the same subscription', () => {
  const start = appSource.indexOf('async function deliverSubscriptionProfile');
  const end = appSource.indexOf("// WireGuard .conf via secure token", start);
  const block = appSource.slice(start, end);

  // Subscription ownership alone is insufficient.
  assert.match(block, /peerBelongsToSubscription\(peer,\s*access\)/);

  // The peer must ALSO belong to the token installation.
  assert.match(
    block,
    /String\(peer\.device_id\)\s*!==\s*String\(access\.device_id\)/
  );

  // And still belong to the token user.
  assert.match(
    block,
    /String\(peer\.user_id\)\s*!==\s*String\(access\.user_id\)/
  );

  assert.match(block, /forceLive:\s*true/);
});

test('INST-07: public token metadata exposes only peers from its hidden installation', () => {
  const start = appSource.indexOf("app.get('/api/subscription/:token'");
  const end = appSource.indexOf('// WIREGUARD PROFILE FORMAT HELPERS', start);
  const block = appSource.slice(start, end);

  assert.match(block, /listByDeviceId\(installationId\)/);
  assert.match(
    block,
    /String\(peer\.subscription_id\)\s*===\s*String\(access\.subscription_id\)/
  );
  assert.match(
    block,
    /String\(peer\.user_id\)\s*===\s*String\(access\.user_id\)/
  );
});

test('INST-08: Mihomo subscription provisions and lists servers only for the token installation', () => {
  const start = appSource.indexOf(
    "app.get('/api/subscription/:token/mihomo'"
  );
  const end = appSource.indexOf(
    '// --- Customer: device rename',
    start
  );
  const block = appSource.slice(start, end);
  const collectorStart = appSource.indexOf('async function collectInstallationSubscriptionEntries');
  const collectorEnd = appSource.indexOf(
    "app.get('/api/subscription/:token/singbox'",
    collectorStart
  );
  const collector = appSource.slice(collectorStart, collectorEnd);
  const resolverStart = appSource.indexOf('async function resolveSubscriptionAccess');
  const resolverEnd = appSource.indexOf('async function resolvePrimaryPeer', resolverStart);
  const resolver = appSource.slice(resolverStart, resolverEnd);

  assert.match(block, /collectInstallationSubscriptionEntries/);
  assert.match(resolver, /repos\.devices\.findById\(installationId\)/);
  assert.match(collector, /ensureInstallationServerProfiles/);
  assert.match(collector, /installationId:\s*installation\.id/);
  assert.match(collector, /waitForInstallationActivePeers/);

  assert.ok(
    !/listByStatusesAndSubscription/.test(block + collector + resolver),
    'Mihomo must not sweep all peer credentials in the account subscription'
  );
});

test('INST-09: one installation may keep profiles on multiple eligible nodes simultaneously', () => {
  const start = appSource.indexOf('async function ensureInstallationServerProfiles');
  const end = appSource.indexOf('async function switchDeviceServer', start);
  const block = appSource.slice(start, end);

  assert.match(block, /for \(const entry of eligible\)/);
  assert.match(block, /ensureServerProfile/);

  assert.ok(
    !/disable_peer/.test(block),
    'ensuring server set must never disable another server profile'
  );
  assert.ok(
    !/active_node_id/.test(block),
    'hidden installation provisioning must not restore single-active-node semantics'
  );
});

test('INST-10: customer cannot create a new installation link for exhausted subscription', () => {
  const start = appSource.indexOf(
    "app.post('/api/customer/subscription-link'"
  );
  const end = appSource.indexOf(
    "app.delete('/api/customer/subscription-link'",
    start
  );
  const block = appSource.slice(start, end);

  assert.match(
    block,
    /String\(activeSub\.status \|\| ''\)\.toLowerCase\(\)\s*!==\s*'active'/
  );

  assert.ok(
    !/\['active',\s*'exhausted'\]/.test(block)
  );
});


test('INST-11: admin-created subscription link creates an installation and never revokes existing links', () => {
  const start = appSource.indexOf(
    "app.post('/api/admin/users/:id/subscription-link'"
  );
  const end = appSource.indexOf(
    '// ==========================================================\n  // CUSTOMER SUBSCRIPTION / PROFILE ACCESS URL',
    start
  );
  const block = appSource.slice(start, end);

  assert.match(block, /repos\.devices\.create/);
  assert.match(block, /deviceName:\s*'STEA Installation'/);
  assert.match(block, /deviceId:\s*installation\.id/);
  assert.match(block, /ensureInstallationServerProfiles/);
  assert.match(block, /actor:\s*req\.adminUser\.id/);

  assert.ok(
    !/revokeAllForSubscription/.test(block),
    'admin installation B must not revoke installation A'
  );
});

test('INST-12: admin cannot create credentials for exhausted subscription', () => {
  const start = appSource.indexOf(
    "app.post('/api/admin/users/:id/subscription-link'"
  );
  const end = appSource.indexOf(
    '// ==========================================================\n  // CUSTOMER SUBSCRIPTION / PROFILE ACCESS URL',
    start
  );
  const block = appSource.slice(start, end);

  assert.match(
    block,
    /String\(activeSub\.status \|\| ''\)\.toLowerCase\(\)\s*!==\s*'active'/
  );

  assert.ok(
    !/\['active',\s*'exhausted'\]/.test(block)
  );
});

test('INST-13: Mihomo WireGuard config retrieval always uses fresh live node material', () => {
  const start = appSource.indexOf(
    'async function fetchSubscriptionWireGuardConfig'
  );
  const end = appSource.indexOf(
    'async function waitForInstallationActivePeers',
    start
  );
  const block = appSource.slice(start, end);

  assert.match(block, /jobType:\s*'fetch_config'/);
  assert.match(block, /forceLive:\s*true/);
});

test('INST-14: installation profile provisioning preserves multi-server semantics', () => {
  const start = appSource.indexOf(
    'async function ensureInstallationServerProfiles'
  );
  const end = appSource.indexOf(
    'async function switchDeviceServer',
    start
  );
  const block = appSource.slice(start, end);

  assert.match(block, /actor:\s*actor \|\| userId/);
  assert.ok(!/disable_peer/.test(block));
  assert.ok(!/active_node_id/.test(block));
});
