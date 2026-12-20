#!/usr/bin/env node
'use strict';
/**
 * Phase 2 Step 6 pre-flight — executed BEFORE owner installs Node Agent:
 *
 *   1. Lists current pending provisioning_jobs (Phase 1 legacy)
 *   2. Locks legacy rows to __LEGACY__ so USA-01 never claims them (via /api/admin/provisioning/lock-legacy).
 *   3. Seeds one dedicated clearly-labelled PHASE2-ACCEPT dry-run customer,
 *      subscription, device, and pending provisioning job targeted at USA-01.
 *
 * Uses admin session cookie (reads ADMIN_EMAIL / ADMIN_PASSWORD from env or
 * Secret Manager via gcp.js).
 */
const https = require('node:https');
const { api: gcpApi, PROJECT } = require('./gcp.js');

const MASTER_URL = (process.env.MASTER_URL || 'https://stea-master-api-2c5qgachpa-uc.a.run.app').replace(/\/$/, '');
const TAG = 'PHASE2-ACCEPT';
const TAG_PREFIX = `[${TAG}]`;

function httpsJson({ method, url, headers, body, cookies, timeoutMs = 40000 }) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const postBody = body === undefined ? null : JSON.stringify(body);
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
  if (!data) throw new Error('secret ' + secretName + ' no payload');
  return Buffer.from(data, 'base64').toString('utf8').replace(/[\r\n]+$/, '');
}

function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!domain || !local) return '***';
  const l = local.length > 2 ? local[0] + '*'.repeat(local.length - 2) + local[local.length - 1] : '*'.repeat(local.length);
  return `${l}@${domain}`;
}

(async () => {
  let email = process.env.ADMIN_EMAIL;
  let password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    const [e, p] = await Promise.all([
      email ? Promise.resolve(email) : secretVersionValue('steavpn-admin-bootstrap-email').catch(() => ''),
      password ? Promise.resolve(password) : secretVersionValue('steavpn-admin-bootstrap-password').catch(() => ''),
    ]);
    email = email || e; password = password || p;
  }
  if (!email || !password) throw new Error('ADMIN_EMAIL/ADMIN_PASSWORD missing');
  const cookies = [];
  function dedupe() {
    const m = new Map();
    for (const c of cookies) { const i = c.indexOf('='); if (i<1) continue; m.set(c.slice(0,i), c); }
    cookies.length = 0; for (const c of m.values()) cookies.push(c);
  }
  async function call(method, rel, body) {
    const r = await httpsJson({ method, url: MASTER_URL + rel, body, cookies });
    for (const c of r.setCookie || []) cookies.push(c.split(';')[0]);
    dedupe();
    return r;
  }
  const login = await call('POST', '/api/auth/admin/login', { email, password });
  if (login.statusCode !== 200) {
    console.error('login HTTP', login.statusCode, JSON.stringify(login.body || login.raw).slice(0, 300));
    process.exit(2);
  }
  console.log(`${TAG_PREFIX} Admin logged in: ${maskEmail(email)}`);

  // --- Step A: inspect current pending queue (legacy Phase 1 rows) ---
  const pendingQ = await call('GET', '/api/admin/provisioning?status=pending&limit=200');
  if (pendingQ.statusCode !== 200) throw new Error('list pending failed HTTP ' + pendingQ.statusCode);
  const rows = Array.isArray(pendingQ.body?.jobs) ? pendingQ.body.jobs : (Array.isArray(pendingQ.body) ? pendingQ.body : []);
  console.log(`${TAG_PREFIX} Current provisioning queue rows:  ${rows.length}`);
  for (const l of rows.slice(0, 20)) {
    console.log(`   - job id=${l.id} type=${l.job_type || l.jobType} status=${l.status} user=${l.user_id} sub=${l.subscription_id} dev=${l.device_id} createdAt=${l.created_at || '(unknown)'}`);
  }
  if (rows.length > 20) console.log(`   ... +${rows.length - 20} more rows`);

  // --- Step B: lock-legacy (actual lock — production call, dryRun:false explicitly since owner instructed to lock before install)
  const lockResp = await call('POST', '/api/admin/provisioning/lock-legacy', { dryRun: false });
  console.log(`${TAG_PREFIX} Lock legacy rows: HTTP ${lockResp.statusCode} ${JSON.stringify(lockResp.body || {})}`);
  if (lockResp.statusCode !== 200 || !lockResp.body?.ok) throw new Error('lock-legacy failed');

  // --- Step C: seed a dedicated PHASE2-ACCEPT dry-run job targeted to USA-01
  const seed = await call('POST', '/api/admin/provisioning/seed-dryrun', { nodeCode: 'USA-01' });
  if (seed.statusCode !== 200 || !seed.body?.ok) throw new Error('seed-dryrun HTTP ' + seed.statusCode + ' ' + JSON.stringify(seed.body || {}).slice(0, 400));
  const jobId = seed.body.provisioningJobId;
  console.log(`\n${TAG_PREFIX} DEDICATED DRY-RUN JOB ID=${jobId}\n`);

  console.log(`${TAG_PREFIX} Summary:`);
  console.log(`  Legacy rows locked to node_code_assignment = '__LEGACY__':      ${lockResp.body.lockedCount}`);
  console.log(`  Dedicated Phase2-ACCEPT dry-run provisioning job id:           ${jobId}`);
  console.log(`  Target node code:                                               ${seed.body.nodeCode}`);
  console.log(`  Target node id:                                                 ${seed.body.nodeId}`);
  console.log(`  Test customer id:                                               ${seed.body.userId}  (${maskEmail(seed.body.testEmail)})`);
  console.log(`  Test subscription id:                                           ${seed.body.subscriptionId}`);
  console.log(`  Test device id:                                                 ${seed.body.deviceId}`);
  console.log(`  Test order id:                                                  ${seed.body.orderId}`);
  console.log(`  Expected first agent claim:                                     job id = ${jobId} (ONLY this one)   `);
  console.log(`  Expected agent completes as dry-run without touching wg-easy.`);
})().catch(e => {
  console.error(`${TAG_PREFIX} FAIL:`, e?.message || String(e));
  process.exit(1);
});

