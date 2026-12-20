#!/usr/bin/env node
'use strict';
/**
 * STEA VPN — Verify IPv6 Address Mismatch Script via Cloud Run Job
 */
const { api, PROJECT, REGION, waitOp } = require('./gcp.js');
const CLOUD_SQL_CONNECTION = process.env.CLOUD_SQL_CONNECTION_NAME || 'steavpn:us-central1:steavpn-prod';
const CLOUD_SQL_VOLUME_NAME = process.env.CLOUD_SQL_VOLUME_NAME || 'cloudsql';
const CLOUD_SQL_MOUNT_PATH = process.env.CLOUD_SQL_MOUNT_PATH || '/cloudsql';
const JOB = process.env.JOB_NAME || 'stea-master-migrate';

const auditCode = `
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

function findFile(relPath) {
  const candidates = [
    path.resolve(process.cwd(), relPath),
    path.resolve(process.cwd(), 'services/master-api', relPath),
    path.resolve('/workspace', relPath),
    path.resolve('/workspace/services/master-api', relPath),
    path.resolve('/app', relPath),
    path.resolve('/app/services/master-api', relPath),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) || fs.existsSync(c + '.js')) return c;
  }
  throw new Error('Cannot find path: ' + relPath);
}

(async () => {
  const { getPool, buildDatabaseConfig } = require(findFile('src/db'));
  const { parseWireGuardConfig, buildSingBoxConfig } = require(findFile('src/wireguardProfile'));
  const pool = getPool(buildDatabaseConfig());

  // 1. Fetch peer row from vpn_wg_peers
  const [peerRows] = await pool.query(
    'SELECT p.*, n.code as node_code, n.name as node_name, n.public_hostname as node_public_hostname, n.wireguard_port as node_wg_port ' +
    'FROM vpn_wg_peers p ' +
    'JOIN vpn_nodes n ON p.node_id = n.id ' +
    'WHERE p.device_id = 31 AND p.subscription_id = 49 AND p.id = 41'
  );
  if (!peerRows.length) {
    console.error('ERROR: Peer 41 not found');
    process.exit(1);
  }
  const usaPeer = peerRows[0];
  console.log('Peer DB Row:', JSON.stringify(usaPeer));

  // 2. Fetch live WireGuard config via fetch_config job
  const idem = 'verify_ipv6_' + usaPeer.id + '_' + Date.now();
  const sqlInsert = 'INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, wg_peer_id_snapshot) VALUES (?, ?, ?, ?, "fetch_config", "pending", ?, ?)';
  const [jobRes] = await pool.execute(
    sqlInsert,
    [usaPeer.user_id, usaPeer.subscription_id, usaPeer.device_id, usaPeer.node_id, idem, usaPeer.wg_peer_id]
  );
  const jobId = jobRes.insertId;

  const deadline = Date.now() + 45000;
  let configText = null;
  while (Date.now() < deadline) {
    const [rows] = await pool.query(
      'SELECT j.status, j.last_error_message, r.result_json ' +
      'FROM provisioning_jobs j ' +
      'LEFT JOIN provisioning_job_results r ON r.job_id = j.id ' +
      'WHERE j.id = ? ' +
      'ORDER BY r.id DESC LIMIT 1',
      [jobId]
    );
    const job = rows[0];
    if (job && (job.status === 'completed' || job.status === 'failed')) {
      let resData = job.result_json;
      if (typeof resData === 'string') {
        try { resData = JSON.parse(resData); } catch (_) {}
      }
      configText = resData?.config || resData?.configText || resData?.payload?.config || resData;
      if (typeof configText === 'object' && configText.config) configText = configText.config;
      if (configText) break;
    }
    await new Promise(r => setTimeout(r, 1000));
  }

  if (!configText || typeof configText !== 'string') {
    console.error('ERROR: Failed to fetch configText');
    process.exit(1);
  }

  const parsed = parseWireGuardConfig(configText);
  const singleSb = buildSingBoxConfig(parsed);

  console.log('=== IPV6 AUDIT START ===');
  console.log('DB_ADDRESS_ASSIGNED=' + usaPeer.address_assigned);
  console.log('SOURCE_CONF_ADDRESSES=' + JSON.stringify(parsed.addresses));
  console.log('SINGBOX_LOCAL_ADDRESS=' + JSON.stringify(singleSb?.outbounds?.[0]?.local_address));
  console.log('=== IPV6 AUDIT END ===');

  process.exit(0);
})().catch(e => {
  console.error('Verification failed:', e);
  process.exit(1);
});
`;

(async () => {
  const r = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`);
  if (r.statusCode !== 200) throw new Error('GET job HTTP ' + r.statusCode);
  const existing = r.body;
  const image = existing.template?.template?.containers?.[0]?.image;
  const existingTaskTpl = existing.template.template || {};
  const env = existingTaskTpl.containers[0].env || [];

  const scriptBody = [
    'export PATH=/layers/google.nodejs.runtime/node/bin:$PATH',
    "cat << 'EOF' > /tmp/audit.js",
    auditCode,
    'EOF',
    'NODE_ENV=production /layers/google.nodejs.runtime/node/bin/node /tmp/audit.js ; echo EXIT=$?',
    'echo "=== VERIFY DONE ==="'
  ].join('\n');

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
          command: ['/bin/sh', '-c'],
          args: [scriptBody],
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

  console.log('Patching migrate job for verification...');
  const patch = await api('PATCH', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`, updateBody);
  if (patch.statusCode < 200 || patch.statusCode >= 300) throw new Error('patch ' + patch.statusCode);
  await waitOp(patch.body.name || patch.body.selfLink);

  console.log('Running migrate job...');
  const run = await api('POST', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}:run`, {});
  const result = await waitOp(run.body.name || run.body.selfLink);
  console.log('Execution finished.');
})().catch(e => { console.error(e); process.exit(1); });
