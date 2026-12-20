#!/usr/bin/env node
'use strict';
/**
 * Resume step07-recover from steps 6+7 only:
 *   6. stripBootstrapEnv — roll service onto IMAGE and replace plain env with secretKeyRef
 *   7. verifyHealth     — confirm /api/health returns database=connected
 *
 * Usage: STEA_IMAGE=<image-tag> node scripts/resume-step07-steps6-7.js
 */
const { api, PROJECT, REGION } = require('./gcp');

const SERVICE = 'stea-master-api';
const IMAGE = process.env.STEA_IMAGE || '';

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// Copy minimal helpers exactly as in step07-recover.js
async function runV2(method, suffix, body) {
  const path = `/v2/projects/${PROJECT}/locations/${REGION}${suffix.startsWith('/') ? '' : '/'}${suffix}`;
  return api(method, `${REGION}-run`, path, body);
}

async function _projectNumber() {
  const r = await api('GET', 'cloudresourcemanager', `/v1/projects/${PROJECT}`, null);
  if (r.statusCode !== 200) throw new Error('project fetch HTTP ' + r.statusCode);
  if (!r.body?.projectNumber) throw new Error('projectNumber missing in response');
  return String(r.body.projectNumber);
}

// Copy the knV1 / helpers using inline code from step07-recover.js so it stays consistent
async function defaultComputeSA() {
  const p = await api('GET', 'cloudresourcemanager', `/v1/projects/${PROJECT}`, null);
  if (p.statusCode !== 200) throw new Error('project fetch HTTP ' + p.statusCode);
  return `${p.body.projectNumber}-compute@developer.gserviceaccount.com`;
}

async function grantSecretAccessor(secretName, member) {
  const get = await api('POST', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${secretName}:getIamPolicy`, { options: { requestedPolicyVersion: 3 } });
  const policy = (get.statusCode === 200) ? get.body : { version: 3, bindings: [] };
  let b = (policy.bindings || []).find(x => x.role === 'roles/secretmanager.secretAccessor');
  if (!b) { b = { role: 'roles/secretmanager.secretAccessor', members: [] }; policy.bindings.push(b); }
  if (!b.members.includes(member)) b.members.push(member);
  const set = await api('POST', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${secretName}:setIamPolicy`, { policy });
  if (set.statusCode !== 200) throw new Error(`secret ${secretName} setIamPolicy HTTP ${set.statusCode}`);
}

let PNUM = '';
async function numericProject() {
  if (PNUM) return PNUM;
  const r = await api('GET', 'cloudresourcemanager', `/v1/projects/${PROJECT}`, null);
  if (r.statusCode !== 200) throw new Error('project fetch HTTP ' + r.statusCode);
  if (!r.body?.projectNumber) throw new Error('projectNumber missing in response');
  PNUM = String(r.body.projectNumber);
  return PNUM;
}

async function knV1(method, apiRoot, kind, relPath, body) {
  const pnum = await numericProject();
  const pathStr = `/apis/${apiRoot}/namespaces/${pnum}/${kind}${relPath.startsWith('/') ? relPath : '/' + relPath}`;
  return api(method, `${REGION}-run`, pathStr, body);
}

