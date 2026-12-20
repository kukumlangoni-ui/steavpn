#!/usr/bin/env node
'use strict';
/**
 * STEP 0.7 RECOVERY — fix the broken migration job WITHOUT recreating infrastructure.
 *
 * Existing state (audited, kept as-is):
 *   - Cloud SQL instance steavpn-prod (MYSQL_8_0, db-f1-micro, private, no authorized networks)
 *   - Database `steavpn`, users root + steavpn_app
 *   - Artifact Registry repo `containers` + image stea-master-api:rev_1786803207440
 *   - Cloud Run service stea-master-api (Ready=True)
 *   - Cloud Run job stea-master-migrate (exists; its shell script was broken)
 *
 * What this script does:
 *   1. Ensure root password is known: set it via SQL Admin API using a fresh random
 *      value stored in Secret Manager secret `steavpn-root-db-password`.
 *   2. Ensure the admin bootstrap password satisfies the app password policy
 *      (>=12 chars, upper+lower+digit+symbol) — regenerate into Secret Manager if not.
 *   3. Grant roles/run.invoker to allUsers on service stea-master-api (fixes 403).
 *   4. Rewrite job stea-master-migrate: NO shell SQL, NO secret interpolation.
 *      Secrets arrive via Cloud Run secretKeyRef env vars; the job only runs:
 *        node scripts/production-db-bootstrap.js bootstrap   (root, grants)
 *        node scripts/migrate.js migrate                     (app user)
 *        node scripts/bootstrap-superadmin.js                (app user, env creds)
 *        node scripts/production-db-bootstrap.js verify      (safe SELECTs)
 *   5. Run the job, poll until completion, print execution status.
 *   6. Strip ADMIN_BOOTSTRAP_* env from the Cloud Run service revision.
 *   7. Verify GET /api/health returns status=ok database=connected.
 *
 * No secret value is ever printed.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { api, getAccessToken, PROJECT, REGION } = require('./gcp');

const SERVICE = 'stea-master-api';
const JOB = 'stea-master-migrate';
const AR_REPO = 'containers';
const CLOUD_SQL_CONN = 'steavpn:us-central1:steavpn-prod';

const sleep = ms => new Promise(r => setTimeout(r, ms));
let IMAGE = process.env.STEA_IMAGE || '';

async function runApi(method, p, body) {
  return api(method, `${REGION}-run`, p, body);
}

// Cloud Run v2 REST API (no gcp.js wrapper — avoids the broken namespace-style Serving API paths).
// Endpoint:  {REGION}-run.googleapis.com/v2/projects/{PROJECT}/locations/{REGION}/...
async function runV2(method, suffix, body) {
  const token = await getAccessToken();
  const host = `${REGION}-run.googleapis.com`;
  const path = `/v2/projects/${PROJECT}/locations/${REGION}${suffix.startsWith('/') ? '' : '/'}${suffix}`;
  const https = require('node:https');
  return new Promise((resolve, reject) => {
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    let data = '';
    if (body !== undefined) {
      data = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(data);
    }
    const req = https.request({ method, host, path, headers, timeout: 120_000 }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = text;
        try { if (text && /json/.test(res.headers['content-type'] || '')) json = JSON.parse(text); } catch (_) {}
        resolve({ statusCode: res.statusCode, body: json, raw: text });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function secretValue(name) {
  const r = await api('GET', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${name}/versions/latest:access`, null);
  if (r.statusCode !== 200) return null;
  const d = r.body?.payload?.data;
  return d ? Buffer.from(d, 'base64').toString('utf8') : null;
}

async function setSecretVersion(name, value) {
  const r = await api('POST', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${name}:addVersion`, {
    payload: { data: Buffer.from(value, 'utf8').toString('base64') },
  });
  if (r.statusCode !== 200) throw new Error(`addVersion ${name} HTTP ${r.statusCode}: ` + (r.body?.error?.message || ''));
}

async function ensureSecretExists(name) {
  const g = await api('GET', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${name}`, null);
  if (g.statusCode === 404) {
    const c = await api('POST', 'secretmanager', `/v1/projects/${PROJECT}/secrets?secretId=${name}`, {
      replication: { automatic: {} },
      labels: { app: 'steavpn', phase: '0_7' },
    });
    if (c.statusCode >= 300 && c.statusCode !== 409) throw new Error(`create secret ${name} HTTP ${c.statusCode}`);
  }
}

function policyOk(pw) {
  return typeof pw === 'string' && pw.length >= 12 && pw.length <= 128 &&
    /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw);
}

async function defaultComputeSA() {
  const p = await api('GET', 'cloudresourcemanager', `/v1/projects/${PROJECT}`, null);
  if (p.statusCode !== 200) throw new Error('project fetch HTTP ' + p.statusCode);
  return `${p.body.projectNumber}-compute@developer.gserviceaccount.com`;
}

async function grantSecretAccessor(secretName, member) {
  const get = await api('POST', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${secretName}:getIamPolicy`, { options: { requestedPolicyVersion: 3 } });
  let policy;
  if (get.statusCode === 200) policy = get.body;
  else if (get.statusCode === 404) policy = { version: 1, bindings: [], etag: '' };
  else throw new Error(`secret ${secretName} getIamPolicy HTTP ${get.statusCode}`);
  policy.version = policy.version || 1;
  policy.bindings = Array.isArray(policy.bindings) ? policy.bindings : [];
  let b = policy.bindings.find(x => x.role === 'roles/secretmanager.secretAccessor');
  if (!b) { b = { role: 'roles/secretmanager.secretAccessor', members: [] }; policy.bindings.push(b); }
  if (!b.members.includes(member)) b.members.push(member);
  const set = await api('POST', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${secretName}:setIamPolicy`, { policy });
  if (set.statusCode !== 200) throw new Error(`secret ${secretName} setIamPolicy HTTP ${set.statusCode}`);
}

// ---------- Step 0: rebuild image (existing AR repo; new tag; includes new bootstrap script) ----------
async function ensureStorageBucket(name, location) {
  const get = await api('GET', 'storage', `/storage/v1/b/${name}`, null);
  if (get.statusCode === 200) return;
  const create = await api('POST', 'storage', `/storage/v1/b?project=${PROJECT}`, {
    name, location, storageClass: 'STANDARD',
    iamConfiguration: { uniformBucketLevelAccess: { enabled: true } },
    labels: { app: 'steavpn' },
  });
  if (create.statusCode >= 400 && create.statusCode !== 409) {
    throw new Error('ensureStorageBucket HTTP ' + create.statusCode + ' ' + (create.body?.error?.message || ''));
  }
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
      method: 'POST', host: 'storage.googleapis.com',
      path: `/upload/storage/v1/b/${bucket}/o?uploadType=multipart&name=${encodeURIComponent(object)}`,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': body.length,
      },
      timeout: 120_000,
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const s = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 400) reject(new Error('GCS upload HTTP ' + res.statusCode + ' ' + s.slice(0, 300)));
        else resolve(JSON.parse(s));
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function rebuildImage() {
  if (IMAGE) { console.log('\n=== 0. Using STEA_IMAGE override:', IMAGE, '==='); return; }
  console.log('\n=== 0. Rebuild Master API image (same AR repo `containers`, new tag) ===');
  const tag = 'rev_' + Date.now();
  const imageName = `${REGION}-docker.pkg.dev/${PROJECT}/${AR_REPO}/${SERVICE}`;
  const latestTag = `${imageName}:latest`;
  const revTag = `${imageName}:${tag}`;

  await ensureStorageBucket(`${PROJECT}-cloudbuild-source`, REGION);
  const tarPath = path.join(os.tmpdir(), 'stea-src-recover.tar.gz');
  const root = path.resolve(__dirname, '..');
  const tar = spawnSync('tar', [
    '--exclude=.git', '--exclude=node_modules', '--exclude=out', '--exclude=.next',
    '--exclude=.env', '--exclude=*.log',
    // Exclude macOS AppleDouble resource forks and macOS FS metadata
    '--exclude=._*', '--exclude=.DS_Store', '--exclude=._.DS_Store',
    '--exclude=__MACOSX',
    '-czf', tarPath, '-C', root, '.',
  ], { stdio: 'pipe' });
  if (tar.status !== 0) throw new Error('tar failed: ' + tar.stderr.toString().slice(0, 300));
  console.log('  tarball:', Math.round(fs.statSync(tarPath).size / 1024), 'KB');
  const objName = `src/${SERVICE}-recover-${Date.now()}.tar.gz`;
  await uploadGcsObject(`${PROJECT}-cloudbuild-source`, objName, tarPath, 'application/gzip');
  console.log('  uploaded gs://' + `${PROJECT}-cloudbuild-source/${objName}`);

  const buildBody = {
    source: { storageSource: { bucket: `${PROJECT}-cloudbuild-source`, object: objName } },
    steps: [{
      name: 'gcr.io/cloud-builders/docker',
      args: ['build', '--platform', 'linux/amd64', '-t', latestTag, '-t', revTag,
             '-f', 'services/master-api/Dockerfile', '.'],
    }],
    images: [latestTag, revTag],
    options: { logging: 'LEGACY' },
    timeout: '1200s',
  };
  console.log('  submitting Cloud Build...');
  const cb = await api('POST', 'cloudbuild', `/v1/projects/${PROJECT}/builds`, buildBody);
  if (cb.statusCode >= 400) throw new Error('Cloud Build submit HTTP ' + cb.statusCode + ' ' + JSON.stringify(cb.body).slice(0, 400));
  const opId = cb.body?.name?.split('/').pop();
  const t0 = Date.now();
  while (Date.now() - t0 < 25 * 60 * 1000) {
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
}

// ---------- Step 1: root password ----------
async function ensureRootPassword() {
  console.log('\n=== 1. Root DB password (Secret Manager + SQL Admin API) ===');
  await ensureSecretExists('steavpn-root-db-password');
  let rootPw = await secretValue('steavpn-root-db-password');
  if (!rootPw) {
    console.log('  no root password secret yet — generating + setting via SQL Admin API');
    rootPw = crypto.randomBytes(32).toString('base64url');
    // SQL Admin v1: POST /users is idempotent for upsert-style password updates
    // (returns 200 with operationType=CREATE_USER even when user exists)
    const r = await api('POST', 'sqladmin', `/v1/projects/${PROJECT}/instances/steavpn-prod/users`, {
      name: 'root', host: '%', password: rootPw,
    });
    if (r.statusCode >= 400) throw new Error('set root password HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 300));
    const opId = r.body?.name?.split('/').pop();
    const t0 = Date.now();
    while (Date.now() - t0 < 5 * 60 * 1000) {
      const p = await api('GET', 'sqladmin', `/v1/projects/${PROJECT}/operations/${opId}`, null);
      if (p.body?.status === 'DONE') {
        if (p.body?.error) throw new Error('root pw op error: ' + JSON.stringify(p.body.error));
        break;
      }
      process.stdout.write('.');
      await sleep(3000);
    }
    console.log(' root password set');
    await setSecretVersion('steavpn-root-db-password', rootPw);
    console.log('  stored in Secret Manager (value not printed)');
  } else {
    console.log('  root password secret exists — reusing (value not printed)');
  }
}

// ---------- Step 2: bootstrap password policy ----------
async function ensureBootstrapPassword() {
  console.log('\n=== 2. Admin bootstrap password policy check ===');
  const pw = await secretValue('steavpn-admin-bootstrap-password');
  if (pw && policyOk(pw)) {
    console.log('  existing bootstrap password satisfies policy');
    return;
  }
  console.log('  regenerating bootstrap password to satisfy policy (stored in Secret Manager only)');
  // base64url is [A-Za-z0-9_-]; guarantee all four classes deterministically.
  let npw = crypto.randomBytes(24).toString('base64url');
  npw = npw.slice(0, 20) + 'A1a!';
  await setSecretVersion('steavpn-admin-bootstrap-password', npw);
  console.log('  new bootstrap password stored (value not printed)');
}

// ---------- helpers: resolve PROJECT to numeric namespace for knative v1 APIs ----------
let PNUM_CACHE;
async function projectNumber() {
  if (PNUM_CACHE) return PNUM_CACHE;
  const r = await api('GET', 'cloudresourcemanager', `/v1/projects/${PROJECT}`, null);
  if (r.statusCode !== 200) throw new Error('project fetch HTTP ' + r.statusCode);
  if (!r.body?.projectNumber) throw new Error('projectNumber missing in response');
  PNUM_CACHE = String(r.body.projectNumber);
  return PNUM_CACHE;
}

// Cloud Run v1 (knative Serving/Job) always uses NUMERIC namespace (project number), not project ID.
// method: 'GET' | 'POST' | 'PUT'
// apiRoot: 'serving.knative.dev/v1' or 'run.googleapis.com/v1'
// kind:    'services' or 'jobs'
// relPath: e.g. '/stea-master-api', '/', '/stea-master-migrate:run'
async function knV1(method, apiRoot, kind, relPath, body) {
  const ns = await projectNumber();
  const path = `/apis/${apiRoot}/namespaces/${ns}/${kind}${relPath.startsWith('/') ? relPath : '/' + relPath}`;
  return api(method, `${REGION}-run`, path, body);
}

// ---------- Step 3: public invoker ----------
async function grantInvoker() {
  console.log('\n=== 3. Grant roles/run.invoker to allUsers on', SERVICE, '===');
  // Cloud Run v2 setIamPolicy is reliable (Serving v1 getIamPolicy returns 404).
  const set = await runV2('POST', `/services/${SERVICE}:setIamPolicy`, {
    policy: { bindings: [{ role: 'roles/run.invoker', members: ['allUsers'] }] },
  });
  if (set.statusCode >= 400) throw new Error('setIamPolicy HTTP ' + set.statusCode + ' ' + JSON.stringify(set.body).slice(0, 300));
  const bindings = (set.body?.bindings || []).find(b => b.role === 'roles/run.invoker');
  if (bindings?.members?.includes('allUsers')) console.log('  allUsers granted roles/run.invoker');
  else console.log('  setIamPolicy did not contain allUsers — double-check GCP console');
}

// ---------- Step 4+5: rewrite + run migration job ----------
async function rewriteAndRunJob() {
  console.log('\n=== 4+5. Rewrite job', JOB, '(env-only secrets, node scripts) and run ===');
  const secretRef = (secret) => ({ secretKeyRef: { key: 'latest', name: secret } });
  const ns = await projectNumber();

  // Preserve the existing job's service account (has roles/cloudsql.client for the socket).
  const existing = await knV1('GET', 'run.googleapis.com/v1', 'jobs', `/${JOB}`);
  const existingSA = existing.body?.spec?.template?.spec?.template?.spec?.serviceAccountName;

  // Ensure the job SA can access every secret referenced via secretKeyRef (esp. the new root pw).
  const jobSA = existingSA || ('serviceAccount:' + await defaultComputeSA());
  const member = jobSA.startsWith('serviceAccount:') ? jobSA : `serviceAccount:${jobSA}`;
  for (const s of ['steavpn-db-user', 'steavpn-db-password', 'steavpn-db-name',
                   'steavpn-root-db-password', 'steavpn-auth-secret',
                   'steavpn-admin-bootstrap-email', 'steavpn-admin-bootstrap-password']) {
    await grantSecretAccessor(s, member);
  }
  console.log('  secret accessor grants ensured for', member);

  const job = {
    apiVersion: 'run.googleapis.com/v1',
    kind: 'Job',
    metadata: { name: JOB, namespace: ns },
    spec: {
      template: {
        metadata: { annotations: {
          'run.googleapis.com/cloudsql-instances': CLOUD_SQL_CONN,
          'run.googleapis.com/execution-environment': 'gen2',
        } },
        spec: {
          taskCount: 1,
          template: {
            spec: {
              ...(existingSA ? { serviceAccountName: existingSA } : {}),
              timeoutSeconds: 900,
              containers: [{
                name: 'runner',
                image: IMAGE,
                command: ['/bin/sh', '-lc'],
                args: [[
                  'set -e',
                  'echo "STEP A: privileged DB bootstrap (root over /cloudsql socket)"',
                  'node scripts/production-db-bootstrap.js bootstrap',
                  'echo "STEP B: migration status"',
                  'node scripts/migrate.js status || true',
                  'echo "STEP C: apply migrations"',
                  'node scripts/migrate.js migrate',
                  'echo "STEP D: bootstrap superAdmin"',
                  'node scripts/bootstrap-superadmin.js',
                  'echo "STEP E: verify (safe SELECTs)"',
                  'node scripts/production-db-bootstrap.js verify',
                  'echo "JOB DONE"',
                ].join('\n')],
                resources: { limits: { cpu: '1000m', memory: '512Mi' } },
                env: [
                  { name: 'NODE_ENV', value: 'production' },
                  { name: 'CLOUD_SQL_CONNECTION_NAME', value: CLOUD_SQL_CONN },
                  { name: 'DB_USER', valueFrom: secretRef('steavpn-db-user') },
                  { name: 'DB_PASSWORD', valueFrom: secretRef('steavpn-db-password') },
                  { name: 'DB_NAME', valueFrom: secretRef('steavpn-db-name') },
                  { name: 'ROOT_DB_PASSWORD', valueFrom: secretRef('steavpn-root-db-password') },
                  { name: 'AUTH_SECRET', valueFrom: secretRef('steavpn-auth-secret') },
                  { name: 'ADMIN_BOOTSTRAP_EMAIL', valueFrom: secretRef('steavpn-admin-bootstrap-email') },
                  { name: 'ADMIN_BOOTSTRAP_PASSWORD', valueFrom: secretRef('steavpn-admin-bootstrap-password') },
                ],
              }],
            },
          },
        },
      },
    },
  };

  let op;
  if (existing.statusCode === 200) {
    job.metadata.resourceVersion = existing.body?.metadata?.resourceVersion;
    op = await knV1('PUT', 'run.googleapis.com/v1', 'jobs', `/${JOB}`, job);
  } else {
    op = await knV1('POST', 'run.googleapis.com/v1', 'jobs', `/`, job);
  }
  if (op.statusCode >= 400) throw new Error('job update HTTP ' + op.statusCode + ' ' + JSON.stringify(op.body).slice(0, 500));
  console.log('  job updated; triggering execution...');
  await sleep(3000);

  const run = await knV1('POST', 'run.googleapis.com/v1', 'jobs', `/${JOB}:run`, {});
  if (run.statusCode >= 400) throw new Error('job run HTTP ' + run.statusCode + ' ' + JSON.stringify(run.body).slice(0, 500));
  const execName = run.body?.metadata?.name;
  console.log('  execution:', execName);

  // Poll the execution until Complete. v1 executions live under /apis/run.googleapis.com/v1/<execName>.
  const t0 = Date.now();
  while (Date.now() - t0 < 15 * 60 * 1000) {
    const e = await runApi('GET', `/apis/run.googleapis.com/v1/${execName}`, null);
    const conds = e.body?.status?.conditions || [];
    const complete = conds.find(c => c.type === 'Complete');
    process.stdout.write('.');
    if (complete?.status === 'True') { console.log(' execution succeeded'); return; }
    if (complete?.status === 'False') {
      throw new Error('execution failed: ' + (complete.message || complete.reason || 'unknown') +
        '\nCheck Cloud Logging for job ' + JOB);
    }
    await sleep(5000);
  }
  throw new Error('job execution poll timeout');
}

// ---------- Step 6: strip bootstrap env + convert secrets to Secret Manager refs ----------
async function stripBootstrapEnv() {
  console.log('\n=== 6. Update service env: remove ADMIN_BOOTSTRAP_*, use Secret Manager refs ===');
  const get = await knV1('GET', 'serving.knative.dev/v1', 'services', `/${SERVICE}`);
  if (get.statusCode !== 200) throw new Error('service fetch HTTP ' + get.statusCode);
  const svc = get.body;
  // Ensure the service SA can read the secrets we are about to reference via secretKeyRef.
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
    // Move the service to the freshly built image (contains the recovery scripts).
    if (IMAGE && c.image !== IMAGE) { c.image = IMAGE; changed = true; }
  }
  if (!changed) { console.log('  already clean'); return; }
  const put = await knV1('PUT', 'serving.knative.dev/v1', 'services', `/${SERVICE}`, svc);
  if (put.statusCode >= 400) throw new Error('service strip HTTP ' + put.statusCode + ' ' + JSON.stringify(put.body).slice(0, 400));
  console.log('  service updated; waiting for Ready...');
  const t0 = Date.now();
  while (Date.now() - t0 < 5 * 60 * 1000) {
    const s = await knV1('GET', 'serving.knative.dev/v1', 'services', `/${SERVICE}`);
    const ready = (s.body?.status?.conditions || []).find(c => c.type === 'Ready');
    if (ready?.status === 'True') { console.log('  service Ready=True'); return; }
    process.stdout.write('.');
    await sleep(4000);
  }
  throw new Error('service did not become Ready after strip');
}

// ---------- Step 7: health ----------
async function verifyHealth() {
  console.log('\n=== 7. GET /api/health on Cloud Run URL ===');
  const svc = await runV2('GET', `/services/${SERVICE}`);
  const url = svc.body?.uri;
  if (!url) throw new Error('service has no URI in v2 response — got: ' + JSON.stringify(svc.body).slice(0, 400));
  console.log('  URL:', url);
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
        req.end();
      });
      console.log('  HTTP', out.s, out.b.slice(0, 200));
      if (out.s === 200 && /"database"\s*:\s*"connected"/.test(out.b)) return url;
    } catch (e) { /* retry */ }
    await sleep(5000);
  }
  throw new Error('/api/health did not return database=connected');
}

(async () => {
  await rebuildImage();          // new image includes scripts/production-db-bootstrap.js
  await ensureRootPassword();
  await ensureBootstrapPassword();
  await grantInvoker();
  await rewriteAndRunJob();
  await stripBootstrapEnv();     // also rolls the service onto the new image
  const url = await verifyHealth();
  console.log('\n✅ RECOVERY COMPLETE — service URL:', url);
})().catch(e => { console.error('\nRECOVERY FAILED:', e.message || e); process.exit(1); });
