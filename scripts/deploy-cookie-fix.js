#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { api, getAccessToken, PROJECT, REGION } = require('./gcp');

const SERVICE = 'stea-master-api';
const AR_REPO = 'containers';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let IMAGE = process.env.STEA_IMAGE || '';

async function runV2(method, suffix, body) {
  const token = await getAccessToken();
  const host = `${REGION}-run.googleapis.com`;
  const fullPath = `/v2/projects/${PROJECT}/locations/${REGION}${suffix.startsWith('/') ? '' : '/'}${suffix}`;
  const https = require('node:https');
  return new Promise((resolve, reject) => {
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    let data = '';
    const req = https.request({ method, hostname: host, path: fullPath, headers, timeout: 90000 }, (res) => {
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try { resolve({ statusCode: res.statusCode, body: data ? JSON.parse(data) : {} }); }
        catch (_) { resolve({ statusCode: res.statusCode, body: { raw: data } }); }
      });
    });
    req.on('error', reject);
    req.setTimeout(90000, () => req.destroy(new Error('runV2 timeout')));
    if (body) {
      const b = JSON.stringify(body);
      req.setHeader('Content-Type', 'application/json');
      req.setHeader('Content-Length', Buffer.byteLength(b));
      req.write(b);
    }
    req.end();
  });
}

let _PNUM = null;
async function projectNumber() {
  if (_PNUM) return _PNUM;
  const r = await api('GET', 'cloudresourcemanager', `/v1/projects/${PROJECT}`, null);
  if (r.statusCode !== 200 || !r.body?.projectNumber) throw new Error('cloudresourcemanager project fetch failed HTTP ' + r.statusCode);
  _PNUM = String(r.body.projectNumber);
  return _PNUM;
}

async function knV1(method, apiRoot, kind, relPath, body) {
  const prefix = apiRoot ? `/apis/${apiRoot}` : '/api/v1';
  const ns = `namespaces/${await projectNumber()}`;
  const full = `${prefix}/${ns}/${kind}${relPath.startsWith('/') ? relPath : '/' + (relPath || '')}`;
  return api(method, `${REGION}-run`, full, body);
}

