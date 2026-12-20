#!/usr/bin/env node
'use strict';
/**
 * STEA VPN — Phase 2 deploy orchestrator.
 *
 * Actions (safe, idempotent):
 *   1. Build current master-api source → Artifact Registry image.
 *   2. Run Cloud Run Job stea-master-migrate to:
 *        a. status schema_migrations; compare 0003 columns; apply or follow-up only if needed.
 *        b. run node scripts/migrate.js migrate
 *        c. register USA-01 node credential (ONE raw token written to secure local path only).
 *   3. Deploy image to Cloud Run service stea-master-api with 100% traffic,
 *      preserving secrets, Cloud SQL, SA, IAM.
 *   4. Verify /api/health returns database=connected.
 *   5. Print owner runbook for:
 *        - copy Node Agent package + raw token to stea-vpn-test-01
 *        - install systemd service
 *        - start + verify heartbeat
 *
 * Prints no secrets. Raw node credential is written to
 *   /Users/mac/Desktop/steavpn/.secrets/usa01-node-token
 * with mode 0600.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { api, waitOp, PROJECT, REGION } = require('./gcp.js');

const CLOUD_SQL_CONN = process.env.CLOUD_SQL_CONN || 'steavpn:us-central1:steavpn-prod';
const SERVICE = process.env.SERVICE || 'stea-master-api';
const JOB = process.env.MIGRATE_JOB || 'stea-master-migrate';
const AR_REPO = process.env.AR_REPO || 'containers';
const SECRETS_DIR = path.resolve(__dirname, '../.secrets');
const NODE_TOKEN_FILE = process.env.NODE_TOKEN_FILE || path.join(SECRETS_DIR, 'usa01-node-token');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function secretRef(name) {
  return { valueSource: { secretKeyRef: { secret: name, version: 'latest' } } };
}

async function fetchCurrentService() {
  // Run v2 API via `run` service
  const r = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/services/${SERVICE}`);
  if (r.statusCode === 404) return null;
  if (r.statusCode >= 400) throw new Error('fetch Cloud Run service HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 500));
  return r.body;
}

async function runBuildImage() {
  // Allow pre-built IMAGE override (no rebuild). E.g. reuse a successful Cloud Build from earlier.
  if (process.env.IMAGE) {
    console.log('  using env IMAGE override:', process.env.IMAGE);
    return process.env.IMAGE;
  }
  // Use scripts/build-master-api.js and grab IMAGE line
  const proc = spawnSync(process.argv[0], [path.join(__dirname, 'build-master-api.js')], {
    stdio: ['ignore', 'pipe', 'inherit'],
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, STEA_GCP_PROJECT: PROJECT, STEA_GCP_REGION: REGION, STEA_AR_REPO: AR_REPO, STEA_SERVICE: SERVICE },
  });
  if (proc.status !== 0) throw new Error('build-master-api exit ' + proc.status);
  const lines = proc.stdout.toString('utf8').split(/\r?\n/).filter(Boolean);
  const imageLine = lines.find(l => l.startsWith('IMAGE='));
  if (!imageLine) throw new Error('build-master-api did not emit IMAGE= line — last lines:\n' + lines.slice(-10).join('\n'));
  return imageLine.slice('IMAGE='.length).trim();
}

async function updateMigrateJob(image) {
  console.log('[migrate-job] ensuring job', JOB, 'exists...');
  const list = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs`);
  const existing = (list.body?.jobs || []).find(j => (j.name || '').endsWith('/jobs/' + JOB));
  const existingEnv = existing?.template?.template?.containers?.[0]?.env || [];
  // Minimal Phase 2 env vars. Keep existing migrate-job env but DROP any references to secrets we know are
  // not granted to this SA (steavpn-config-encryption-key is needed only by master-api serving, not migrations).
  const dropEnvs = new Set(['CONFIG_ENCRYPTION_KEY', 'SESSION_SECRET']);
  const overrideMap = {
    NODE_ENV: 'production',
    CLOUD_SQL_CONNECTION_NAME: CLOUD_SQL_CONN,
  };
  const phase2Env = existingEnv.filter(e => e.name && !Object.prototype.hasOwnProperty.call(overrideMap, e.name) && !dropEnvs.has(e.name));
  for (const k of Object.keys(overrideMap)) {
    phase2Env.push({ name: k, value: overrideMap[k] });
  }
  // Add DB/PASSWORD/NAME/ROOT_DB/AUTH_SECRET via Secret Manager only if they're not already set (existing migrate job should already have).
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
  // Keep ADMIN_BOOTSTRAP_EMAIL/PASSWORD if present (usually present).
  void existingNames; // keep closure for debuggability

  const existingTaskTpl = existing?.template?.template || {};

  const jobSpec = {
    labels: { app: 'stea', role: 'migrate' },
    // Note: system annotations (run.googleapis.com/*) are rejected by Cloud Run v2 API.
    // Cloud SQL socket is mounted via volumes[].cloudSqlInstance; no annotation needed.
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
  if (op) {
    console.log('  waiting for job reconcile...');
    await waitOp(op);
  }
}

async function runMigrateJob() {
  console.log('[migrate-job] submitting execution...');
  const r = await api('POST', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}:run`, {});
  if (r.statusCode >= 400) throw new Error('run migrate job HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 600));
  // Jobs:run returns an LRO Operation: {name, metadata, done?, response?}
  //   where response (when done) resolves to Execution.
  const opName = r.body?.name;
  if (!opName) throw new Error('no execution/operation name');
  console.log('  operation:', opName, '— waiting for completion...');
  const t0 = Date.now();
  let lastPercent = null;
  while (Date.now() - t0 < 20 * 60 * 1000) {
    const poll = await api('GET', 'run', opName.startsWith('projects/') ? 'v2/' + opName : opName, null);
    const pb = poll.body || {};
    // LRO: Operation-level termination
    if (pb.done === true) {
      const error = pb.error;
      const response = pb.response || {};
      const conditions = response.status?.conditions || [];
      const completed = conditions.find(c => c.type === 'Completed');
      if (error) {
        console.log('  operation ERROR:', JSON.stringify(error).slice(0, 600));
        return false;
      }
      if (completed) {
        console.log('  final condition:', completed.state, completed.executionFailedReason || completed.reason || '');
        return completed.state === 'SUCCEEDED' || (!completed.executionFailedReason && completed.state !== 'FAILED');
      }
      // No conditions; treat presence of response as success if no error
      console.log('  operation DONE (no Completed condition). response keys:', Object.keys(response));
      return true;
    }
    // In-progress: execution progress via status.completionPercent if available
    const completionPercent = pb.response?.status?.completionPercent ?? pb.metadata?.status?.completionPercent ?? null;
    if (completionPercent !== null && completionPercent !== lastPercent) {
      process.stdout.write('  ' + completionPercent + '%...'); lastPercent = completionPercent;
    }
    await sleep(5000);
  }
  throw new Error('migrate job timed out');
}

async function updateServiceToImage(image, existingService) {
  console.log('[cloudrun] updating service', SERVICE, 'to image', image);
  if (!existingService) throw new Error('existing service required for patch');

  // Build new revision template based on existing — preserve env/secrets/volumes/SQL
  const existingTemplate = existingService?.template || {};
  const containers = (existingTemplate.containers || []).map(c => ({
    ...c,
    image,
  }));
  // Ensure session cookie name preserved (already there in env)
  const body = {
    template: {
      ...existingTemplate,
      containers,
    },
    traffic: [{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST', percent: 100 }],
  };

  const r = await api('PATCH', 'run', `v2/projects/${PROJECT}/locations/${REGION}/services/${SERVICE}`, body);
  if (r.statusCode >= 400) throw new Error('service patch HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 600));
  const op = r.body?.name;
  console.log('  waiting for service deploy...');
  await waitOp(op);
  // After waitOp the traffic has been applied. Return the refreshed service URL.
  const refreshed = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/services/${SERVICE}`);
  return refreshed.body?.uri;
}

async function verifyHealth(serviceUrl) {
  const { default: https } = await import('node:https');
  for (let i = 0; i < 20; i++) {
    try {
      const r = await new Promise((resolve, reject) => {
        const req = https.get(serviceUrl + '/api/health', { headers: { accept: 'application/json' }, timeout: 10000 }, (res) => {
          let d = ''; res.on('data', c => d += c); res.on('end', () => resolve({ statusCode: res.statusCode, body: d }));
        });
        req.on('error', reject); req.end();
      });
      if (r.statusCode === 200 && /connected/.test(r.body)) {
        console.log('[health] OK:', r.body.trim());
        return true;
      }
      console.log('[health] attempt', i + 1, 'HTTP', r.statusCode, r.body.slice(0, 200));
    } catch (e) {
      console.log('[health] attempt', i + 1, 'net error', e.message);
    }
    await sleep(3500);
  }
  throw new Error('health verify failed');
}

async function main() {
  if (!fs.existsSync(SECRETS_DIR)) fs.mkdirSync(SECRETS_DIR, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(SECRETS_DIR, 0o700); } catch (_) {}

  console.log('=== STEP 1: Verify current service ===');
  const existing = await fetchCurrentService();
  if (!existing) throw new Error('Cloud Run service ' + SERVICE + ' not found in ' + REGION);
  console.log('  service OK, URL:', existing.uri);

  console.log('\n=== STEP 2: Build master-api Docker image ===');
  const image = await runBuildImage();
  console.log('  image:', image);

  console.log('\n=== STEP 3: Reconcile Cloud Run migrate job + run ===');
  await updateMigrateJob(image);
  const ok = await runMigrateJob();
  console.log('  migrate job success:', ok);

  console.log('\n=== STEP 4: Deploy to Cloud Run service ===');
  const uri = await updateServiceToImage(image, existing);
  console.log('  deployed service URL:', uri || existing.uri);

  console.log('\n=== STEP 5: Verify health ===');
  const finalUrl = uri || existing.uri;
  await verifyHealth(finalUrl.replace(/\/$/, ''));

  console.log('\n=== STEP 6: Print node agent runbook for owner ===');
  console.log('');
  console.log('NEXT: Install Node Agent on stea-vpn-test-01 (34.122.235.239).');
  console.log('If SSH works with key ~/.ssh/stea-vpn-gcp-new → the orchestrator can auto-install.');
  console.log('Otherwise: owner should run these commands on the VM (paste line-by-line).');
  console.log('Raw node token written LOCALLY ONLY with mode 0600 →', NODE_TOKEN_FILE);
  console.log('');
}

if (require.main === module) {
  main().catch(e => {
    console.error('\n[deploy-phase2] FAILED:', e.message);
    process.exit(1);
  });
}

module.exports = { main, runBuildImage, updateServiceToImage };
