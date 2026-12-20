#!/usr/bin/env node
'use strict';
/**
 * STEA VPN — Live USA Config Exact Audit Runner via Cloud Run Job
 */
const { api, PROJECT, REGION, waitOp } = require('./gcp.js');
const CLOUD_SQL_CONNECTION = process.env.CLOUD_SQL_CONNECTION_NAME || 'steavpn:us-central1:steavpn-prod';
const CLOUD_SQL_VOLUME_NAME = process.env.CLOUD_SQL_VOLUME_NAME || 'cloudsql';
const CLOUD_SQL_MOUNT_PATH = process.env.CLOUD_SQL_MOUNT_PATH || '/cloudsql';
const JOB = process.env.JOB_NAME || 'stea-master-migrate';

const auditCode = `
const crypto = require('node:crypto');
const path = require('node:path');
const { getPool, buildDatabaseConfig } = require(path.resolve(process.cwd(), 'services/master-api/src/db'));
const { parseWireGuardConfig, buildSingBoxConfig, buildSingBoxSubscription } = require(path.resolve(process.cwd(), 'services/master-api/src/wireguardProfile'));

function sha256(val) {
  if (!val) return 'EMPTY';
  return crypto.createHash('sha256').update(String(val)).digest('hex').slice(0, 16);
}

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
  throw new Error('Cannot find path: ' + relPath + ' tried: ' + candidates.join(', '));
}

(async () => {
  const { getPool, buildDatabaseConfig } = require(findFile('src/db'));
  const { parseWireGuardConfig, buildSingBoxConfig, buildSingBoxSubscription } = require(findFile('src/wireguardProfile'));
  const pool = getPool(buildDatabaseConfig());
  
  // 1. Find installation 31, subscription 49
  const [instRows] = await pool.query('SELECT * FROM vpn_devices WHERE id = 31 AND subscription_id = 49');
  if (!instRows.length) {
    console.error('ERROR: Installation 31 / subscription 49 not found');
    process.exit(1);
  }
  const inst = instRows[0];
  console.log('Installation found: id=', inst.id, 'user_id=', inst.user_id, 'sub_id=', inst.subscription_id);

  // 2. Find USA peer for installation 31
  const [peerRows] = await pool.query(
    'SELECT p.*, n.code as node_code, n.name as node_name, n.public_hostname as node_public_hostname, n.wireguard_port as node_wg_port ' +
    'FROM vpn_wg_peers p ' +
    'JOIN vpn_nodes n ON p.node_id = n.id ' +
    'WHERE p.device_id = 31 AND p.subscription_id = 49'
  );
  console.log('Peers for installation 31:', peerRows.map(p => ({ id: p.id, node: p.node_code, status: p.status, address: p.address, wg_peer_id: p.wg_peer_id })));
  
  const usaPeer = peerRows.find(p => String(p.node_code).toUpperCase().startsWith('US'));
  if (!usaPeer) {
    console.error('ERROR: USA peer not found for installation 31');
    process.exit(1);
  }
  console.log('USA peer id:', usaPeer.id, 'node_code:', usaPeer.node_code, 'node_host:', usaPeer.node_public_hostname, 'node_port:', usaPeer.node_wg_port);

  // 3. Fetch fresh underlying USA WireGuard config using forceLive: true path (enqueue transient job & wait)
  const idem = 'fetch_config_' + usaPeer.id + '_' + Date.now();
  const sqlInsert = 'INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, wg_peer_id_snapshot) VALUES (?, ?, ?, ?, "fetch_config", "pending", ?, ?)';
  const [jobRes] = await pool.execute(
    sqlInsert,
    [usaPeer.user_id, usaPeer.subscription_id, usaPeer.device_id, usaPeer.node_id, idem, usaPeer.wg_peer_id]
  );
  const jobId = jobRes.insertId;
  console.log('Enqueued fetch_config job id:', jobId);

  // Poll job until complete or timeout (45s)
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

  if (!configText || typeof configText !== 'string' || !/\[Interface\]/i.test(configText)) {
    console.error('ERROR: Failed to fetch live configText from node. configText:', typeof configText, String(configText).slice(0, 100));
    process.exit(1);
  }

  console.log('FRESH USA WIREGUARD CONFIG FETCHED SUCCESSFULLY!');
  
  // 4. Parse WG config
  const parsed = parseWireGuardConfig(configText);

  // 5. Generate candidate Sing-box USA outbound (and sing-box subscription)
  const candidateSub = buildSingBoxSubscription([{ name: '🇺🇸 STEA USA', parsed }]);
  const candidateOutbound = candidateSub?.outbounds?.find(o => o.type === 'wireguard');

  // Print AUDIT COMPARISONS (never printing secret/key values)
  console.log('=== AUDIT RESULTS START ===');
  console.log('SOURCE_ENDPOINT_HOST=' + parsed.host);
  console.log('SOURCE_ENDPOINT_PORT=' + parsed.port);
  console.log('SINGBOX_SERVER_HOST=' + candidateOutbound.server);
  console.log('SINGBOX_SERVER_PORT=' + candidateOutbound.server_port);
  console.log('ENDPOINT_HOST_MATCH=' + (parsed.host === candidateOutbound.server));
  console.log('ENDPOINT_PORT_MATCH=' + (parsed.port === candidateOutbound.server_port));
  
  console.log('SOURCE_ADDRESS_COUNT=' + parsed.addresses.length);
  console.log('SINGBOX_LOCAL_ADDRESS_COUNT=' + (Array.isArray(candidateOutbound.local_address) ? candidateOutbound.local_address.length : 0));
  console.log('LOCAL_ADDRESS_MATCH=' + (JSON.stringify(parsed.addresses) === JSON.stringify(candidateOutbound.local_address)));
  console.log('SOURCE_ADDRESSES=' + JSON.stringify(parsed.addresses));
  console.log('SINGBOX_LOCAL_ADDRESSES=' + JSON.stringify(candidateOutbound.local_address));

  console.log('SOURCE_PRIVATE_KEY_PRESENT=' + Boolean(parsed.privateKey));
  console.log('SINGBOX_PRIVATE_KEY_PRESENT=' + Boolean(candidateOutbound.private_key));
  console.log('PRIVATE_KEY_MATCH=' + (sha256(parsed.privateKey) === sha256(candidateOutbound.private_key)));

  console.log('SOURCE_SERVER_PUBLIC_KEY_PRESENT=' + Boolean(parsed.publicKey));
  console.log('SINGBOX_PEER_PUBLIC_KEY_PRESENT=' + Boolean(candidateOutbound.peer_public_key));
  console.log('SERVER_PUBLIC_KEY_MATCH=' + (sha256(parsed.publicKey) === sha256(candidateOutbound.peer_public_key)));

  console.log('SOURCE_PSK_PRESENT=' + Boolean(parsed.preSharedKey));
  console.log('SINGBOX_PSK_PRESENT=' + Boolean(candidateOutbound.pre_shared_key || candidateOutbound.preshared_key));
  console.log('PSK_REQUIRED_BUT_MISSING=' + (Boolean(parsed.preSharedKey) && !candidateOutbound.pre_shared_key && !candidateOutbound.preshared_key));

  console.log('SOURCE_MTU=' + parsed.mtu);
  console.log('SINGBOX_MTU=' + candidateOutbound.mtu);
  console.log('MTU_MATCH=' + (parsed.mtu === candidateOutbound.mtu));

  console.log('SOURCE_KEEPALIVE=' + parsed.persistentKeepalive);
  console.log('SINGBOX_KEEPALIVE_PRESENT=' + Boolean(candidateOutbound.persistent_keepalive_interval));

  console.log('SOURCE_DNS_COUNT=' + parsed.dns.length);
  console.log('SINGBOX_OUTBOUND_KEYS=' + JSON.stringify(Object.keys(candidateOutbound)));
  console.log('=== AUDIT RESULTS END ===');

  process.exit(0);
})().catch(e => {
  console.error('Audit failed:', e);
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
    'echo "=== AUDIT DONE ==="'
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

  console.log('Patching migrate job for audit execution...');
  const patch = await api('PATCH', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`, updateBody);
  if (patch.statusCode < 200 || patch.statusCode >= 300) throw new Error('patch ' + patch.statusCode);
  await waitOp(patch.body.name || patch.body.selfLink);

  console.log('Running migrate job...');
  const run = await api('POST', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}:run`, {});
  const result = await waitOp(run.body.name || run.body.selfLink);
  console.log('Execution finished.');

  const logsRes = await api('POST', 'logging', 'v2/entries:list', {
    resourceNames: ['projects/' + PROJECT],
    filter: 'resource.type="cloud_run_job" AND resource.labels.job_name="' + JOB + '"',
    orderBy: 'timestamp desc',
    pageSize: 40
  });

  if (logsRes.body?.entries) {
    logsRes.body.entries.reverse().forEach(e => {
      const msg = e.textPayload || (e.jsonPayload ? JSON.stringify(e.jsonPayload) : '');
      if (msg) console.log(msg);
    });
  }
})().catch(e => { console.error(e); process.exit(1); });
