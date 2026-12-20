#!/usr/bin/env node
'use strict';

const { api, PROJECT, REGION, waitOp } = require('./gcp.js');

const CLOUD_SQL_CONNECTION = process.env.CLOUD_SQL_CONNECTION_NAME || 'steavpn:us-central1:steavpn-prod';
const CLOUD_SQL_VOLUME_NAME = process.env.CLOUD_SQL_VOLUME_NAME || 'cloudsql';
const CLOUD_SQL_MOUNT_PATH = process.env.CLOUD_SQL_MOUNT_PATH || '/cloudsql';
const JOB = process.env.JOB_NAME || 'stea-master-migrate';

const queryScript = String.raw`
const { getPool, buildDatabaseConfig, closePool } = require('./services/master-api/src/db');

function classify(row) {
  const reasons = [];
  const email = String(row.email || '').toLowerCase();
  const name = String(row.full_name || '').toLowerCase();
  if (/@phase2\.stea\.local/i.test(email)) reasons.push('phase2 local test email');
  if (/stea-phase1-test\+|accept-real-|accept-dry-/i.test(email)) reasons.push('known automated test email');
  if (/(^|[+._-])(test|demo|dev|example)([+._-]|@|$)/i.test(email)) reasons.push('email contains test/demo/dev/example marker');
  if (/(^|\s)(test|demo|dev|example)(\s|$)/i.test(name)) reasons.push('name contains test/demo/dev/example marker');
  if (row.account_type === 'test') reasons.push('users.account_type is test');
  if (row.account_type === 'production') return { classification: 'REAL', reasons: ['users.account_type is production'] };
  if (reasons.length) return { classification: 'TEST', reasons: Array.from(new Set(reasons)) };
  if (row.account_type === 'unknown') return { classification: 'UNCERTAIN', reasons: ['users.account_type is unknown and no strong test evidence found'] };
  return { classification: 'REAL', reasons: ['no strong test evidence found'] };
}

async function hasColumn(pool, table, column) {
  const [[row]] = await pool.execute(
    "SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
    [table, column]
  );
  return Number(row.c) > 0;
}

(async () => {
  const pool = getPool(buildDatabaseConfig());
  try {
    const hasAccountType = await hasColumn(pool, 'users', 'account_type');
    const accountSelect = hasAccountType ? "u.account_type" : "'unknown' AS account_type";
    const [users] = await pool.query(
      "SELECT u.id, u.email, u.role, u.status, u.full_name, u.created_at, " + accountSelect + " FROM users u WHERE u.role='customer' ORDER BY u.id ASC"
    );
    const ids = users.map(u => Number(u.id)).filter(Boolean);
    const idList = ids.length ? ids.join(',') : '0';
    const [subs] = await pool.query("SELECT id,user_id,status,billing_period,expires_at FROM subscriptions WHERE user_id IN (" + idList + ")");
    const [devices] = await pool.query("SELECT id,user_id,device_name,status FROM vpn_devices WHERE user_id IN (" + idList + ")");
    const [peers] = await pool.query("SELECT p.id,p.user_id,p.device_id,p.peer_name,p.status,p.wg_peer_id,n.code AS node_code FROM vpn_wg_peers p LEFT JOIN vpn_nodes n ON n.id=p.node_id WHERE p.user_id IN (" + idList + ")");
    const [orders] = await pool.query("SELECT id,user_id,order_number,status,payment_status,billing_period,amount,currency,subscription_id FROM orders WHERE user_id IN (" + idList + ")");
    const [payments] = await pool.query("SELECT id,user_id,order_id,status,amount_claimed,currency,payment_reference FROM payments WHERE user_id IN (" + idList + ")");
    const [jobs] = await pool.query("SELECT id,user_id,subscription_id,device_id,job_type,status,wg_peer_id_snapshot FROM provisioning_jobs WHERE user_id IN (" + idList + ")");
    const by = (rows) => rows.reduce((m, r) => { const k = Number(r.user_id); (m[k] ||= []).push(r); return m; }, {});
    const maps = { subs: by(subs), devices: by(devices), peers: by(peers), orders: by(orders), payments: by(payments), jobs: by(jobs) };
    const reportUsers = users.map((u) => {
      const c = classify(u);
      const linkedPeers = maps.peers[Number(u.id)] || [];
      if (linkedPeers.some(p => String(p.peer_name || '').toUpperCase() === 'KOREA-PHONE-TEST')) {
        c.classification = 'TEST';
        c.reasons.push('Protected infrastructure test peer; preserve temporarily');
      }
      return {
        id: Number(u.id),
        email: u.email,
        name: u.full_name || null,
        account_type: u.account_type || 'unknown',
        classification: c.classification,
        reasons: Array.from(new Set(c.reasons)),
        subscriptions: (maps.subs[Number(u.id)] || []).map(s => ({ id:Number(s.id), status:s.status, billingPeriod:s.billing_period })),
        trials: (maps.subs[Number(u.id)] || []).filter(s => s.billing_period === 'trial').map(s => ({ id:Number(s.id), status:s.status })),
        devices: (maps.devices[Number(u.id)] || []).map(d => ({ id:Number(d.id), name:d.device_name, status:d.status })),
        peers: linkedPeers.map(p => ({ id:Number(p.id), name:p.peer_name, status:p.status, node:p.node_code, wgPeerIdPrefix:String(p.wg_peer_id || '').slice(0,12), protected:String(p.peer_name || '').toUpperCase() === 'KOREA-PHONE-TEST' })),
        payments: (maps.payments[Number(u.id)] || []).map(p => ({ id:Number(p.id), orderId:Number(p.order_id || 0) || null, status:p.status, amount:p.amount_claimed, currency:p.currency })),
        provisioningJobs: (maps.jobs[Number(u.id)] || []).map(j => ({ id:Number(j.id), type:j.job_type, status:j.status })),
      };
    });
    const counts = reportUsers.reduce((a, u) => { a[u.classification.toLowerCase()] += 1; return a; }, { real:0, test:0, uncertain:0 });
    const before = {
      users: users.length,
      testUsers: counts.test,
      realUsers: counts.real,
      uncertainUsers: counts.uncertain,
      subscriptions: subs.length,
      devices: devices.length,
      peers: peers.length,
      orders: orders.length,
      payments: payments.length,
      provisioningJobs: jobs.length,
    };
    console.log('STEA_ADMIN_CLASSIFICATION_REPORT ' + JSON.stringify({ before, after: before, testCandidates: reportUsers.filter(u => u.classification === 'TEST'), uncertainUsers: reportUsers.filter(u => u.classification === 'UNCERTAIN') }));
  } finally {
    await closePool(pool);
  }
})().catch((err) => { console.error(err); process.exit(2); });
`;

