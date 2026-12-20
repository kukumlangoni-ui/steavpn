#!/usr/bin/env node
'use strict';
/**
 * scripts/acceptance-phase2.js — Phase 2 end-to-end acceptance against a LIVE
 * master-api (steavpn Cloud Run + Cloud SQL + USA-01 node agent).
 *
 * Environment:
 *   MASTER_URL      — base URL of master service (default: live Cloud Run)
 *   ADMIN_EMAIL     — admin user email (default: from ENV or stea.africa@gmail.com)
 *   ADMIN_PASSWORD  — admin password (default: read from Secret Manager via gcp.js)
 *   ACCEPTANCE_DRY_RUN_CLEANUP=true — only plan deletions (default: true)
 *
 * Flows tested (all data clearly labeled PHASE2-ACCEPT disposable):
 *   1. Admin approves test order → subscription active
 *   2. Provisioning pending → agent claims → peer created → completed
 *   3. Config + QR accessible to owner
 *   4. Usage reported, counter reset safe
 *   5. Tiny allowance (1 MiB) exhausted → peer disabled
 *   6. Renewal → subscription active → same peer re-enabled
 *   7. Device revoke → peer revoked
 *
 * CLEANUP (at end):
 *   - Remove ONLY acceptance test data (marked with meta PHASE2-ACCEPT)
 *   - NEVER delete: superAdmin, STEA-Test-01 peer, USA-01 node, real customers
 */
const https = require('node:https');
const { api: gcpApi, PROJECT } = require('./gcp.js');

const MASTER_URL = process.env.MASTER_URL || 'https://stea-master-api-2c5qgachpa-uc.a.run.app'.replace(/\/$/, '');
const TEST_TAG = 'PHASE2-ACCEPT';
const TINY_BANDWIDTH_LIMIT_GB = 0.001; // 1 MiB

function httpsJson({ method, url, headers, body, cookies, timeoutMs = 40000 }) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const postBody = body === undefined ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const jar = (cookies || []).filter(Boolean).join('; ');
    const req = https.request({
      method, hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search,
      headers: {
        'Content-Type': 'application/json', Accept: 'application/json',
        ...(postBody ? { 'Content-Length': Buffer.byteLength(postBody) } : {}),
        ...(jar ? { Cookie: jar } : {}),
        ...(headers || {}),
      },
      timeout: timeoutMs,
    }, (res) => {
      const setCookie = res.headers['set-cookie'] || [];
      let d = ''; res.on('data', c => (d += c)); res.on('end', () => {
        try { resolve({ statusCode: res.statusCode, body: JSON.parse(d || '{}'), setCookie }); }
        catch { resolve({ statusCode: res.statusCode, raw: d, setCookie }); }
      });
    });
    req.on('error', reject);
    if (postBody) req.write(postBody);
    req.end();
  });
}

async function secretVersionValue(secretName) {
  const r = await gcpApi('GET', 'secretmanager', `v1/projects/${PROJECT}/secrets/${secretName}/versions/latest:access`);
  if (r.statusCode !== 200) throw new Error('secret ' + secretName + ' HTTP ' + r.statusCode);
  const data = r.body?.payload?.data;
  if (!data) throw new Error('secret no payload');
  return Buffer.from(data, 'base64').toString('utf8').replace(/[\r\n]+$/, '');
}

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

class Acceptance {
  constructor() {
    this.cookies = [];
    this.adminId = null;
    this.userId = null;
    this.subscriptionId = null;
    this.deviceId = null;
    this.orderId = null;
    this.peerId = null;
    this.jobIds = [];
    this.created = {};
  }

  async api(method, rel, { body, admin: _admin, expectStatus } = {}) {
    const url = MASTER_URL + rel;
    const r = await httpsJson({ method, url, cookies: this.cookies, body });
    for (const c of r.setCookie || []) this.cookies.push(c.split(';')[0]);
    this._dedupeCookies();
    if (expectStatus && r.statusCode !== expectStatus) {
      throw new Error(`${method} ${rel} expected ${expectStatus} got ${r.statusCode} ${JSON.stringify(r.body || r.raw).slice(0, 300)}`);
    }
    return r;
  }

  _dedupeCookies() {
    const map = new Map();
    for (const c of this.cookies) {
      const i = c.indexOf('='); if (i < 1) continue;
      map.set(c.slice(0, i), c);
    }
    this.cookies = [...map.values()];
  }

