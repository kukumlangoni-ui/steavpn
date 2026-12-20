#!/usr/bin/env node
'use strict';

if (process.env.STEA_ALLOW_SUPERADMIN_RESET !== 'I_UNDERSTAND_RESET_OWNER_PASSWORD') {
  console.error('BLOCKED: superAdmin reset is emergency-only.');
  console.error('This command can replace the permanent owner password.');
  console.error('To intentionally continue, set STEA_ALLOW_SUPERADMIN_RESET=I_UNDERSTAND_RESET_OWNER_PASSWORD');
  process.exit(2);
}

/**
 * Run bootstrap-superadmin via Cloud Run stea-master-migrate job with reset flag.
 * Inline — no dependencies on deploy-phase2.js internals.
 */
const { api, PROJECT, REGION, waitOp } = require('./gcp.js');
const CLOUD_SQL_CONNECTION = process.env.CLOUD_SQL_CONNECTION_NAME || 'steavpn:us-central1:steavpn-prod';
const CLOUD_SQL_VOLUME_NAME = process.env.CLOUD_SQL_VOLUME_NAME || 'cloudsql';
const CLOUD_SQL_MOUNT_PATH = process.env.CLOUD_SQL_MOUNT_PATH || '/cloudsql';

const JOB = process.env.JOB_NAME || 'stea-master-migrate';

async function getMigrateJob() {
  const r = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`);
  if (r.statusCode === 404) return null;
  if (r.statusCode !== 200) throw new Error('GET job HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 400));
  return r.body;
}

(async () => {
  const existing = await getMigrateJob();
  if (!existing) throw new Error('Job ' + JOB + ' not found in ' + PROJECT + '/' + REGION);
  const image = existing.template?.template?.containers?.[0]?.image;
  if (!image) throw new Error('existing migrate job missing image');
  const existingTaskTpl = existing.template.template || {};

  // Build env: copy from existing runner container, but force password-reset flags via plain env override (end of array shadows earlier)
  const containerEnv = (existingTaskTpl.containers[0].env || []).filter(e => e && e.name && !['ADMIN_BOOTSTRAP_ALLOW_PASSWORD_RESET','ADMIN_BOOTSTRAP_ALLOW_PROMOTION','ADMIN_BOOTSTRAP_ALLOW_ANY_EMAIL'].includes(e.name));
  for (const [k,v] of Object.entries({
    ADMIN_BOOTSTRAP_ALLOW_PASSWORD_RESET: 'true',
    ADMIN_BOOTSTRAP_ALLOW_PROMOTION: 'true',
    ADMIN_BOOTSTRAP_ALLOW_ANY_EMAIL: 'true',
  })) containerEnv.push({ name: k, value: v });

  const containers = [{
    name: 'runner',
    image,
    command: ['/bin/sh', '-lc'],
    args: [[
      'set -eu',
      'echo "=== bootstrap-superadmin (with reset flags) ==="',
      'node scripts/bootstrap-superadmin.js',
      'echo "=== bootstrap done ==="',
    ].join('\n')],
    env: containerEnv,
    resources: existingTaskTpl.containers[0].resources || { cpu: '1', memory: '512Mi' },
    volumeMounts: [{ name: CLOUD_SQL_VOLUME_NAME, mountPath: CLOUD_SQL_MOUNT_PATH }],
  }];

  const updateBody = {
    labels: { app: 'stea', role: 'migrate' },
    template: {
      taskCount: 1,
      template: {
        executionEnvironment: existingTaskTpl.executionEnvironment || 'EXECUTION_ENVIRONMENT_GEN2',
        timeout: '1200s',
        maxRetries: 0,
        serviceAccount: existingTaskTpl.serviceAccount,
        containers,
        volumes: [{
          name: CLOUD_SQL_VOLUME_NAME,
          cloudSqlInstance: { instances: [CLOUD_SQL_CONNECTION] },
        }],
      },
    },
  };
  console.log('Patching', JOB, 'to admin-bootstrap mode...');
  const patch = await api('PATCH', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`, updateBody);
  if (patch.statusCode < 200 || patch.statusCode >= 300) {
    console.error('patch HTTP', patch.statusCode, JSON.stringify(patch.body).slice(0, 800));
    process.exit(1);
  }
  await waitOp(patch.body.name || patch.body.selfLink);
  console.log('Job reconciled. Submitting execution...');
  const run = await api('POST', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}:run`, {});
  if (run.statusCode < 200 || run.statusCode >= 300) {
    console.error('job:run HTTP', run.statusCode, JSON.stringify(run.body).slice(0, 800));
    process.exit(1);
  }
  const result = await waitOp(run.body.name || run.body.selfLink);
  const s = result?.succeededCount, c = result?.conditions || [];
  console.log('execution succeededCount =', s, 'conditions:', c.map(x => x.type + ':' + x.state).join(', '));
  console.log('logUri:', result?.logUri || '(none)');
})().catch(e => { console.error(e && e.message || e); process.exit(1); });
