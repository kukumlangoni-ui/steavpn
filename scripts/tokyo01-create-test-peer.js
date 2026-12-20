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
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { api: gcpApi, PROJECT } = require('./gcp.js');

const MASTER_URL = (process.env.MASTER_URL || 'https://stea-master-api-2c5qgachpa-uc.a.run.app').replace(/\/$/, '');
const OUT_DIR = path.resolve(__dirname, '../.secrets/tokyo-test');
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

async function waitJob(admin, jobId, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = await admin.call('GET', '/api/admin/provisioning?limit=500');
    const job = jobsArray(r.body).find(j => Number(j.id) === Number(jobId));
    if (job && ['completed', 'failed', 'cancelled'].includes(String(job.status))) return job;
    await delay(2500);
  }
  throw new Error('job ' + jobId + ' did not finish in time');
}

async function waitSafe(admin, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await getState(admin);
    const engine = state.tokyo?.engine || {};
    if (engine.executionMode === 'safe' && engine.dryRun === true) return state;
    await delay(3000);
  }
  throw new Error('TOKYO-01 did not report SAFE heartbeat in time');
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

function writeSecretFile(file, data) {
  fs.writeFileSync(file, data, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

(async () => {
  const admin = new Admin();
  await admin.login();

  const before = await getState(admin);
  if (!before.tokyo || Number(before.tokyo.id) !== TARGET_NODE_ID) throw new Error('TOKYO-01 node id mismatch or missing');
  if (before.settings.default_node_code !== 'USA-01') throw new Error('default node is not USA-01');
  if (Boolean(before.tokyo.provisioning_enabled ?? before.tokyo.provisioningEnabled)) throw new Error('TOKYO-01 provisioning is already enabled');
  if ((before.tokyo.engine || {}).executionMode !== 'safe') throw new Error('TOKYO-01 is not SAFE before test');
  if (before.peers.filter(p => p.nodeCode === TARGET_NODE_CODE).length !== 0) throw new Error('TOKYO-01 peer count is not zero before test');
  const claimableBefore = before.jobs.filter(claimableForTokyo);
  if (claimableBefore.length !== 0) throw new Error('claimable TOKYO-01 jobs before seed: ' + claimableBefore.map(j => j.id).join(','));

  const originalAutomatic = Boolean(before.settings.automatic_node_assignment);
  const originalGlobalProvisioning = Boolean(before.settings.provisioning_enabled);
  let jobId = null;
  let peerId = null;
  let finalJob = null;
  let configPath = null;
  let qrPath = null;

  try {
    if (originalAutomatic) {
      const s = await admin.call('PUT', '/api/admin/vpn/settings', {
        ...before.settings,
        automatic_node_assignment: false,
        default_node_code: 'USA-01',
      });
      if (s.statusCode !== 200) throw new Error('failed to temporarily disable automatic node assignment HTTP ' + s.statusCode);
    }

    const prov = await admin.call('POST', `/api/admin/servers/${TARGET_NODE_ID}/provisioning`, { enabled: true });
    if (prov.statusCode !== 200) throw new Error('temporary Tokyo provisioning enable failed HTTP ' + prov.statusCode);

    const live = await admin.call('POST', `/api/admin/servers/${TARGET_NODE_ID}/execution-mode`, {
      mode: 'live',
      confirmation: 'ENABLE TOKYO-01',
    });
    if (live.statusCode !== 200) throw new Error('Tokyo LIVE request failed HTTP ' + live.statusCode + ' ' + JSON.stringify(live.body).slice(0, 200));
    await waitLive(admin);

    const livePreSeed = await getState(admin);
    const claimableLivePreSeed = livePreSeed.jobs.filter(claimableForTokyo);
    if (claimableLivePreSeed.length !== 0) {
      throw new Error('claimable TOKYO-01 jobs appeared before seed: ' + claimableLivePreSeed.map(j => j.id).join(','));
    }

    const seed = await admin.call('POST', '/api/admin/provisioning/seed-realaccept', { nodeCode: TARGET_NODE_CODE });
    if (seed.statusCode !== 200 || !seed.body?.ok) throw new Error('seed-realaccept failed HTTP ' + seed.statusCode);
    if (String(seed.body.nodeCode) !== TARGET_NODE_CODE || Number(seed.body.nodeId) !== TARGET_NODE_ID) {
      throw new Error('seeded job target mismatch');
    }
    jobId = Number(seed.body.provisioningJobId);

    const afterSeed = await getState(admin);
    const claimableAfterSeed = afterSeed.jobs.filter(claimableForTokyo);
    if (claimableAfterSeed.length !== 1 || Number(claimableAfterSeed[0].id) !== jobId) {
      throw new Error('expected exactly one claimable TOKYO-01 job after seed, got ' + claimableAfterSeed.map(j => j.id).join(','));
    }

    finalJob = await waitJob(admin, jobId);
    if (finalJob.status !== 'completed') throw new Error('test job did not complete: ' + finalJob.status);

    const postJob = await getState(admin);
    const tokyoPeers = postJob.peers.filter(p => p.nodeCode === TARGET_NODE_CODE);
    if (tokyoPeers.length !== 1) throw new Error('expected exactly one TOKYO-01 peer after job, got ' + tokyoPeers.length);
    const testPeer = tokyoPeers[0];
    if (testPeer.enabled !== true) throw new Error('TOKYO-01 test peer is not enabled');

    const clients = await admin.call('GET', '/api/admin/vpn/clients');
    if (clients.statusCode !== 200) throw new Error('clients list HTTP ' + clients.statusCode);
    const clientRows = Array.isArray(clients.body) ? clients.body : [];
    const mapped = clientRows.find(p =>
      String(p.nodeCode || p.node_code || '').toUpperCase() === TARGET_NODE_CODE &&
      String(p.wgPeerId || p.wg_peer_id || '') === String(testPeer.wgPeerId)
    );
    peerId = Number(mapped?.id || mapped?.peerId || 0);
    if (!peerId) throw new Error('could not resolve STEA peer id for TOKYO-01 wg peer ' + testPeer.wgPeerId);

    const conf = await admin.call('GET', `/api/admin/vpn/clients/${peerId}/config`, undefined, {
      headers: { Accept: 'text/plain' },
      timeoutMs: 120000,
    });
    if (conf.statusCode !== 200 || !/^\s*\[Interface\]/m.test(conf.raw)) throw new Error('config fetch failed HTTP ' + conf.statusCode);
    const qr = await admin.call('GET', `/api/admin/vpn/clients/${peerId}/qrcode`, undefined, {
      headers: { Accept: 'image/svg+xml' },
      timeoutMs: 120000,
    });
    if (qr.statusCode !== 200 || !/<svg/i.test(qr.raw)) throw new Error('QR fetch failed HTTP ' + qr.statusCode);

    if (!fs.existsSync(path.dirname(OUT_DIR))) fs.mkdirSync(path.dirname(OUT_DIR), { recursive: true, mode: 0o700 });
    fs.chmodSync(path.dirname(OUT_DIR), 0o700);
    if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true, mode: 0o700 });
    fs.chmodSync(OUT_DIR, 0o700);
    configPath = path.join(OUT_DIR, 'tokyo-test.conf');
    qrPath = path.join(OUT_DIR, 'tokyo-test-qr.svg');
    writeSecretFile(configPath, conf.raw);
    writeSecretFile(qrPath, qr.raw);
  } finally {
    await admin.call('POST', `/api/admin/servers/${TARGET_NODE_ID}/execution-mode`, { mode: 'safe' }).catch(() => {});
    await admin.call('POST', `/api/admin/servers/${TARGET_NODE_ID}/provisioning`, { enabled: false }).catch(() => {});
    const nowState = await getState(admin).catch(() => null);
    if (nowState && Boolean(nowState.settings.automatic_node_assignment) !== originalAutomatic) {
      await admin.call('PUT', '/api/admin/vpn/settings', {
        ...nowState.settings,
        automatic_node_assignment: originalAutomatic,
        provisioning_enabled: originalGlobalProvisioning,
        default_node_code: 'USA-01',
      }).catch(() => {});
    }
  }

  const safeState = await waitSafe(admin);
  const finalPeers = safeState.peers.filter(p => p.nodeCode === TARGET_NODE_CODE);
  const usaPeers = safeState.peers.filter(p => p.nodeCode === 'USA-01');
  const claimableFinal = safeState.jobs.filter(claimableForTokyo);

  console.log(JSON.stringify({
    nodeId: TARGET_NODE_ID,
    jobId,
    jobStatus: finalJob?.status || null,
    jobResult: finalJob?.last_error_code ? `error:${finalJob.last_error_code}` : 'completed',
    peerId,
    peerCount: finalPeers.length,
    peerEnabled: finalPeers[0]?.enabled === true,
    executionMode: safeState.tokyo?.engine?.executionMode || null,
    dryRun: safeState.tokyo?.engine?.dryRun ?? null,
    wireguardHealthy: safeState.tokyo?.engine?.wireguardHealthy ?? null,
    provisioningEnabled: Boolean(safeState.tokyo?.provisioning_enabled ?? safeState.tokyo?.provisioningEnabled),
    defaultNodeCode: safeState.settings.default_node_code,
    claimableTokyoJobs: claimableFinal.map(j => ({ id: j.id, status: j.status })),
    usaPeerCountObserved: usaPeers.length,
    configPath,
    qrPath,
  }, null, 2));
})().catch(err => {
  console.error('TOKYO TEST PEER FAILED:', err?.message || String(err));
  process.exit(1);
});
