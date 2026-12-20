'use strict';
const { createRepositories } = require('../services/master-api/repositories');
const { createMockPool } = require('../services/master-api/tests/phase2a.test.js');

(async () => {
  // Case 1
  console.log('\n=== DEBUG 1: usage delta ===');
  const pool1 = createMockPool();
  pool1._tables.plans.push({ id: 3, code: 'pro', name: 'Pro', bandwidth_limit_gb: 500, is_active: 1, sort_order: 1 });
  pool1._tables.users.push({ id: 101, email: 'a@b.com', password_hash: 'x', role: 'customer', status: 'active' });
  pool1._tables.subscriptions.push({
    id: 1, user_id: 101, plan_id: 3, order_id: 1, status: 'active',
    bandwidth_limit_gb: 500, bandwidth_used_gb: 0, billing_period: 'monthly',
    starts_at: new Date(), expires_at: new Date(), activated_at: new Date(),
    created_at: new Date(), updated_at: new Date(),
  });
  pool1._tables.vpn_wg_peers.push({
    id: 1, user_id: 101, subscription_id: 1, device_id: 1, node_id: 1, wg_peer_id: 'wg_delta1',
    wg_public_key: 'pkx', address_assigned: '10.0.0.5', status: 'active',
    latest_rx_bytes: 0, latest_tx_bytes: 0, latest_metrics_at: null,
    created_at: new Date(), updated_at: new Date(),
  });
  const repos1 = createRepositories(pool1);
  const r1 = await repos1.vpnWgPeers.recordMetricsWithDelta(1, 'wg_delta1', { rxBytes: 1_000_000_000, txBytes: 500_000_000 });
  console.log('delta return:', JSON.stringify(r1));
  const sub1 = pool1._tables.subscriptions.find(s => s.id === 1);
  console.log('sub bandwidth_used_gb:', sub1.bandwidth_used_gb, 'typeof:', typeof sub1.bandwidth_used_gb);
  console.log('peer latest bytes:', pool1._tables.vpn_wg_peers.find(p=>p.id===1).latest_rx_bytes, pool1._tables.vpn_wg_peers.find(p=>p.id===1).latest_tx_bytes);

  // Case 2
  console.log('\n=== DEBUG 2: listExhaustedCandidates WHERE col>=col ===');
  const pool2 = createMockPool();
  pool2._tables.plans.push({ id: 3, code: 'pro', name: 'Pro', bandwidth_limit_gb: 500, is_active: 1, sort_order: 1 });
  pool2._tables.users.push({ id: 101, email: 'a@b.com', password_hash: 'x', role: 'customer', status: 'active' });
  pool2._tables.subscriptions.push(
    { id: 1, user_id: 101, plan_id: 3, order_id: 1, status: 'active', bandwidth_limit_gb: 3, bandwidth_used_gb: 3.01, billing_period:'monthly', starts_at: new Date(), expires_at: new Date(Date.now()+30*86400000), activated_at: new Date(), created_at: new Date(), updated_at: new Date() },
    { id: 2, user_id: 101, plan_id: 3, order_id: 2, status: 'active', bandwidth_limit_gb: 10, bandwidth_used_gb: 2, billing_period:'monthly', starts_at: new Date(), expires_at: new Date(Date.now()+30*86400000), activated_at: new Date(), created_at: new Date(), updated_at: new Date() },
  );
  const repos2 = createRepositories(pool2);
  const cands = await repos2.subscriptions.listExhaustedCandidates();
  console.log('subs total:', pool2._tables.subscriptions.length);
  console.log('plans count:', pool2._tables.plans.length);
  console.log('cands length:', cands.length);
  console.log('cand ids:', cands.map(c => 'id='+c.id+' used='+c.bandwidth_used_gb+'/lim='+c.bandwidth_limit_gb));
  // Manual join rows
  const [rows] = await pool2.execute('SELECT s.id, s.plan_id, p.id AS p_id FROM subscriptions s JOIN plans p ON p.id = s.plan_id');
  console.log('join rows:', JSON.stringify(rows));

  // Case 3
  console.log('\n=== DEBUG 3: listExpiredCandidates — expires_at <= NOW ===');
  const pool3 = createMockPool();
  pool3._tables.plans.push({ id: 3, code: 'pro', name: 'Pro', bandwidth_limit_gb: 500, is_active: 1, sort_order: 1 });
  pool3._tables.users.push({ id: 101, email: 'a@b.com', password_hash: 'x', role: 'customer', status: 'active' });
  const past = new Date(Date.now() - 10*60000);
  pool3._tables.subscriptions.push(
    { id: 1, user_id: 101, plan_id: 3, order_id: 1, status: 'active', bandwidth_limit_gb: 500, bandwidth_used_gb: 1, billing_period:'monthly', starts_at: new Date(), expires_at: past, activated_at: new Date(), created_at: new Date(), updated_at: new Date() },
    { id: 2, user_id: 101, plan_id: 3, order_id: 2, status: 'exhausted', bandwidth_limit_gb: 500, bandwidth_used_gb: 2, billing_period:'monthly', starts_at: new Date(), expires_at: past, activated_at: new Date(), created_at: new Date(), updated_at: new Date() },
    { id: 3, user_id: 101, plan_id: 3, order_id: 3, status: 'active', bandwidth_limit_gb: 500, bandwidth_used_gb: 3, billing_period:'monthly', starts_at: new Date(), expires_at: new Date(Date.now()+86400000), activated_at: new Date(), created_at: new Date(), updated_at: new Date() },
  );
  const repos3 = createRepositories(pool3);
  const cExp = await repos3.subscriptions.listExpiredCandidates();
  console.log('expired cands:', cExp.length, cExp.map(c => 'id='+c.id+' status='+c.status+' exp='+c.expires_at.toISOString().slice(0,16)));

  // Case 4: lease expiry recovery
  console.log('\n=== DEBUG 4: claimPending expired-lease reclaim ===');
  const pool4 = createMockPool();
  if (!pool4._tables.vpn_nodes.find(n => n.id === 2)) {
    pool4._tables.vpn_nodes.push({
      id: 2, code: 'USA-02', name: 'US 2', provider: 'Google Cloud', environment: 'test',
      country: 'United States', city: 'Chicago', region: 'us-central2', public_ipv4: '34.0.0.2', wireguard_port: 51820,
      status: 'active', max_peers: 500, created_at: new Date(), updated_at: new Date(),
    });
  }
  pool4._tables.provisioning_jobs.push({
    id: 501, user_id: 101, subscription_id: 1, device_id: 1, node_id: 1, job_type: 'create_peer',
    status: 'processing', attempt_count: 1, max_attempts: 3,
    idempotency_key: 'idem_501',
    lease_owner: 'old-identity-abc',
    lease_expires_at: new Date(Date.now() - 5*60000),
  });
  const repos4 = createRepositories(pool4);
  console.log('before job node_id lease_owner:', pool4._tables.provisioning_jobs[0].node_id, pool4._tables.provisioning_jobs[0].lease_owner);
  const claimed = await repos4.provisioningJobs.claimPending({
    nodeId: 2, leaseSec: 300, jobTypes: ['create_peer'], maxConcurrent: 1, now: new Date(),
  });
  console.log('claimed:', claimed ? ('id='+claimed.id+' lease_owner='+claimed.lease_owner+' node_id='+claimed.node_id) : 'null');
  const [rows4] = await pool4.execute("SELECT id, status, node_id, lease_owner, lease_expires_at FROM provisioning_jobs WHERE id = 501");
  console.log('job after:', JSON.stringify(rows4[0]));
})();
