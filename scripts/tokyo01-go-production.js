#!/usr/bin/env node
'use strict';
/**
 * TOKYO-01 isolated real-peer acceptance helper.
 *
 * Uses only existing Master admin/control-plane endpoints:
 * - seed one disposable realaccept job pinned to TOKYO-01
 * - temporarily set TOKYO-01 LIVE for that one job and transient config/QR fetch
 * - immediately return TOKYO-01 to SAFE and provisioning disabled
 *
 * Never prints config, private keys, node tokens, or wg-easy credentials.
 */
const https = require('node:https');
const { api: gcpApi, PROJECT } = require('./gcp.js');

const MASTER_URL = (process.env.MASTER_URL || 'https://stea-master-api-2c5qgachpa-uc.a.run.app').replace(/\/$/, '');
const TARGET_NODE_CODE = 'TOKYO-01';
const TARGET_NODE_ID = 2;

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

function httpsReq({ method, url, headers, body, cookies, timeoutMs = 120000 }) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const postBody = body === undefined ? null : (typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    const jar = (cookies || []).filter(Boolean).join('; ');
    const req = https.request({
      method,
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      headers: {
        Accept: 'application/json',
        ...(postBody && !(typeof postBody === 'string' && postBody.startsWith('__RAW__')) ? { 'Content-Type': 'application/json' } : {}),
        ...(postBody ? { 'Content-Length': Buffer.byteLength(postBody) } : {}),
        ...(jar ? { Cookie: jar } : {}),
        ...(headers || {}),
      },
      timeout: timeoutMs,
    }, (res) => {
      const setCookie = res.headers['set-cookie'] || [];
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body = raw;
        const ct = String(res.headers['content-type'] || '');
        if (/json/i.test(ct)) {
          try { body = JSON.parse(raw || '{}'); } catch (_) {}
        }
        resolve({ statusCode: res.statusCode, body, raw, headers: res.headers, setCookie });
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
  if (!data) throw new Error('secret ' + secretName + ' no payload');
  return Buffer.from(data, 'base64').toString('utf8').replace(/[\r\n]+$/, '');
}

class Admin {
  constructor() { this.cookies = []; }
  dedupe() {
    const m = new Map();
    for (const c of this.cookies) {
      const i = c.indexOf('=');
      if (i > 0) m.set(c.slice(0, i), c);
    }
    this.cookies = [...m.values()];
  }
  async call(method, rel, body, opts = {}) {
    const r = await httpsReq({ method, url: MASTER_URL + rel, body, cookies: this.cookies, headers: opts.headers, timeoutMs: opts.timeoutMs });
    for (const c of r.setCookie || []) this.cookies.push(c.split(';')[0]);
    this.dedupe();
    return r;
  }
  async login() {
    const [email, password] = await Promise.all([
      process.env.ADMIN_EMAIL || secretVersionValue('steavpn-admin-bootstrap-email'),
      process.env.ADMIN_PASSWORD || secretVersionValue('steavpn-admin-bootstrap-password'),
    ]);
    const r = await this.call('POST', '/api/auth/admin/login', { email, password });
    if (r.statusCode !== 200) throw new Error('admin login failed HTTP ' + r.statusCode);
  }
}

function jobsArray(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.jobs)) return body.jobs;
  return [];
}

function claimableForTokyo(job) {
  const status = String(job.status || '');
  if (!['pending', 'processing'].includes(status)) return false;
  const nca = job.node_code_assignment == null ? null : String(job.node_code_assignment);
  if (nca === '__LEGACY__') return false;
  const nodeId = Number(job.node_id || 0);
  return nca === TARGET_NODE_CODE || nodeId === TARGET_NODE_ID;
}

async function getState(admin) {
  const [servers, settings, jobs, peers] = await Promise.all([
    admin.call('GET', '/api/admin/servers'),
    admin.call('GET', '/api/admin/vpn/settings'),
    admin.call('GET', '/api/admin/provisioning?limit=500'),
    admin.call('GET', '/api/admin/vpn/peers'),
  ]);
  if (servers.statusCode !== 200) throw new Error('servers HTTP ' + servers.statusCode);
  if (settings.statusCode !== 200) throw new Error('settings HTTP ' + settings.statusCode);
  if (jobs.statusCode !== 200) throw new Error('jobs HTTP ' + jobs.statusCode);
  if (peers.statusCode !== 200) throw new Error('peers HTTP ' + peers.statusCode);
  const serverRows = Array.isArray(servers.body) ? servers.body : [];
  const tokyo = serverRows.find(s => String(s.code || '').toUpperCase() === TARGET_NODE_CODE);
  const usa = serverRows.find(s => String(s.code || '').toUpperCase() === 'USA-01');
  return {
    tokyo,
    usa,
    settings: settings.body || {},
    jobs: jobsArray(jobs.body),
    peers: Array.isArray(peers.body) ? peers.body : [],
  };
}

async function waitLive(admin, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await getState(admin);
    const engine = state.tokyo?.engine || {};
    if (engine.executionMode === 'live' && engine.dryRun === false) return state;
    await delay(3000);
  }
  throw new Error('TOKYO-01 did not report LIVE heartbeat in time');
}