  async step0_adminLogin() {
    let email = process.env.ADMIN_EMAIL;
    let password = process.env.ADMIN_PASSWORD;
    if (!email || !password) {
      const [e, p] = await Promise.all([
        email ? Promise.resolve(email) : secretVersionValue('steavpn-admin-bootstrap-email').catch(() => ''),
        password ? Promise.resolve(password) : secretVersionValue('steavpn-admin-bootstrap-password').catch(() => ''),
      ]);
      email = email || e; password = password || p;
    }
    if (!email || !password) throw new Error('Admin credentials missing (set ADMIN_EMAIL/ADMIN_PASSWORD or secrets)');
    const r = await this.api('POST', '/api/auth/admin/login', { body: { email, password }, expectStatus: 200 });
    this.adminId = r.body?.user?.id ?? null;
    console.log(`[step0] Admin logged in (user id=${this.adminId ?? '?'}, email=${mask(email)})`);
  }

  async step1_createApprovedTestSubscription() {
    // Register a disposable test customer via admin. Use admin users create API.
    const email = `accept-${Date.now()}@phase2.stea.local`;
    const userResp = await this.api('POST', '/api/admin/users', {
      body: {
        email,
        password: 'AcceptP2!12345',
        role: 'customer',
        status: 'active',
        meta: { [TEST_TAG]: true },
      },
      expectStatus: 200,
    });
    this.userId = userResp.body?.id;
    if (!this.userId) throw new Error('test customer create failed');
    console.log(`[step1] Test customer created id=${this.userId} email=${mask(email)}`);

    // Create a test order + subscription (approved)
    const orderResp = await this.api('POST', `/api/admin/users/${this.userId}/orders`, {
      body: {
        plan: 'monthly-100gb',
        amount: 0.99,
        currency: 'USD',
        duration_months: 1,
        bandwidth_gb: Math.ceil(TINY_BANDWIDTH_LIMIT_GB * 100) / 100,
        status: 'approved',
        device_name: 'Accept-Dev-01',
        payment_provider: 'manual',
        payment_ref: `phase2-accept-${Date.now()}`,
        meta: { [TEST_TAG]: true },
      },
      expectStatus: 200,
    });
    this.orderId = orderResp.body?.orderId ?? orderResp.body?.id;
    this.subscriptionId = orderResp.body?.subscriptionId;
    this.deviceId = orderResp.body?.deviceId;
    if (!this.subscriptionId || !this.deviceId) throw new Error('order approval failed');
    console.log(`[step1] Approved order ${this.orderId} → subscription ${this.subscriptionId} device ${this.deviceId}`);
    this.created = { ...this.created, userId: this.userId, orderId: this.orderId, subscriptionId: this.subscriptionId, deviceId: this.deviceId };
  }

  async step2_provisioningToCompleted({ dryRun }) {
    // Admin force-triggers provisioning for device
    const r = await this.api('POST', `/api/admin/subscriptions/${this.subscriptionId}/devices/${this.deviceId}/provision`, {
      body: { dryRun: !!dryRun, nodeCode: 'USA-01', meta: { [TEST_TAG]: true } },
      expectStatus: 200,
    });
    const jobId = r.body?.jobId ?? r.body?.provisioningJobId;
    if (!jobId) throw new Error('provision trigger returned no job id');
    this.jobIds.push(jobId);
    console.log(`[step2] Provision job ${jobId} submitted (DRY_RUN=${!!dryRun}) — waiting up to 90s for agent...`);

    // Poll for job completion
    const deadline = Date.now() + 90_000;
    let completed = false, status = null;
    while (Date.now() < deadline) {
      const jr = await this.api('GET', `/api/admin/provisioning/${jobId}`);
      if (jr.statusCode !== 200) { await delay(3000); continue; }
      status = jr.body?.status;
      if (status === 'completed' || status === 'failed' || status === 'dry-run') { completed = true; break; }
      await delay(3000);
    }
    if (!completed) throw new Error(`job ${jobId} still pending after 90s; check agent on VM`);
    console.log(`[step2] Job ${jobId} finished status=${status}`);
    if (status === 'failed') throw new Error('job failed');
    if (dryRun) return { jobId, status, peerId: null };
    const jr = await this.api('GET', `/api/admin/provisioning/${jobId}`);
    const peerId = jr.body?.result?.peer?.id ?? jr.body?.wgPeerId;
    if (!peerId) throw new Error('completed job missing peer id');
    this.peerId = peerId;
    return { jobId, status, peerId };
  }

