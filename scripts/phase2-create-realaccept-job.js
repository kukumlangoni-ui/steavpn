#!/usr/bin/env node
'use strict';
/**
 * Phase 2: audit + create ONE disposable REAL-ACCEPT provisioning job for USA-01.
 *
 * NO wg-easy call. NO node agent restart. NO peer changes.
 */
const https = require('node:https');
const { api: gcpApi, PROJECT } = require('./gcp.js');

const MASTER_URL = (process.env.MASTER_URL || 'https://stea-master-api-2c5qgachpa-uc.a.run.app').replace(/\/$/, '');
const TAG_PREFIX = '[PHASE2-REAL-ACCEPT]';
const TARGET_NODE_CODE = 'USA-01';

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

function printJobs(jobs, title) {
  console.log(`${TAG_PREFIX} ${title}: ${jobs.length}`);
  for (const j of jobs.slice(0, 50)) {
    console.log(
      `   - job id=${j.id} type=${j.job_type || j.jobType || '?'} status=${j.status} ` +
      `dry_run=${j.dry_run ?? 'NULL'} ` +
      `nca=${j.node_code_assignment ?? 'NULL'} ` +
      `user=${j.user_id} sub=${j.subscription_id} dev=${j.device_id ?? 'null'} ` +
      `cA=${String(j.created_at || '').slice(0, 19)}`,
    );
  }
  if (jobs.length > 50) console.log(`   ... +${jobs.length - 50} more`);
}