(async () => {
  const r = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`);
  if (r.statusCode !== 200) throw new Error('GET job HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 400));
  const existing = r.body;
  const image = existing.template?.template?.containers?.[0]?.image;
  const existingTaskTpl = existing.template.template || {};
  const env = existingTaskTpl.containers[0].env || [];
  const updateBody = {
    labels: { app: 'stea', role: 'admin-classification-report' },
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
          command: ['node', '-e'],
          args: [queryScript],
          env,
          resources: existingTaskTpl.containers[0].resources || { cpu: '1', memory: '512Mi' },
          volumeMounts: [{ name: CLOUD_SQL_VOLUME_NAME, mountPath: CLOUD_SQL_MOUNT_PATH }],
        }],
        volumes: [{ name: CLOUD_SQL_VOLUME_NAME, cloudSqlInstance: { instances: [CLOUD_SQL_CONNECTION] } }],
      },
    },
  };
  const patch = await api('PATCH', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`, updateBody);
  if (patch.statusCode < 200 || patch.statusCode >= 300) throw new Error('patch ' + JSON.stringify(patch.body).slice(0, 400));
  await waitOp(patch.body.name || patch.body.selfLink);
  const run = await api('POST', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}:run`, {});
  if (run.statusCode < 200 || run.statusCode >= 300) throw new Error('run ' + JSON.stringify(run.body).slice(0, 400));
  await waitOp(run.body.name || run.body.selfLink);
  console.log('Report job submitted. Read Cloud Run job logs for STEA_ADMIN_CLASSIFICATION_REPORT_START/END.');
})();