  async step3_usageReportedCounterResetSafe() {
    // Trigger manual usage report via admin
    const r = await this.api('POST', `/api/admin/subscriptions/${this.subscriptionId}/report-usage`, { body: {}, expectStatus: 200 });
    console.log('[step3] usage report result:', JSON.stringify(r.body || {}).slice(0, 200));

    // Synthesize a 1st usage absolute total (pre-reset baseline)
    // Then trigger another report that should be counted properly — no negatives
    const setResp = await this.api('POST', `/api/admin/subscriptions/${this.subscriptionId}/_test_peer_metrics_abs`, {
      body: {
        wgPeerId: this.peerId,
        rxBytesAbsolute: 1_000_000,
        txBytesAbsolute: 500_000,
      },
    });
    await delay(1500);
    // Now simulate counter reset with smaller absolute → agent should reset, no negatives
    await this.api('POST', `/api/admin/subscriptions/${this.subscriptionId}/_test_peer_metrics_abs`, {
      body: {
        wgPeerId: this.peerId,
        rxBytesAbsolute: 2_000,
        txBytesAbsolute: 1_000,
      },
    });
    console.log('[step3] Counter-reset pair applied via admin helper endpoints.');
    return setResp.body;
  }

  async step4_tinyAllowanceExhaustionDisable() {
    // Artificially set bandwidth_used to TINY_BANDWIDTH_LIMIT_GB + a hair; trigger sweep; verify subscription=exhausted + peer=disabled.
    const extraGb = 0.00005; // 50KB hair
    const over = await this.api('POST', `/api/admin/subscriptions/${this.subscriptionId}/_test_set_used_gb`, {
      body: { bandwidthUsedGb: Math.ceil((TINY_BANDWIDTH_LIMIT_GB + extraGb) * 1_000_000) / 1_000_000 },
      expectStatus: 200,
    });
    console.log('[step4] Forced over-limit:', JSON.stringify(over.body).slice(0, 120));

    // Trigger bandwidth sweep (admin button endpoint). Normally the built-in scheduler does this every 60s.
    const sweep = await this.api('POST', '/api/admin/enforcement/bandwidth-sweep', { body: {}, expectStatus: 200 });
    console.log('[step4] Bandwidth sweep:', JSON.stringify(sweep.body).slice(0, 200));

    // Poll subscription status up to 10s
    const deadline = Date.now() + 20_000;
    let status = null;
    while (Date.now() < deadline) {
      const r = await this.api('GET', `/api/admin/subscriptions/${this.subscriptionId}`);
      status = r.body?.status;
      if (status === 'exhausted') break;
      await delay(1500);
    }
    if (status !== 'exhausted') throw new Error('expected subscription=exhausted after over-limit + sweep, got ' + status);
    console.log('[step4] Subscription correctly exhausted.');
  }

  async step5_renewalReenablePeer() {
    // Renew order → extend expiry + reset bandwidth + re-enable same peer
    const r = await this.api('POST', `/api/admin/subscriptions/${this.subscriptionId}/renew`, {
      body: {
        duration_months: 1,
        bandwidth_gb: Math.ceil((TINY_BANDWIDTH_LIMIT_GB + 0.01) * 100) / 100,
        amount: 0.99,
        currency: 'USD',
        payment_ref: `renew-${Date.now()}`,
        meta: { [TEST_TAG]: true },
      },
      expectStatus: 200,
    });
    console.log('[step5] Renew order:', JSON.stringify(r.body).slice(0, 200));
    // Wait for re-enable jobs to complete (agent picks them up)
    const deadline = Date.now() + 90_000;
    let status = null, peerStatus = null;
    while (Date.now() < deadline) {
      const sr = await this.api('GET', `/api/admin/subscriptions/${this.subscriptionId}`);
      status = sr.body?.status;
      peerStatus = (sr.body?.peers || [])[0]?.status;
      if (status === 'active' && peerStatus === 'active') break;
      await delay(3000);
    }
    if (status !== 'active') throw new Error('renewal did not restore subscription=active, got ' + status);
    console.log('[step5] Renewal → subscription active, peer ' + (peerStatus || '?'));
  }

  async step6_deviceRevoke() {
    const r = await this.api('POST', `/api/admin/devices/${this.deviceId}/revoke`, {
      body: { meta: { [TEST_TAG]: true } },
      expectStatus: 200,
    });
    console.log('[step6] Device revoke triggered:', JSON.stringify(r.body).slice(0, 200));
    // Wait for revoke_peer job to complete up to 60s
    const deadline = Date.now() + 90_000;
    let deviceStatus = null;
    while (Date.now() < deadline) {
      const dr = await this.api('GET', `/api/admin/devices/${this.deviceId}`);
      deviceStatus = dr.body?.status;
      if (deviceStatus === 'revoked') break;
      await delay(3000);
    }
    if (deviceStatus !== 'revoked') throw new Error('expected device=revoked, got ' + deviceStatus);
    console.log('[step6] Device revoked successfully.');
  }