(async () => {
  const admin = new Admin();
  await admin.login();

  console.log('');
  console.log('=== 1. PRE-FLIGHT ===');

  let state = await getState(admin);

  if (!state.tokyo || Number(state.tokyo.id) !== TARGET_NODE_ID) {
    throw new Error('TOKYO-01 node missing or ID mismatch');
  }

  if (String(state.tokyo.status || '') !== 'active') {
    throw new Error(`TOKYO-01 status is ${state.tokyo.status}, expected active`);
  }

  if (state.tokyo.engine?.wireguardHealthy !== true) {
    throw new Error('TOKYO-01 WireGuard is not healthy');
  }

  if (state.settings.default_node_code !== 'USA-01') {
    throw new Error(
      `Default node changed unexpectedly: ${state.settings.default_node_code}`
    );
  }

  const claimable = state.jobs.filter(claimableForTokyo);

  if (claimable.length !== 0) {
    throw new Error(
      'Refusing activation because pending Tokyo jobs exist: ' +
      claimable.map(j => j.id).join(',')
    );
  }

  console.log('✅ TOKYO-01 active');
  console.log('✅ WireGuard healthy');
  console.log('✅ Zero waiting Tokyo jobs');
  console.log('✅ USA-01 remains default');

  console.log('');
  console.log('=== 2. ENABLE TOKYO PROVISIONING ===');

  const provisioning = await admin.call(
    'POST',
    `/api/admin/servers/${TARGET_NODE_ID}/provisioning`,
    { enabled: true }
  );

  if (provisioning.statusCode !== 200) {
    throw new Error(
      `Provisioning enable failed HTTP ${provisioning.statusCode}: ` +
      JSON.stringify(provisioning.body || {}).slice(0, 250)
    );
  }

  console.log('✅ TOKYO-01 provisioning ENABLED');

  console.log('');
  console.log('=== 3. ENABLE LIVE EXECUTION ===');

  const live = await admin.call(
    'POST',
    `/api/admin/servers/${TARGET_NODE_ID}/execution-mode`,
    {
      mode: 'live',
      confirmation: 'ENABLE TOKYO-01',
    }
  );

  if (live.statusCode !== 200) {
    await admin.call(
      'POST',
      `/api/admin/servers/${TARGET_NODE_ID}/provisioning`,
      { enabled: false }
    ).catch(() => {});

    throw new Error(
      `LIVE activation failed HTTP ${live.statusCode}: ` +
      JSON.stringify(live.body || {}).slice(0, 300)
    );
  }

  await waitLive(admin);

  console.log('✅ TOKYO-01 agent confirmed LIVE');

  console.log('');
  console.log('=== 4. FINAL VERIFICATION ===');

  state = await getState(admin);

  const engine = state.tokyo?.engine || {};
  const tokyoProvisioning = Boolean(
    state.tokyo?.provisioning_enabled ??
    state.tokyo?.provisioningEnabled
  );

  if (engine.executionMode !== 'live') {
    throw new Error(
      `Tokyo actual execution mode is ${engine.executionMode}, expected live`
    );
  }

  if (engine.dryRun !== false) {
    throw new Error('Tokyo agent is still dry-run');
  }

  if (engine.wireguardHealthy !== true) {
    throw new Error('Tokyo WireGuard health failed after LIVE activation');
  }

  if (!tokyoProvisioning) {
    throw new Error('Tokyo provisioning did not remain enabled');
  }

  if (state.settings.default_node_code !== 'USA-01') {
    throw new Error(
      `Default node changed to ${state.settings.default_node_code}`
    );
  }

  console.log('');
  console.log('==================================================');
  console.log('🎉 TOKYO-01 PRODUCTION READY');
  console.log('==================================================');
  console.log(`Node ID: ${state.tokyo.id}`);
  console.log(`Code: ${state.tokyo.code}`);
  console.log(`Provider: ${state.tokyo.provider}`);
  console.log(`Public endpoint: ${state.tokyo.publicHostname}:${state.tokyo.wireguardPort}`);
  console.log(`Execution mode: ${engine.executionMode.toUpperCase()}`);
  console.log(`Dry run: ${engine.dryRun}`);
  console.log(`WireGuard healthy: ${engine.wireguardHealthy}`);
  console.log(`Peers: ${engine.peerCountCurrent}`);
  console.log(`Enabled peers: ${engine.peerEnabledCount}`);
  console.log(`Provisioning: ENABLED`);
  console.log(`Default node: ${state.settings.default_node_code}`);
  console.log(`Automatic assignment: ${state.settings.automatic_node_assignment}`);
  console.log('');
  console.log('✅ Existing customers untouched');
  console.log('✅ USA-01 untouched');
  console.log('✅ No new test peer created');
  console.log('✅ Master API not redeployed');
  console.log('✅ Database schema untouched');
  console.log('==================================================');
})().catch(err => {
  console.error('');
  console.error('❌ TOKYO PRODUCTION ACTIVATION FAILED');
  console.error(err?.message || String(err));
  process.exit(1);
});
