#!/usr/bin/env node
'use strict';

const { api, waitOp, PROJECT, REGION } = require('./gcp.js');

const SERVICE = 'stea-master-api';
const JOB = 'stea-master-migrate';
const CLOUD_SQL_CONN = process.env.CLOUD_SQL_CONN || 'steavpn:us-central1:steavpn-prod';

function secretRef(secret, version = 'latest') {
  return { valueSource: { secretKeyRef: { secret, version } } };
}

(async () => {
  const svc = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/services/${SERVICE}`);
  if (svc.statusCode >= 400) throw new Error('service fetch HTTP ' + svc.statusCode);
  const currentImage = svc.body?.template?.containers?.[0]?.image;
  if (!currentImage) throw new Error('current service image not found');

  const job = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`);
  if (job.statusCode >= 400) throw new Error('job fetch HTTP ' + job.statusCode);
  const existingTaskTpl = job.body?.template?.template || {};
  const existingEnv = existingTaskTpl.containers?.[0]?.env || [];
  const dropEnvs = new Set(['CONFIG_ENCRYPTION_KEY', 'SESSION_SECRET']);
  const overrideMap = {
    NODE_ENV: 'production',
    CLOUD_SQL_CONNECTION_NAME: CLOUD_SQL_CONN,
  };
  const env = existingEnv.filter((e) => e.name && !Object.prototype.hasOwnProperty.call(overrideMap, e.name) && !dropEnvs.has(e.name));
  for (const k of Object.keys(overrideMap)) env.push({ name: k, value: overrideMap[k] });
  const existingNames = new Set(env.map((e) => e.name));
  for (const [k, sec] of [
    ['DB_USER', 'steavpn-db-user'],
    ['DB_PASSWORD', 'steavpn-db-password'],
    ['DB_NAME', 'steavpn-db-name'],
    ['ROOT_DB_PASSWORD', 'steavpn-root-db-password'],
    ['AUTH_SECRET', 'steavpn-auth-secret'],
  ]) {
    if (!existingNames.has(k)) env.push({ name: k, ...secretRef(sec) });
  }

  const body = {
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
          image: currentImage,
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
          env,
          resources: existingTaskTpl.containers?.[0]?.resources || { limits: { cpu: '1000m', memory: '512Mi' } },
          volumeMounts: [{ name: 'cloudsql', mountPath: '/cloudsql' }],
        }],
        volumes: [{ name: 'cloudsql', cloudSqlInstance: { instances: [CLOUD_SQL_CONN] } }],
      },
    },
  };
  const patch = await api('PATCH', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`, body);
  if (patch.statusCode >= 400) throw new Error('job patch HTTP ' + patch.statusCode + ' ' + JSON.stringify(patch.body).slice(0, 500));
  await waitOp(patch.body?.name || patch.body?.selfLink);
  console.log('migrate job restored to standard command using current service image');
})().catch((err) => { console.error(err?.message || String(err)); process.exit(1); });