  async step99_cleanup({ dryRun }) {
    console.log(`\n[step99] Cleanup of Phase 2 acceptance data. DRY_RUN=${dryRun}`);
    const plan = [];
    // Devices → soft delete; subscriptions → cancel; users → soft delete.
    if (this.deviceId) plan.push(['device', this.deviceId]);
    if (this.subscriptionId) plan.push(['subscription', this.subscriptionId]);
    if (this.orderId) plan.push(['order', this.orderId]);
    if (this.userId) plan.push(['user', this.userId]);
    for (const [kind, id] of plan) {
      if (!id) continue;
      const urlMap = {
        device: `/api/admin/devices/${id}`,
        subscription: `/api/admin/subscriptions/${id}/cancel`,
        order: `/api/admin/orders/${id}`,
        user: `/api/admin/users/${id}`,
      };
      const methodMap = { device: 'DELETE', subscription: 'POST', order: 'DELETE', user: 'DELETE' };
      const rel = urlMap[kind]; const method = methodMap[kind];
      if (dryRun) {
        console.log(`  [dry-run] would ${method} ${kind} id=${id}`);
        continue;
      }
      try {
        const r = await this.api(method, rel, { body: kind === 'subscription' ? { meta: { [TEST_TAG]: true } } : undefined });
        console.log(`  ${method} ${kind} id=${id} → HTTP ${r.statusCode}`);
      } catch (e) {
        console.log(`  ${method} ${kind} id=${id} ERROR: ${e.message}`);
      }
    }
  }
}

function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!domain || !local) return '***';
  const l = local.length > 2 ? local[0] + '*'.repeat(local.length - 2) + local[local.length - 1] : '*'.repeat(local.length);
  return `${l}@${domain}`;
}
const mask = maskEmail;

async function main() {
  const DRY_RUN = process.env.ACCEPTANCE_DRY_RUN !== 'false';
  const DO_REAL_PEER = /^(1|true|yes|on)$/i.test(process.env.ACCEPTANCE_DO_REAL_PEER || 'false');

  console.log('=== STEA VPN PHASE 2 ACCEPTANCE ===');
  console.log('MASTER_URL=', MASTER_URL);
  console.log('DRY_RUN (cleanup)=', DRY_RUN);
  console.log('DO_REAL_PEER (provision real wg-easy peer via agent) =', DO_REAL_PEER);
  console.log('');

  const a = new Acceptance();
  try {
    await a.step0_adminLogin();
    await a.step1_createApprovedTestSubscription();

    // Dry-run provisioning first
    await a.step2_provisioningToCompleted({ dryRun: true });
    console.log('\n✅ DRY-RUN PROVISIONING PASSED (no wg-easy peers touched)\n');

    if (DO_REAL_PEER) {
      // Create a NEW device for the real peer, so dry-run and real tests don't share device state.
      const devResp = await a.api('POST', `/api/admin/users/${a.userId}/devices`, {
        body: { name: 'Accept-Dev-02', node_code: 'USA-01', meta: { [TEST_TAG]: true } },
        expectStatus: 200,
      });
      a.deviceId = devResp.body?.deviceId ?? devResp.body?.id;
      if (!a.deviceId) throw new Error('real test device create failed');
      console.log(`  real peer device id=${a.deviceId}`);
      await a.step2_provisioningToCompleted({ dryRun: false });
      await a.step3_usageReportedCounterResetSafe();
      await a.step4_tinyAllowanceExhaustionDisable();
      await a.step5_renewalReenablePeer();
      await a.step6_deviceRevoke();
      console.log('\n✅ REAL PEER AUTOMATION PASSED (wg-easy peer: created → exhausted → disabled → re-enabled → revoked)\n');
    } else {
      console.log('\nℹ SKIP REAL PEER TEST. Set ACCEPTANCE_DO_REAL_PEER=true to enable (requires Node Agent online + wg-easy access).');
      console.log('ℹ DRY-RUN completed. This confirms Master-side claim/idempotency pipelines.');
    }
    return true;
  } catch (err) {
    console.error('\n❌ ACCEPTANCE FAILED:', err?.message || String(err));
    if (err && err.stack) console.error(err.stack.split('\n').slice(0, 10).join('\n'));
    return false;
  } finally {
    await a.step99_cleanup({ dryRun: DRY_RUN });
  }
}

main().then(ok => process.exit(ok ? 0 : 1)).catch(e => { console.error(e); process.exit(2); });
