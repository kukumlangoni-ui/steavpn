#!/usr/bin/env node
'use strict';
/**
 * Run migration job + deploy stea-master-api to Cloud Run, reusing the
 * specified already-built Artifact Registry image (default: the most recent
 * SUCCESS Cloud Build: rev_1786926334668).
 *
 * Skips a new Cloud Build to save time on re-deploy.
 */
const { api, waitOp, PROJECT, REGION } = require('./gcp.js');

const SERVICE = 'stea-master-api';
const JOB = 'stea-master-migrate';
const AR_REPO = 'containers';
const IMAGE_TAG = process.env.IMAGE_TAG || 'rev_1786926334668';
const IMAGE = `us-central1-docker.pkg.dev/${PROJECT}/${AR_REPO}/stea-master-api:${IMAGE_TAG}`;
const CLOUD_SQL_CONN = process.env.CLOUD_SQL_CONN || 'steavpn:us-central1:steavpn-prod';

function secretRef(secret, version = 'latest') {
  return { valueSource: { secretKeyRef: { secret, version } } };
}

async function updateMigrateJob(image) {
  console.log('[migrate-job] ensuring job', JOB, 'exists...');
  const list = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs`);
  const existing = (list.body?.jobs || []).find(j => (j.name || '').endsWith('/jobs/' + JOB));
  const existingEnv = existing?.template?.template?.containers?.[0]?.env || [];
  const dropEnvs = new Set(['CONFIG_ENCRYPTION_KEY', 'SESSION_SECRET']);
  const overrideMap = {
    NODE_ENV: 'production',
    CLOUD_SQL_CONNECTION_NAME: CLOUD_SQL_CONN,
  };
  const phase2Env = existingEnv.filter(e => e.name && !Object.prototype.hasOwnProperty.call(overrideMap, e.name) && !dropEnvs.has(e.name));
  for (const k of Object.keys(overrideMap)) {
    phase2Env.push({ name: k, value: overrideMap[k] });
  }
  const existingNames = new Set(phase2Env.map(e => e.name));
  const needed = [
    ['DB_USER', 'steavpn-db-user'],
    ['DB_PASSWORD', 'steavpn-db-password'],
    ['DB_NAME', 'steavpn-db-name'],
    ['ROOT_DB_PASSWORD', 'steavpn-root-db-password'],
    ['AUTH_SECRET', 'steavpn-auth-secret'],
  ];
  for (const [k, sec] of needed) {
    if (!existingNames.has(k)) phase2Env.push({ name: k, ...secretRef(sec) });
  }
  const existingTaskTpl = existing?.template?.template || {};

  const jobSpec = {
    labels: { app: 'stea', role: 'migrate' },
    template: {
      taskCount: 1,
      template: {
        executionEnvironment: existingTaskTpl.executionEnvironment || 'EXECUTION_ENVIRONMENT_GEN2',
        timeout: '1200s',
        maxRetries: 0,
        serviceAccount: existingTaskTpl.serviceAccount,
        containers: [{
          name: 'runner',
          image,
          command: ['/bin/sh', '-lc'],
          args: [[
            'set -eu',
            'echo "=== STEP migrate status ==="',
            'node scripts/migrate.js status || true',
            'echo "=== STEP migrate apply ==="',
            'node scripts/migrate.js migrate',
            'echo "=== STEP schema diff advisory ==="',
            'NODE_ENV=production node scripts/phase2-schema-diff.js || echo "schema-diff non-zero advisory (ok)"',
            'echo "=== STEP bootstrap superAdmin (safe; idempotent) ==="',
            'node scripts/bootstrap-superadmin.js || echo "bootstrap-superadmin non-zero (ok if admin already exists)"',
            'echo "=== migrate job DONE ==="',
          ].join('\n')],
          env: phase2Env,
          resources: existingTaskTpl.containers?.[0]?.resources || { limits: { cpu: '1000m', memory: '512Mi' } },
          volumeMounts: [
            { name: 'cloudsql', mountPath: '/cloudsql' },
          ],
        }],
        volumes: [{ name: 'cloudsql', cloudSqlInstance: { instances: [CLOUD_SQL_CONN] } }],
      },
    },
  };
  let op;
  if (!existing) {
    console.log('  creating new job', JOB);
    const r = await api('POST', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs?jobId=${JOB}`, jobSpec);
    if (r.statusCode >= 400) throw new Error('create migrate job HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 600));
    op = r.body?.name;
  } else {
    console.log('  updating existing job', JOB);
    const r = await api('PATCH', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`, jobSpec);
    if (r.statusCode >= 400) throw new Error('patch migrate job HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 600));
    op = r.body?.name;
  }
  if (op) { console.log('  waiting for job reconcile...'); await waitOp(op); }
}
async function runMigrateJob() {
  const r = await api('POST', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}:run`, {});
  if (r.statusCode >= 400) throw new Error('run migrate job HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 600));
  const opName = r.body?.name;
  console.log('  waiting for migrate run LRO...');
  await waitOp(opName, 15 * 60_000);
  return true;
}
async function updateServiceToImage(image, existing) {
  const currentContainer = existing?.template?.containers?.[0];
  if (!currentContainer) throw new Error('existing service has no containers');
  const container = { ...currentContainer, image };
  const body = { template: { ...existing.template, containers: [container] } };
  console.log('  patching service to image', image);
  const r = await api('PATCH', 'run', `v2/projects/${PROJECT}/locations/${REGION}/services/${SERVICE}`, body);
  if (r.statusCode >= 400) throw new Error('service patch HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 600));
  const op = r.body?.name;
  console.log('  waiting for service deploy...');
  await waitOp(op);
  const refreshed = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/services/${SERVICE}`);
  return refreshed.body?.uri;
}
async function verifyHealth(serviceUrl) {
  const url = (serviceUrl || '').replace(/\/$/, '');
  const r = await new Promise((resolve, reject) => {
    const u = new URL(url + '/api/health');
    require('https').get({ hostname: u.hostname, port: 443, path: u.pathname + u.search, headers: { Accept: 'application/json' }, timeout: 25000 }, res => {
      let d = ''; res.on('data', c => d += c); res.on('end', () => resolve({ statusCode: res.statusCode, body: d }));
    }).on('error', reject);
  });
  console.log('  health HTTP', r.statusCode, (r.body || '').slice(0, 200));
  if (r.statusCode !== 200) throw new Error('health check failed');
}

(async () => {
  console.log('Reusing image:', IMAGE);
  console.log('Project:', PROJECT, 'Region:', REGION);
  const existing = await (async () => { const r = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/services/${SERVICE}`); if (r.statusCode === 404) return null; if (r.statusCode >= 400) throw new Error('fetch Cloud Run service HTTP ' + r.statusCode); return r.body; })();
  if (!existing) throw new Error('service not found');
  console.log('  current service image:', existing.template.containers[0].image);

  console.log('\n[1/3] Reconcile + run migrate job (apply 0004 claim-safety + 0003 drift)');
  await updateMigrateJob(IMAGE);
  await runMigrateJob();
  console.log('  migration job OK');

  console.log('\n[2/3] Patch service to reuse latest build image (built-in sweeper + claim safety)');
  const uri = await updateServiceToImage(IMAGE, existing);
  console.log('  deployed URL:', uri);

  console.log('\n[3/3] Verify health');
  await verifyHealth(uri || existing.uri);
  console.log('DONE — sweeper-enabled master (rev ' + IMAGE_TAG + ') deployed + 0004 migration applied.');
})().catch(e => { console.error('FAIL', e?.message || String(e)); process.exit(1); });