async function uploadGcsObject(bucket, object, filePath, contentType) {
  const data = fs.readFileSync(filePath);
  const boundary = 'end_of_upload_part_000';
  const meta = JSON.stringify({ name: object, contentType });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const token = await getAccessToken();
  const https = require('node:https');
  return new Promise((resolve, reject) => {
    const req = https.request({
      method: 'POST',
      host: 'storage.googleapis.com',
      path: `/upload/storage/v1/b/${bucket}/o?uploadType=multipart&name=${encodeURIComponent(object)}`,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': body.length,
      },
      timeout: 180_000,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const s = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 400) reject(new Error(`GCS upload HTTP ${res.statusCode} ${s.slice(0, 300)}`));
        else resolve(JSON.parse(s));
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function ensureStorageBucket(name, location) {
  const get = await api('GET', 'storage', `/storage/v1/b/${name}`, null);
  if (get.statusCode === 200) return;
  const create = await api('POST', 'storage', `/storage/v1/b?project=${PROJECT}`, { name, location, storageClass: 'STANDARD' });
  if (create.statusCode >= 400 && create.statusCode !== 409) {
    throw new Error(`bucket create HTTP ${create.statusCode} ` + JSON.stringify(create.body).slice(0, 400));
  }
}

async function rebuildImage() {
  if (IMAGE) { console.log('\n=== 0. Using STEA_IMAGE override:', IMAGE, '==='); return; }
  console.log('\n=== 0. Rebuild Master API image (cookie rename __session) ===');
  const tag = 'rev_' + Date.now();
  const imageName = `${REGION}-docker.pkg.dev/${PROJECT}/${AR_REPO}/${SERVICE}`;
  const latestTag = `${imageName}:latest`;
  const revTag = `${imageName}:${tag}`;

  await ensureStorageBucket(`${PROJECT}-cloudbuild-source`, REGION);
  const tarPath = path.join(os.tmpdir(), `stea-src-${Date.now()}.tar.gz`);
  const root = path.resolve(__dirname, '..');
  const tar = spawnSync('tar', [
    '--exclude=.git', '--exclude=node_modules', '--exclude=out', '--exclude=.next',
    '--exclude=.env', '--exclude=*.log',
    '--exclude=._*', '--exclude=.DS_Store', '--exclude=._.DS_Store', '--exclude=__MACOSX',
    '-czf', tarPath, '-C', root, '.',
  ], { stdio: 'pipe' });
  if (tar.status !== 0) throw new Error('tar failed: ' + (tar.stderr || '').toString().slice(0, 400));
  console.log('  tarball:', Math.round(fs.statSync(tarPath).size / 1024), 'KB');
  const objName = `src/${SERVICE}-cookie-fix-${Date.now()}.tar.gz`;
  await uploadGcsObject(`${PROJECT}-cloudbuild-source`, objName, tarPath, 'application/gzip');
  console.log('  uploaded gs://' + `${PROJECT}-cloudbuild-source/${objName}`);

  const buildBody = {
    source: { storageSource: { bucket: `${PROJECT}-cloudbuild-source`, object: objName } },
    steps: [{
      name: 'gcr.io/cloud-builders/docker',
      args: ['build', '--platform', 'linux/amd64', '-t', latestTag, '-t', revTag, '-f', 'services/master-api/Dockerfile', '.'],
    }],
    images: [latestTag, revTag],
    options: { logging: 'LEGACY' },
    timeout: '1200s',
  };
  console.log('  submitting Cloud Build...');
  const cb = await api('POST', 'cloudbuild', `/v1/projects/${PROJECT}/builds`, buildBody);
  if (cb.statusCode >= 400) throw new Error('Cloud Build submit HTTP ' + cb.statusCode + ' ' + JSON.stringify(cb.body).slice(0, 500));
  const opId = cb.body?.name?.split('/').pop();
  const t0 = Date.now();
  while (Date.now() - t0 < 30 * 60 * 1000) {
    const r = await api('GET', 'cloudbuild', `/v1/projects/${PROJECT}/locations/global/operations/${opId}`, null);
    if (r.statusCode === 200 && r.body?.done === true) {
      if (r.body?.error) throw new Error('build error: ' + JSON.stringify(r.body.error));
      break;
    }
    process.stdout.write('.');
    await sleep(5000);
  }
  IMAGE = revTag;
  console.log('\n  IMAGE:', IMAGE);
  try { fs.rmSync(tarPath, { force: true }); } catch (_) {}
}

async function defaultComputeSA() {
  const num = await (async () => {
    const r = await api('GET', 'cloudresourcemanager', `/v1/projects/${PROJECT}`, null);
    return r.body?.projectNumber || null;
  })();
  return num ? `${num}-compute@developer.gserviceaccount.com` : undefined;
}

async function grantSecretAccessor(secretName, member) {
  const get = await api('GET', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${secretName}:getIamPolicy`, null);
  const policy = get.body || {};
  policy.version = policy.version || 1;
  policy.bindings = policy.bindings || [];
  let changed = false;
  let roleBinding = policy.bindings.find((b) => b.role === 'roles/secretmanager.secretAccessor');
  if (!roleBinding) { roleBinding = { role: 'roles/secretmanager.secretAccessor', members: [] }; policy.bindings.push(roleBinding); changed = true; }
  if (!roleBinding.members.includes(member)) { roleBinding.members.push(member); changed = true; }
  if (!changed) return;
  await api('POST', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${secretName}:setIamPolicy`, { policy });
}

async function stripBootstrapEnv() {
  console.log('\n=== 1. Roll service onto new image + keep secretKeyRef env ===');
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
      .filter((e) => e.name !== 'ADMIN_BOOTSTRAP_EMAIL' && e.name !== 'ADMIN_BOOTSTRAP_PASSWORD')
      .filter((e) => e.name !== 'AUTH_COOKIE_NAME')
      .map((e) => SECRET_ENV_MAP[e.name] && !e.valueFrom
        ? { name: e.name, valueFrom: secretRef(SECRET_ENV_MAP[e.name]) }
        : e);
    // Firebase Hosting only forwards the specially named __session cookie.
    c.env.push({ name: 'AUTH_COOKIE_NAME', value: '__session' });
    if (JSON.stringify(c.env) !== before) changed = true;
    if (IMAGE && c.image !== IMAGE) { c.image = IMAGE; changed = true; }
  }
  if (!changed) { console.log('  nothing changed'); return; }

  // Knative PUT requires metadata only {name, namespace, resourceVersion} + no status
  delete svc.status;
  const rv = svc.metadata.resourceVersion;
  svc.metadata = { name: svc.metadata.name, namespace: svc.metadata.namespace, resourceVersion: rv };
  svc.spec.template.metadata = svc.spec.template.metadata || {};
  svc.spec.template.metadata.annotations = svc.spec.template.metadata.annotations || {};
  svc.spec.template.metadata.annotations['client.knative.dev/user-image'] = IMAGE;

  const put = await knV1('PUT', 'serving.knative.dev/v1', 'services', `/${SERVICE}`, svc);
  if (put.statusCode >= 400) throw new Error('service update HTTP ' + put.statusCode + ' ' + JSON.stringify(put.body).slice(0, 500));
  console.log('  service updated; waiting for Ready...');
  const t0 = Date.now();
  while (Date.now() - t0 < 10 * 60 * 1000) {
    const s = await knV1('GET', 'serving.knative.dev/v1', 'services', `/${SERVICE}`);
    const conds = s.body?.status?.conditions || [];
    const ready = conds.find((c) => c.type === 'Ready');
    const routes = conds.find((c) => c.type === 'RoutesReady');
    const cfg = conds.find((c) => c.type === 'ConfigurationsReady');
    const latest = s.body?.status?.latestReadyRevisionName;
    console.log('   latestReady=' + latest + ' Ready=' + ready?.status + ' RoutesReady=' + routes?.status + ' ConfigReady=' + cfg?.status + ' ' + String(ready?.message || '').slice(0, 160));
    if (ready?.status === 'True' && routes?.status === 'True' && cfg?.status === 'True') { console.log('  Ready=True'); return; }
    await sleep(3500);
  }
  throw new Error('service did not become Ready after update');
}

async function verifyHealth() {
  console.log('\n=== 2. GET /api/health on Cloud Run URL ===');
  const svc = await runV2('GET', `/services/${SERVICE}`);
  const url = svc.body?.uri;
  if (!url) throw new Error('service has no URI — got: ' + JSON.stringify(svc.body).slice(0, 400));
  console.log('  URL:', url);
  const https = require('node:https');
  for (let i = 0; i < 15; i++) {
    try {
      const out = await new Promise((resolve, reject) => {
        const u = new URL(url + '/api/health');
        const req = https.request({ method: 'GET', hostname: u.hostname, path: u.pathname, timeout: 20000 }, (res) => {
          let b = '';
          res.on('data', (c) => (b += c));
          res.on('end', () => resolve({ s: res.statusCode, b }));
        });
        req.on('error', reject);
        req.end();
      });
      console.log('  HTTP', out.s, out.b.slice(0, 200));
      if (out.s === 200 && /"database"\s*:\s*"connected"/.test(out.b)) return url;
    } catch (_) {}
    await sleep(5000);
  }
  throw new Error('/api/health did not return database=connected');
}

(async () => {
  await rebuildImage();
  await stripBootstrapEnv();
  const url = await verifyHealth();
  console.log('\n✅ Cookie rename (__session) deployed — service URL:', url);
})().catch((e) => {
  console.error('\nDEPLOY FAILED:', e && e.message ? e.message : e);
  console.error((e && e.stack ? e.stack.split('\n').slice(0, 5).join('\n') : ''));
  process.exit(1);
});
