#!/usr/bin/env node
'use strict';
/**
 * Submit stea-master-migrate job to ONLY run migrate.js status + phase2-schema-diff.js (no changes, advisory only).
 * Polls execution status. Used for Step 2 schema audit / drift detection.
 */
const { api, PROJECT, REGION, waitOp } = require('./gcp.js');
const CLOUD_SQL_CONNECTION = process.env.CLOUD_SQL_CONNECTION_NAME || 'steavpn:us-central1:steavpn-prod';
const CLOUD_SQL_VOLUME_NAME = process.env.CLOUD_SQL_VOLUME_NAME || 'cloudsql';
const CLOUD_SQL_MOUNT_PATH = process.env.CLOUD_SQL_MOUNT_PATH || '/cloudsql';
const JOB = process.env.JOB_NAME || 'stea-master-migrate';

(async () => {
  const r = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`);
  if (r.statusCode !== 200) throw new Error('GET job HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 400));
  const existing = r.body;
  const image = existing.template?.template?.containers?.[0]?.image;
  const existingTaskTpl = existing.template.template || {};
  const env = existingTaskTpl.containers[0].env || [];

  const updateBody = {
    labels: { app: 'stea', role: 'migrate' },
    template: {
      taskCount: 1,
      template: {
        executionEnvironment: existingTaskTpl.executionEnvironment || 'EXECUTION_ENVIRONMENT_GEN2',
        timeout: '1200s',
        maxRetries: 0,
        serviceAccount: existingTaskTpl.serviceAccount,
        containers: [{
          name: 'runner', image,
          command: ['/bin/sh', '-lc'],
          args: [[
            'set +e',
            'echo "=== migrate status (0003 audit) ==="',
            'node scripts/migrate.js status ; echo MIGRATE_STATUS_EXIT=$?',
            'echo "=== 0003 diff advisory (schema vs source) ==="',
            'NODE_ENV=production node scripts/phase2-schema-diff.js verbose ; echo DIFF_EXIT=$?',
            'echo "=== schema_migrations rows ==="',
            'NODE_ENV=production node -e \'require(\"./services/master-api/src/db\").getPool(require(\"./services/master-api/src/db\").buildDatabaseConfig()).query(\"SELECT version, name, applied_at FROM schema_migrations ORDER BY version\").then(([rows])=>{console.log(JSON.stringify(rows,null,2));process.exit(0)}).catch(e=>{console.error(e);process.exit(2)})\'',
            'echo DONE_AUDIT',
          ].join('\n')],
          env,
          resources: existingTaskTpl.containers[0].resources || { cpu: '1', memory: '512Mi' },
          volumeMounts: [{ name: CLOUD_SQL_VOLUME_NAME, mountPath: CLOUD_SQL_MOUNT_PATH }],
        }],
        volumes: [{
          name: CLOUD_SQL_VOLUME_NAME,
          cloudSqlInstance: { instances: [CLOUD_SQL_CONNECTION] },
        }],
      },
    },
  };
  const patch = await api('PATCH', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`, updateBody);
  if (patch.statusCode < 200 || patch.statusCode >= 300) throw new Error('patch ' + JSON.stringify(patch.body).slice(0, 400));
  await waitOp(patch.body.name || patch.body.selfLink);
  const run = await api('POST', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}:run`, {});
  if (run.statusCode < 200 || run.statusCode >= 300) throw new Error('run ' + JSON.stringify(run.body).slice(0, 400));
  const result = await waitOp(run.body.name || run.body.selfLink);
  console.log('succeededCount =', result?.succeededCount);
  console.log('conditions:', (result?.conditions || []).map(x => `${x.type}:${x.state}${x.message ? '(' + x.message.slice(0, 80) + ')' : ''}`).join(', '));
  console.log('logUri:', result?.logUri || '(none)');
})().catch(e => { console.error(e && e.message || e); process.exit(1); });