async function stripBootstrapEnv() {
  console.log('\n=== 6. Update service env: remove ADMIN_BOOTSTRAP_*, use Secret Manager refs, roll image ===');
  const get = await knV1('GET', 'serving.knative.dev/v1', 'services', `/${SERVICE}`);
  if (get.statusCode !== 200) throw new Error('service fetch HTTP ' + get.statusCode);
  const svc = get.body;
  const svcSA = svc.spec?.template?.spec?.serviceAccountName || await defaultComputeSA();
  const svcMember = svcSA.startsWith('serviceAccount:') ? svcSA : `serviceAccount:${svcSA}`;
  for (const s of ['steavpn-db-password', 'steavpn-auth-secret', 'steavpn-session-secret']) {
    await grantSecretAccessor(s, svcMember);
  }
  const secretRef = (secret) => ({ secretKeyRef: { key: 'latest', name: secret } });
  const SECRET_ENV_MAP = {
    DB_PASSWORD: 'steavpn-db-password',
    AUTH_SECRET: 'steavpn-auth-secret',
    SESSION_SECRET: 'steavpn-session-secret',
  };
  let changed = false;
  for (const c of svc.spec.template.spec.containers || []) {
    const before = JSON.stringify(c.env || []);
    c.env = (c.env || [])
      .filter(e => e.name !== 'ADMIN_BOOTSTRAP_EMAIL' && e.name !== 'ADMIN_BOOTSTRAP_PASSWORD')
      .map(e => SECRET_ENV_MAP[e.name] && !e.valueFrom
        ? { name: e.name, valueFrom: secretRef(SECRET_ENV_MAP[e.name]) }
        : e);
    if (JSON.stringify(c.env) !== before) changed = true;
    if (IMAGE && c.image !== IMAGE) { c.image = IMAGE; changed = true; }
  }
  if (!changed) { console.log('  already clean'); return; }
  const put = await knV1('PUT', 'serving.knative.dev/v1', 'services', `/${SERVICE}`, svc);
  if (put.statusCode >= 400) throw new Error('service strip HTTP ' + put.statusCode + ' ' + JSON.stringify(put.body).slice(0, 400));
  console.log('  service updated; waiting for Ready...');
  const t0 = Date.now();
  while (Date.now() - t0 < 10 * 60 * 1000) {
    const s = await knV1('GET', 'serving.knative.dev/v1', 'services', `/${SERVICE}`);
    const ready = (s.body?.status?.conditions || []).find(c => c.type === 'Ready');
    if (ready?.status === 'True') { console.log('  service Ready=True'); return; }
    process.stdout.write('.');
    await sleep(4000);
  }
  throw new Error('service did not become Ready after strip');
}

async function verifyHealth() {
  console.log('\n=== 7. GET /api/health on Cloud Run URL ===');
  const svc = await runV2('GET', `/services/${SERVICE}`);
  const url = svc.body?.uri;
  if (!url) throw new Error('service has no URI');
  console.log('  URL:', url);
  console.log('  latest image:', svc.body?.template?.containers?.[0]?.image);
  const https = require('node:https');
  for (let i = 0; i < 12; i++) {
    try {
      const out = await new Promise((resolve, reject) => {
        const u = new URL(url + '/api/health');
        const req = https.request({ method: 'GET', hostname: u.hostname, path: u.pathname, timeout: 20000 }, res => {
          let b = '';
          res.on('data', c => b += c);
          res.on('end', () => resolve({ s: res.statusCode, b }));
        });
        req.on('error', reject);
        req.setTimeout(20000, () => { req.destroy(new Error('timeout')); });
        req.end();
      });
      console.log('  attempt', i + 1, 'HTTP', out.s, '→', String(out.b || '').slice(0, 160));
      if (out.s === 200) {
        let json = null;
        try { json = JSON.parse(String(out.b || '{}')); } catch (_) { /* noop */ }
        if (json?.status === 'ok' && json?.database === 'connected') return url;
      }
    } catch (e) { console.log('  attempt', i + 1, 'ERR', e.message); }
    await sleep(5000);
  }
  throw new Error('/api/health did not return database=connected');
}

(async () => {
  if (!IMAGE) {
    // Attempt: use the latest rev_ tag known to exist in the last successful build printed in logs
    // Fallback: list AR tags? Use latest.
    console.log('STEA_IMAGE not set; will not change service image — only secret-ref cleaning.');
  } else {
    console.log('Using STEA_IMAGE:', IMAGE);
  }
  await stripBootstrapEnv();
  const url = await verifyHealth();
  console.log('\n✅ RESUMED RECOVERY COMPLETE — service URL:', url);
})().catch(e => { console.error('\nRESUME FAILED:', e.message || e); process.exit(1); });
