'use strict';
/**
 * Phase 2B gap-code tests (Milestone 19 extended suite).
 * Reuses the proven createMockPool exported by phase2a.test.js.
 *
 * Coverage:
 *   [usage delta]       recordMetricsWithDelta forward aggregation + subscription GB accumulation
 *   [counter reset]     usage goes backwards → reset path treats new value as delta (no negatives)
 *   [bandwidth sweep]   listExhaustedCandidates finds over-limit active subs; sweep queues disables
 *   [expiry sweep]      listExpiredCandidates finds past-due; sweep marks expired + disable jobs
 *   [device rename]     owner-only rename; wrong-user IDOR returns null
 *   [device revoke]     revoke status + enqueue revoke_peer job side effect
 *   [pubKey/node match] findByPublicKeyAndNode + findByIdWithOwner for IDOR checks
 *   [transient jobs]    enqueueTransientPeerJob (fetch_config/qrcode only) + waitForJobResult
 *   [renewal]           status→active, extendExpiry, resetBandwidth, peers re-enabled, enable jobs
 *   [lease recovery]    expired stale lease → new node reclaims same job atomically
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRepositories } = require('../repositories');
const { createMockPool } = require('./phase2a.test.js');
const crypto = require('crypto');

// ---------------------------------------------------------------------------
// Seeds (idempotent with mock pool structures)
// ---------------------------------------------------------------------------
function seedPlans(pool) {
  if (pool._tables.plans && pool._tables.plans.length === 0) {
    pool._tables.plans.push(
      { id: 3, code: 'pro', name: 'Pro Monthly', bandwidth_limit_gb: 500, is_active: 1, sort_order: 1 },
    );
  }
}
function seedUser(pool, userId = 101, email = 'p2b-user-1@example.com') {
  pool._tables.users.push({ id: userId, email, password_hash: 'x', role: 'customer', status: 'active' });
  return userId;
}
function seedSub(pool, overrides = {}) {
  const id = pool._tables.subscriptions.length + 1;
  const row = {
    id,
    user_id: 101,
    plan_id: 3,
    order_id: id,
    status: 'active',
    bandwidth_limit_gb: 500,
    bandwidth_used_gb: 0,
    billing_period: 'monthly',
    starts_at: new Date(),
    expires_at: new Date(Date.now() + 30 * 86400000),
    activated_at: new Date(),
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
  pool._tables.subscriptions.push(row);
  return row;
}
function seedPeer(pool, overrides = {}) {
  const id = pool._tables.vpn_wg_peers.length + 1;
  const pk = overrides.wg_public_key || ('pk_' + crypto.randomBytes(6).toString('hex'));
  const row = {
    id,
    user_id: 101,
    subscription_id: 1,
    device_id: 1,
    node_id: 1,
    wg_peer_id: overrides.wg_peer_id || ('wg_' + id),
    wg_public_key: pk,
    address_assigned: '10.0.0.' + (id + 10),
    status: 'active',
    latest_rx_bytes: 0,
    latest_tx_bytes: 0,
    latest_metrics_at: null,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
  pool._tables.vpn_wg_peers.push(row);
  return row;
}

// ==========================================================================
// Test cases
// ==========================================================================

test('[usage delta] recordMetricsWithDelta aggregates rx+tx GB onto subscription', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1, bandwidth_used_gb: 0 });
  seedPeer(pool, { id: 1, subscription_id: 1, node_id: 1, wg_peer_id: 'wg_delta1' });
  const repos = createRepositories(pool);

  // 1.0 GB rx + 0.5 GB tx → total 1.5 GB
  const r1 = await repos.vpnWgPeers.recordMetricsWithDelta(1, 'wg_delta1', { rxBytes: 1_000_000_000, txBytes: 500_000_000 });
  assert.equal(r1.applied, true);
  assert.equal(r1.deltaRxBytes, 1_000_000_000);
  assert.equal(r1.deltaTxBytes, 500_000_000);
  const mid = Number(pool._tables.subscriptions.find(s => s.id === 1).bandwidth_used_gb);
  assert.ok(Math.abs(mid - 1.5) < 1e-6, 'expected +1.5GB, got ' + mid);

  // Incremental 1.2GB rx + 0.3GB tx → +1.5 → total 3.0
  const r2 = await repos.vpnWgPeers.recordMetricsWithDelta(1, 'wg_delta1', { rxBytes: 2_200_000_000, txBytes: 800_000_000 });
  assert.equal(r2.deltaRxBytes, 1_200_000_000);
  assert.equal(r2.deltaTxBytes, 300_000_000);
  const total = Number(pool._tables.subscriptions.find(s => s.id === 1).bandwidth_used_gb);
  assert.ok(Math.abs(total - 3.0) < 1e-6, 'expected 3GB, got ' + total);
});

test('[counter reset] new absolute counter < previous triggers reset path, no negative delta', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1, bandwidth_used_gb: 0 });
  seedPeer(pool, { id: 1, subscription_id: 1, node_id: 1, wg_peer_id: 'wg_rst1' });
  const repos = createRepositories(pool);

  // Step 1: 10GB forward already consumed
  await repos.vpnWgPeers.recordMetricsWithDelta(1, 'wg_rst1', { rxBytes: 10_000_000_000, txBytes: 0 });
  const mid = Number(pool._tables.subscriptions.find(s => s.id === 1).bandwidth_used_gb);
  assert.ok(mid > 9.99 && mid < 10.01, 'expected ~10GB after step 1, got ' + mid);

  // Step 2: counter RESET — node rebooted, reports 2GB absolute (less than 10GB)
  const res = await repos.vpnWgPeers.recordMetricsWithDelta(1, 'wg_rst1', { rxBytes: 2_000_000_000, txBytes: 0 });
  assert.equal(res.deltaRxBytes, 2_000_000_000); // reset path: value treated as delta
  const total = Number(pool._tables.subscriptions.find(s => s.id === 1).bandwidth_used_gb);
  // 10 (already) + 2 (reset value as delta) = 12 GB
  assert.ok(total > 11.99 && total < 12.01, 'expected ~12GB, got ' + total);
});

test('[bandwidth sweep] listExhaustedCandidates → status exhausted → disable jobs enqueued, peer remains active until node success', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1, status: 'active', bandwidth_limit_gb: 3, bandwidth_used_gb: 3.01 });
  seedSub(pool, { id: 2, status: 'active', bandwidth_limit_gb: 10, bandwidth_used_gb: 2 });
  seedPeer(pool, { id: 1, subscription_id: 1, node_id: 1, wg_peer_id: 'wg_e1', status: 'active' });
  seedPeer(pool, { id: 2, subscription_id: 1, node_id: 1, wg_peer_id: 'wg_e2', status: 'active' });
  const repos = createRepositories(pool);

  const cands = await repos.subscriptions.listExhaustedCandidates();
  assert.equal(cands.length, 1);
  assert.equal(cands[0].id, 1);

  for (const s of cands) {
    await repos.subscriptions.setStatus(s.id, 'exhausted');
    await repos.provisioningJobs.enqueueJobsForSubPeersByStatus({ subscriptionId: s.id, statuses: ['active'], jobType: 'disable_peer' });
  }
  assert.equal(pool._tables.subscriptions.find(s => s.id === 1).status, 'exhausted');
  const jobs = pool._tables.provisioning_jobs.filter(j => j.subscription_id === 1 && j.job_type === 'disable_peer');
  assert.equal(jobs.length, 2, 'expect disable_peer jobs for the 2 peers');
  assert.ok(jobs.every(j => j.status === 'pending'));
  const peers = pool._tables.vpn_wg_peers.filter(p => p.subscription_id === 1);
  assert.ok(peers.every(p => p.status === 'active'));
});

test('[expiry sweep] newly expired sub + active peer -> disable job created without pre-disable', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  const past = new Date(Date.now() - 10 * 60000);
  seedSub(pool, { id: 1, status: 'active',    expires_at: past });
  seedSub(pool, { id: 2, status: 'exhausted', expires_at: past });
  seedSub(pool, { id: 3, status: 'active',    expires_at: new Date(Date.now() + 86400000) });
  seedPeer(pool, { id: 1, subscription_id: 1, node_id: 1, wg_peer_id: 'wg_x1', status: 'active' });
  seedPeer(pool, { id: 2, subscription_id: 2, node_id: 1, wg_peer_id: 'wg_x2', status: 'active' });
  const repos = createRepositories(pool);

  const cands = await repos.subscriptions.listExpiredCandidates();
  assert.equal(cands.length, 2);

  let disableJobsCreated = 0;
  for (const s of cands) {
    await repos.subscriptions.setStatus(s.id, 'expired');
    const jobs = await repos.provisioningJobs.enqueueJobsForSubPeersByStatus({ subscriptionId: s.id, statuses: ['active'], jobType: 'disable_peer' });
    disableJobsCreated += jobs.length;
  }
  assert.equal(pool._tables.subscriptions.find(s => s.id === 1).status, 'expired');
  assert.equal(pool._tables.subscriptions.find(s => s.id === 2).status, 'expired');
  assert.equal(pool._tables.subscriptions.find(s => s.id === 3).status, 'active');
  assert.equal(disableJobsCreated, 2); // 1 per sub → peer per sub
  assert.equal(pool._tables.vpn_wg_peers.filter(p => p.status === 'active').length, 2);
});

test('[expiry reconciliation] already-expired sub + active peer -> reconciliation creates disable job', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1, status: 'expired', expires_at: new Date(Date.now() - 86400000) });
  seedPeer(pool, { id: 1, subscription_id: 1, node_id: 1, wg_peer_id: 'wg_reconcile_1', status: 'active' });
  const repos = createRepositories(pool);

  const result = await repos.subscriptions.sweepSubscriptionExpiry();
  assert.equal(result.subscriptionsExpired, 0);
  assert.equal(result.reconciliationDisableJobs, 1);
  assert.equal(pool._tables.vpn_wg_peers.find(p => p.id === 1).status, 'active');
  const jobs = pool._tables.provisioning_jobs.filter(j => j.job_type === 'disable_peer' && j.wg_peer_id_snapshot === 'wg_reconcile_1');
  assert.equal(jobs.length, 1);
});

test('[expiry reconciliation] two active peers for same sub/device on different nodes -> two jobs', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1, status: 'expired', expires_at: new Date(Date.now() - 86400000) });
  seedPeer(pool, { id: 1, subscription_id: 1, device_id: 7, node_id: 1, wg_peer_id: 'wg_node_a', status: 'active' });
  seedPeer(pool, { id: 2, subscription_id: 1, device_id: 7, node_id: 2, wg_peer_id: 'wg_node_b', status: 'active' });
  const repos = createRepositories(pool);

  const ids = await repos.provisioningJobs.enqueueExpiryDisableJobsForActiveExpiredPeers();
  assert.equal(ids.length, 2);
  assert.deepEqual(
    pool._tables.provisioning_jobs
      .filter(j => j.job_type === 'disable_peer')
      .map(j => j.wg_peer_id_snapshot)
      .sort(),
    ['wg_node_a', 'wg_node_b']
  );
});

test('[expiry idempotency] pending/processing disable job -> no duplicate', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1, status: 'expired' });
  const peer = seedPeer(pool, { id: 1, subscription_id: 1, node_id: 1, wg_peer_id: 'wg_idem_pending', status: 'active' });
  pool._tables.provisioning_jobs.push({
    id: 77, user_id: 101, subscription_id: 1, device_id: 1, node_id: 1,
    job_type: 'disable_peer', status: 'pending', attempt_count: 0, max_attempts: 3,
    idempotency_key: 'existing_pending', wg_peer_id_snapshot: peer.wg_peer_id,
  });
  const repos = createRepositories(pool);

  const id = await repos.provisioningJobs.enqueueJobForPeerIdempotent({ peer, jobType: 'disable_peer', reason: 'expiry' });
  assert.equal(id, null);
  assert.equal(pool._tables.provisioning_jobs.filter(j => j.wg_peer_id_snapshot === 'wg_idem_pending').length, 1);
});

test('[expiry idempotency] exhausted failed disable + peer still active -> retry can be created', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1, status: 'expired' });
  const peer = seedPeer(pool, { id: 1, subscription_id: 1, node_id: 1, wg_peer_id: 'wg_retry', status: 'active' });
  pool._tables.provisioning_jobs.push({
    id: 78, user_id: 101, subscription_id: 1, device_id: 1, node_id: 1,
    job_type: 'disable_peer', status: 'failed', attempt_count: 3, max_attempts: 3,
    idempotency_key: 'failed_exhausted', wg_peer_id_snapshot: peer.wg_peer_id,
  });
  const repos = createRepositories(pool);

  const id = await repos.provisioningJobs.enqueueJobForPeerIdempotent({ peer, jobType: 'disable_peer', reason: 'expiry' });
  assert.ok(id);
  const matching = pool._tables.provisioning_jobs.filter(j => j.wg_peer_id_snapshot === 'wg_retry');
  assert.equal(matching.length, 2);
  assert.match(matching[1].idempotency_key, /_retry_78$/);
});

test('[expiry idempotency] disabled peer -> no new disable job', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1, status: 'expired' });
  const peer = seedPeer(pool, { id: 1, subscription_id: 1, node_id: 1, wg_peer_id: 'wg_disabled', status: 'disabled' });
  const repos = createRepositories(pool);

  const id = await repos.provisioningJobs.enqueueJobForPeerIdempotent({ peer, jobType: 'disable_peer', reason: 'expiry' });
  assert.equal(id, null);
  assert.equal(pool._tables.provisioning_jobs.filter(j => j.wg_peer_id_snapshot === 'wg_disabled').length, 0);
});

test('[peer lifecycle] successful disable updates exact peer, sets disabled_at, device remains active', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1 });
  pool._tables.vpn_devices.push({ id: 1, user_id: 101, subscription_id: 1, device_name: 'iPhone', status: 'active' });
  seedPeer(pool, { id: 1, subscription_id: 1, device_id: 1, node_id: 1, wg_peer_id: 'peer_A', status: 'active' });
  seedPeer(pool, { id: 2, subscription_id: 1, device_id: 1, node_id: 1, wg_peer_id: 'peer_B', status: 'active' });
  const repos = createRepositories(pool);

  const exact = await repos.vpnWgPeers.findByDeviceNodeAndWgPeerId(1, 1, 'peer_A');
  await repos.vpnWgPeers.setStatus(exact.id, 'disabled');

  const peerA = pool._tables.vpn_wg_peers.find(p => p.wg_peer_id === 'peer_A');
  const peerB = pool._tables.vpn_wg_peers.find(p => p.wg_peer_id === 'peer_B');
  assert.equal(peerA.status, 'disabled');
  assert.ok(peerA.disabled_at);
  assert.equal(peerB.status, 'active');
  assert.equal(pool._tables.vpn_devices.find(d => d.id === 1).status, 'active');
});

test('[device rename] owner-only, wrong user IDOR returns null', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  pool._tables.vpn_devices.push({ id: 77, user_id: 101, subscription_id: 1, device_name: 'Old iPhone', platform: 'iOS', status: 'active' });
  const repos = createRepositories(pool);

  const nope = await repos.devices.rename(77, 999, 'Hacked');
  assert.equal(nope, null, 'non-owner attempt must return null');
  assert.equal(pool._tables.vpn_devices.find(d => d.id === 77).device_name, 'Old iPhone');

  const ok = await repos.devices.rename(77, 101, 'My new iPhone 17');
  assert.ok(ok);
  assert.equal(ok.device_name, 'My new iPhone 17');
});

test('[device revoke] status revoked + revoke_peer job enqueued', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1 });
  pool._tables.vpn_devices.push({ id: 1, user_id: 101, subscription_id: 1, device_name: 'MacBook', platform: 'macOS', status: 'active' });
  seedPeer(pool, { id: 1, subscription_id: 1, device_id: 1, node_id: 1, wg_peer_id: 'wg_rev1', status: 'active' });
  const repos = createRepositories(pool);

  const before = await repos.devices.findById(1);
  assert.equal(before.status, 'active');
  const revoked = await repos.devices.revoke(1, 101);
  assert.equal(revoked.status, 'revoked');

  // Endpoint side-effects: flip peer row status + enqueue revoke_peer job
  const [peerRows] = await pool.execute(`SELECT * FROM vpn_wg_peers WHERE device_id = ? LIMIT 1`, [1]);
  const peer = peerRows[0];
  assert.ok(peer);
  await repos.vpnWgPeers.setStatus(peer.id, 'revoked');
  await repos.provisioningJobs.enqueueJobForPeer({ peer, jobType: 'revoke_peer' });
  assert.equal(pool._tables.vpn_wg_peers.find(p => p.id === peer.id).status, 'revoked');
  const revJobs = pool._tables.provisioning_jobs.filter(j => j.job_type === 'revoke_peer' && j.wg_peer_id_snapshot === peer.wg_peer_id);
  assert.equal(revJobs.length, 1);
  assert.equal(revJobs[0].status, 'pending');
});

test('[pubKey match + IDOR] findByPublicKeyAndNode and findByIdWithOwner for peer ownership check', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1 });
  pool._tables.vpn_devices.push({ id: 5, user_id: 101, subscription_id: 1, device_name: 'D', platform: 'iOS', status: 'active' });
  seedPeer(pool, { id: 1, subscription_id: 1, device_id: 5, node_id: 1, wg_peer_id: 'wg_pub1', wg_public_key: 'PK_HEARTBEAT_XYZ' });
  const repos = createRepositories(pool);

  const match = await repos.vpnWgPeers.findByPublicKeyAndNode('PK_HEARTBEAT_XYZ', 1);
  assert.ok(match);
  assert.equal(match.id, 1);
  const nomatch = await repos.vpnWgPeers.findByPublicKeyAndNode('PK_HEARTBEAT_XYZ', 999);
  assert.equal(nomatch, null);

  const owner = await repos.vpnWgPeers.findByIdWithOwner(1);
  assert.ok(owner);
  assert.equal(owner.device_user_id, 101);
});

test('[transient jobs] enqueueTransientPeerJob only allows fetch_config/fetch_qrcode; waitForJobResult polls completed', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1 });
  pool._tables.vpn_devices.push({ id: 1, user_id: 101, subscription_id: 1, device_name: 'D', platform: 'iOS', status: 'active' });
  const peer = seedPeer(pool, { id: 1, subscription_id: 1, device_id: 1, node_id: 1, wg_peer_id: 'wg_t1', status: 'active' });
  const repos = createRepositories(pool);

  await assert.rejects(() => repos.provisioningJobs.enqueueTransientPeerJob({ jobType: 'create_peer', peer, userId: 101 }));

  const cfg = await repos.provisioningJobs.enqueueTransientPeerJob({ jobType: 'fetch_config', peer, userId: 101 });
  assert.ok(cfg.id > 0);
  const job = pool._tables.provisioning_jobs.find(j => j.id === cfg.id);
  assert.equal(job.job_type, 'fetch_config');
  assert.equal(job.user_id, 101);

  // Simulate node agent completed
  job.status = 'completed';
  job.completed_at = new Date();
  pool._tables.provisioning_job_results.push({
    id: 1,
    job_id: cfg.id,
    result_status: 'succeeded',
    safe_summary: 'fetched config (sealed)',
    result_json: JSON.stringify({ configSha256: 'a0b1c2', configBytes: 420 }),
    created_at: new Date(),
  });

  const res = await repos.provisioningJobs.waitForJobResult(cfg.id, { timeoutMs: 1000 });
  assert.equal(res.status, 'completed');
  assert.equal(res.result_status, 'succeeded');
  let payload = res.result_json || {};
  if (typeof payload === 'string') payload = JSON.parse(payload);
  assert.equal(payload.configSha256, 'a0b1c2');
});

test('[renewal] extendExpiry + resetBandwidth + status active → peers active + enable_peer jobs', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool);
  seedSub(pool, { id: 1, status: 'expired', bandwidth_used_gb: 900, expires_at: new Date(Date.now() - 86400000) });
  seedPeer(pool, { id: 1, subscription_id: 1, node_id: 1, wg_peer_id: 'wg_rn1', status: 'disabled' });
  seedPeer(pool, { id: 2, subscription_id: 1, node_id: 1, wg_peer_id: 'wg_rn2', status: 'exhausted' });
  const repos = createRepositories(pool);

  const newExp = new Date(Date.now() + 30 * 86400000);
  await repos.subscriptions.setStatus(1, 'active');
  await repos.subscriptions.extendExpiry(1, newExp);
  await repos.subscriptions.resetBandwidth(1);
  await pool.execute(`UPDATE vpn_wg_peers SET status = 'active' WHERE subscription_id = ?`, [1]);
  const enableIds = await repos.provisioningJobs.enqueueJobsForSubPeersByStatus({ subscriptionId: 1, statuses: ['active'], jobType: 'enable_peer' });

  const sub = pool._tables.subscriptions.find(s => s.id === 1);
  assert.equal(sub.status, 'active');
  assert.equal(Number(sub.bandwidth_used_gb), 0);
  assert.equal(sub.expires_at.getTime(), newExp.getTime());
  const peers = pool._tables.vpn_wg_peers.filter(p => p.subscription_id === 1);
  assert.ok(peers.every(p => p.status === 'active'));
  assert.equal(enableIds.length, 2);
});

test('[lease recovery] expired processing job can be re-claimed by a new node', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  // Ensure node 2 exists in mock so claimPending can associate the lease_owner with node_id
  if (!pool._tables.vpn_nodes.find(n => n.id === 2)) {
    pool._tables.vpn_nodes.push({
      id: 2, code: 'USA-02', name: 'United States #2', provider: 'Google Cloud', environment: 'test',
      country: 'United States', city: 'Chicago', region: 'us-central2',
      public_ipv4: '34.0.0.2', wireguard_port: 51820, status: 'active', max_peers: 500,
      created_at: new Date(), updated_at: new Date(),
    });
  }
  pool._tables.provisioning_jobs.push({
    id: 501,
    user_id: 101,
    subscription_id: 1,
    device_id: 1,
    node_id: 1,
    job_type: 'create_peer',
    status: 'processing',
    attempt_count: 1,
    max_attempts: 3,
    idempotency_key: 'idem_lease_recovery_501',
    lease_owner: 'some-older-node-identity-xyz',
    lease_expires_at: new Date(Date.now() - 5 * 60000), // 5 min old = expired
  });
  const repos = createRepositories(pool);
  const claimed = await repos.provisioningJobs.claimPending({
    nodeId: 2,
    leaseSec: 300,
    jobTypes: ['create_peer'],
    maxConcurrent: 1,
    now: new Date(),
  });
  assert.ok(claimed, 'stale-leased job must be reclaimable');
  assert.equal(claimed.id, 501);
  assert.equal(claimed.status, 'processing');
  const fresh = pool._tables.provisioning_jobs.find(j => j.id === 501);
  assert.equal(Number(fresh.node_id), 2);
  // attempt_count may or may not be bumped (implementation doesn't on re-claim) — that's fine.
});

test('[usage precision] fractional GB deltas accumulate instead of disappearing', async () => {
  const pool = createMockPool();

  seedPlans(pool);
  seedUser(pool);

  seedSub(pool, {
    id: 9901,
    bandwidth_used_gb: 0,
  });

  seedPeer(pool, {
    id: 9901,
    subscription_id: 9901,
    node_id: 9901,
    wg_peer_id: 'wg_fractional_usage',
  });

  const repos = createRepositories(pool);

  // 25 MB total = 0.025 GB.
  const first = await repos.vpnWgPeers.recordMetricsWithDelta(
    9901,
    'wg_fractional_usage',
    {
      rxBytes: 15_000_000,
      txBytes: 10_000_000,
    }
  );

  assert.equal(first.applied, true);

  const used1 = Number(
    pool._tables.subscriptions.find(
      (s) => s.id === 9901
    ).bandwidth_used_gb
  );

  assert.ok(
    Math.abs(used1 - 0.025) < 1e-9,
    `expected 0.025 GB, got ${used1}`
  );

  // Another 25 MB delta should bring total to 0.050 GB.
  await repos.vpnWgPeers.recordMetricsWithDelta(
    9901,
    'wg_fractional_usage',
    {
      rxBytes: 30_000_000,
      txBytes: 20_000_000,
    }
  );

  const used2 = Number(
    pool._tables.subscriptions.find(
      (s) => s.id === 9901
    ).bandwidth_used_gb
  );

  assert.ok(
    Math.abs(used2 - 0.05) < 1e-9,
    `expected 0.050 GB, got ${used2}`
  );
});

test('[subscription rebind] commercial finalizer rebinds existing peers when authoritative subscription changes', () => {
  const fs = require('node:fs');
  const path = require('node:path');

  const appSource = fs.readFileSync(
    path.join(__dirname, '..', 'app.js'),
    'utf8'
  );

  assert.match(
    appSource,
    /UPDATE vpn_wg_peers[\s\S]*SET subscription_id = \?[\s\S]*WHERE user_id = \?/,
    'commercial finalizer must rebind customer peers to the authoritative subscription'
  );

  assert.match(
    appSource,
    /subscription_id <> \?/,
    'rebind must avoid touching peers already attached to the new subscription'
  );

  assert.match(
    appSource,
    /status IN \('pending','active','disabled'\)/,
    'rebind must exclude revoked and failed peers'
  );

  const rebindBlock = appSource.slice(
    appSource.indexOf('Keep VPN peers attached'),
    appSource.indexOf('`UPDATE orders', appSource.indexOf('Keep VPN peers attached'))
  );

  assert.doesNotMatch(
    rebindBlock,
    /latest_rx_bytes\s*=/,
    'peer RX baseline must not be reset during subscription rebind'
  );

  assert.doesNotMatch(
    rebindBlock,
    /latest_tx_bytes\s*=/,
    'peer TX baseline must not be reset during subscription rebind'
  );
});