(async function main() {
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
    for (const c of cookies) { const i = c.indexOf('='); if (i < 1) continue; m.set(c.slice(0, i), c); }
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

  // ========== 2. AUDIT FULL PROVISIONING QUEUE ==========
  const listResp = await call('GET', '/api/admin/provisioning?limit=500');
  if (listResp.statusCode !== 200 || !Array.isArray(listResp.body)) {
    throw new Error(`list provisioning HTTP ${listResp.statusCode} ${JSON.stringify(listResp.body || {}).slice(0, 300)}`);
  }
  const allJobs = listResp.body;
  printJobs(allJobs, `All provisioning jobs total=${allJobs.length}`);

  const byId = Object.fromEntries(allJobs.map(j => [Number(j.id), j]));
  const j1 = byId[1];
  const j2 = byId[2];
  const j3 = byId[3];
  console.log(`${TAG_PREFIX} Audit job #1: nca=${j1?.node_code_assignment ?? 'MISSING'} status=${j1?.status ?? 'MISSING'}`);
  console.log(`${TAG_PREFIX} Audit job #2: nca=${j2?.node_code_assignment ?? 'MISSING'} status=${j2?.status ?? 'MISSING'}`);
  console.log(`${TAG_PREFIX} Audit job #3: nca=${j3?.node_code_assignment ?? 'MISSING'} status=${j3?.status ?? 'MISSING'} dry_run=${j3?.dry_run ?? 'NULL'}`);

  if (!j1 || String(j1.node_code_assignment) !== '__LEGACY__') {
    console.error(`${TAG_PREFIX} FATAL: job #1 not locked to __LEGACY__ (actual: ${JSON.stringify(j1?.node_code_assignment ?? null)}) → refuse.`);
    process.exit(1);
  }
  if (!j2 || String(j2.node_code_assignment) !== '__LEGACY__') {
    console.error(`${TAG_PREFIX} FATAL: job #2 not locked to __LEGACY__ (actual: ${JSON.stringify(j2?.node_code_assignment ?? null)}) → refuse.`);
    process.exit(1);
  }
  if (!j3) {
    console.error(`${TAG_PREFIX} WARNING: job #3 missing — expected completed dry-run job. Continuing (not fatal).`);
  } else if (j3.status === 'pending' || j3.status === 'processing') {
    console.error(`${TAG_PREFIX} FATAL: job #3 still pending/processing → abort so owner can investigate.`);
    process.exit(1);
  }

  // ========== COUNT CLAIMABLE FOR USA-01 BEFORE SEED ==========
  const ACTIVE_STATUSES = new Set(['pending', 'processing']);
  function isClaimableForUSA01(j) {
    if (!ACTIVE_STATUSES.has(String(j.status || ''))) return false;
    const nca = j.node_code_assignment == null ? null : String(j.node_code_assignment);
    if (nca === '__LEGACY__') return false;
    return (nca === null || nca === TARGET_NODE_CODE);
  }
  const claimableBefore = allJobs.filter(isClaimableForUSA01);
  printJobs(claimableBefore, `CLAIMABLE for ${TARGET_NODE_CODE} BEFORE seeding`);
  if (claimableBefore.length !== 0) {
    console.error(`${TAG_PREFIX} FATAL: claimable count = ${claimableBefore.length}, expected 0 BEFORE creating the new real job. Abort.`);
    process.exit(1);
  }
  console.log(`${TAG_PREFIX} claimable count = 0  ✅  safe to seed exactly 1 new job.`);

  // ========== 3. RE-LOCK LEGACY ==========
  const lockResp = await call('POST', '/api/admin/provisioning/lock-legacy', { dryRun: false });
  console.log(`${TAG_PREFIX} Re-lock legacy: HTTP ${lockResp.statusCode} ${JSON.stringify(lockResp.body || {}).slice(0, 300)}`);
  if (lockResp.statusCode !== 200 || !lockResp.body?.ok) throw new Error('lock-legacy failed');

  // ========== 4. SEED EXACTLY ONE REAL ACCEPTANCE JOB ==========
  const seed = await call('POST', '/api/admin/provisioning/seed-realaccept', { nodeCode: TARGET_NODE_CODE });
  console.log(`${TAG_PREFIX} Seed REAL-ACCEPT endpoint: HTTP ${seed.statusCode} ${JSON.stringify(seed.body || {}).slice(0, 600)}`);
  if (seed.statusCode !== 200 || !seed.body?.ok) {
    console.error(`${TAG_PREFIX} FAIL — could not seed real job.`);
    process.exit(1);
  }
  const b = seed.body;
  const newJobId = Number(b.provisioningJobId);
  const newSubId = Number(b.subscriptionId);
  const newDevId = Number(b.deviceId);
  const newOrderId = Number(b.orderId);
  const newUserId = Number(b.userId);
  const nodeCode = String(b.nodeCode || TARGET_NODE_CODE);
  const nodeId = Number(b.nodeId || 1);

  // ========== 5. RE-LIST & REPORT FINAL STATE ==========
  const list2 = await call('GET', '/api/admin/provisioning?limit=500');
  const all2 = Array.isArray(list2.body) ? list2.body : [];
  const claimableAfter = all2.filter(isClaimableForUSA01);

  const j1a = all2.find(j => Number(j.id) === 1);
  const j2a = all2.find(j => Number(j.id) === 2);
  const j3a = all2.find(j => Number(j.id) === 3);
  const newJob = all2.find(j => Number(j.id) === newJobId) || null;
  const dryRunFlag = (newJob && 'dry_run' in newJob) ? Number(newJob.dry_run) : null;

  console.log('');
  console.log(`${TAG_PREFIX} ============= FINAL REPORT ============`);
  console.log(`${TAG_PREFIX} new job ID:              ${newJobId}`);
  console.log(`${TAG_PREFIX} job type:                 ${newJob ? newJob.job_type : 'provision_subscription'}`);
  console.log(`${TAG_PREFIX} subscription ID:          ${newSubId}`);
  console.log(`${TAG_PREFIX} device ID:                ${newDevId}`);
  console.log(`${TAG_PREFIX} target node code:         ${nodeCode}`);
  console.log(`${TAG_PREFIX} target node id:           ${nodeId}`);
  console.log(`${TAG_PREFIX} job status:               ${newJob ? newJob.status : 'pending'}`);
  console.log(`${TAG_PREFIX} dry_run DB/job flag:      ${dryRunFlag === null ? 'unknown' : dryRunFlag}   (0 = REAL / not dry-run)`);
  console.log(`${TAG_PREFIX} claimable for ${TARGET_NODE_CODE}:  ${claimableAfter.length}   (must be EXACTLY 1 → the new job)`);
  console.log(`${TAG_PREFIX} user id / order id:       ${newUserId}  /  ${newOrderId}`);
  console.log('');
  printJobs(claimableAfter, `Claimable pending/processing jobs for ${TARGET_NODE_CODE}`);
  console.log('');
  console.log(`${TAG_PREFIX} CONFIRMATIONS:`);
  console.log(`${TAG_PREFIX}   jobs 1 & 2 blocked?  j1.nca=${JSON.stringify(j1a?.node_code_assignment ?? null)}  j2.nca=${JSON.stringify(j2a?.node_code_assignment ?? null)}`);
  console.log(`${TAG_PREFIX}   job 3 completed?      status=${JSON.stringify(j3a?.status ?? null)}  dry_run=${JSON.stringify(j3a?.dry_run ?? null)}`);
  console.log('');
  console.log(`${TAG_PREFIX} EXACT NEXT ACCEPTANCE-TEST STEPS (run ONLY after OWNER EXPLICIT approval):`);
  console.log(`${TAG_PREFIX}   R-1. On VM: change /etc/stea/node-agent.env  STEA_DRY_RUN=false   (sudo.ws sed / vim)`);
  console.log(`${TAG_PREFIX}   R-2. sudo.ws systemctl restart stea-node-agent`);
  console.log(`${TAG_PREFIX}   R-3. Agent claims job id=${newJobId} (provision_subscription) → talks to wg-easy http://127.0.0.1:51821 → creates 1 NEW real WireGuard peer for device id=${newDevId}`);
  console.log(`${TAG_PREFIX}   R-4. Owner inspects: sudo.ws docker exec wg-easy wg show peers  → peer count was EXACTLY 3 → becomes EXACTLY 4. STEA-Test-01 peer + 2 original peers unchanged.`);
  console.log(`${TAG_PREFIX}   R-5. Admin verifies provisioning_job id=${newJobId} → status=completed; provisioning_job_results.success row present; provisioning_jobs dry_run flag unchanged from ${dryRunFlag}.`);
  console.log(`${TAG_PREFIX}   R-6. Confirm jobs 1/2 still untouched (nca='__LEGACY__'); job 3 still completed. NO historical peer rows modified.`);
  console.log(`${TAG_PREFIX}   R-7. (Revoke phase) Owner revokes device id=${newDevId} via Admin Console or POST /api/admin/devices/${newDevId}/revoke → node agent executes revoke/delete peer → wg peer count returns to EXACTLY 3.`);
  console.log(`${TAG_PREFIX}   R-8. Final QA:  post-revoke peer count = EXACTLY 3  (STEA-Test-01 intact); 1/2 still blocked; job 3 still complete; newly created real job id=${newJobId} + its revoke follow-up job(s) complete.`);
  console.log('');
  console.log(`${TAG_PREFIX} DO NOT EXECUTE R-1..R-8 UNTIL OWNER EXPLICITLY APPROVES.`);
})().catch(e => {
  console.error(TAG_PREFIX, 'FATAL:', e?.code || '', e?.message || String(e));
  process.exit(1);
});
