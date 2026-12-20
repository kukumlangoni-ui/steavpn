#!/usr/bin/env node
'use strict';
/** STEP 4+5: Create Cloud SQL instance + DB + user + secrets. Masked output. */
const crypto = require('crypto');
const { api, PROJECT, REGION, ZONE } = require('./gcp');

const INSTANCE = process.env.STEA_SQL_INSTANCE || 'steavpn-prod';
const DB_USER = 'steavpn_app';
const DB_NAME = 'steavpn';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function sqlWaitOp(opName) {
  const id = opName.split('/').pop();
  const t0 = Date.now();
  while (Date.now() - t0 < 15 * 60 * 1000) {
    const p = await api('GET', 'sqladmin', `/v1/projects/${PROJECT}/operations/${id}`, null);
    const st = p.body?.status;
    process.stdout.write('.');
    if (st === 'DONE') {
      process.stdout.write(' ');
      if (p.body?.error) throw new Error('SQL operation error: ' + JSON.stringify(p.body.error));
      return p.body;
    }
    await sleep(5000);
  }
  throw new Error('sqlWaitOp timeout');
}

async function ensureSecret(name, value) {
  const exists = await api('GET', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${name}`, null);
  if (exists.statusCode === 404) {
    const r = await api('POST', 'secretmanager', `/v1/projects/${PROJECT}/secrets?secretId=${name}`, {
      replication: { automatic: {} },
      labels: { app: 'steavpn', phase: '0_7' },
    });
    if (r.statusCode >= 300 && r.statusCode !== 409) {
      throw new Error(`Secret ${name} create failed: HTTP ${r.statusCode} ` + (r.body?.error?.message || ''));
    }
  }
  const rv = await api('POST', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${name}:addVersion`, {
    payload: { data: Buffer.from(value, 'utf8').toString('base64') },
  });
  if (rv.statusCode !== 200) throw new Error(`Secret ${name} addVersion failed: HTTP ${rv.statusCode}`);
}

function mask(s) {
  if (!s) return '';
  const p = Math.max(3, Math.min(6, Math.floor(s.length / 6)));
  return s.slice(0, p) + '•••' + s.slice(-p) + ` (len=${s.length})`;
}

(async () => {
  // Generate values
  const DB_PW = crypto.randomBytes(32).toString('base64url');
  const AUTH_SECRET = crypto.randomBytes(64).toString('base64url');
  const SESSION_SECRET = crypto.randomBytes(64).toString('base64url');
  const BOOTSTRAP_PW = crypto.randomBytes(24).toString('base64url');
  const BOOTSTRAP_EMAIL = 'stea.africa@gmail.com';

  console.log('STEP 4+5: Cloud SQL + Secret Manager on', PROJECT);
  console.log('Generated values (masked; stored in Secret Manager only):');
  console.log('  DB_PASSWORD         :', mask(DB_PW));
  console.log('  AUTH_SECRET         :', mask(AUTH_SECRET));
  console.log('  SESSION_SECRET      :', mask(SESSION_SECRET));
  console.log('  BOOTSTRAP_PASSWORD  :', mask(BOOTSTRAP_PW));
  console.log('  BOOTSTRAP_EMAIL     :', BOOTSTRAP_EMAIL);

  // Step 5a: write initial secret versions (we'll overwrite cloudsql-conn after instance creation)
  const secrets = [
    ['steavpn-auth-secret', AUTH_SECRET],
    ['steavpn-db-password', DB_PW],
    ['steavpn-db-user', DB_USER],
    ['steavpn-db-name', DB_NAME],
    ['steavpn-session-secret', SESSION_SECRET],
    ['steavpn-admin-bootstrap-email', BOOTSTRAP_EMAIL],
    ['steavpn-admin-bootstrap-password', BOOTSTRAP_PW],
  ];
  for (const [n, v] of secrets) {
    await ensureSecret(n, v);
    console.log('  secret', n, '→ v1 (stored)');
  }

  // Step 4: create Cloud SQL instance
  console.log('\nCreating Cloud SQL instance', INSTANCE, '(~3-8 min)...');
  const createBody = {
    name: INSTANCE,
    databaseVersion: 'MYSQL_8_0',
    region: REGION,
    gceZone: ZONE,
    settings: {
      tier: 'db-f1-micro',
      storageSettings: { type: 'PD_HDD', capacity: '10', enableAutomaticStorageIncrease: false },
      availabilityType: 'ZONAL',
      backupConfiguration: {
        enabled: true,
        startTime: '07:00',
        pointInTimeRecoveryEnabled: false,
        backupRetentionSettings: { retainedBackups: 7, retentionUnit: 'COUNT' },
      },
      ipConfiguration: {
        ipv4Enabled: true,
        privateNetwork: null,
        authorizedNetworks: [],
        requireSsl: true,
      },
      dataDiskType: 'PD_HDD',
      dataDiskSizeGb: '10',
      pricingPlan: 'PER_USE',
      userLabels: { app: 'steavpn', phase: '0_7' },
    },
  };
  const cr = await api('POST', 'sqladmin', `/v1/projects/${PROJECT}/instances`, createBody);
  if (cr.statusCode >= 400) {
    console.error('Cloud SQL create failed HTTP', cr.statusCode);
    console.error(JSON.stringify(cr.body).slice(0, 800));
    process.exit(2);
  }
  await sqlWaitOp(cr.body.name);
  console.log('INSTANCE READY');

  const get = await api('GET', 'sqladmin', `/v1/projects/${PROJECT}/instances/${INSTANCE}`, null);
  const CONN_NAME = get.body.connectionName;
  console.log('  connectionName    :', CONN_NAME);
  console.log('  tier              :', get.body.settings?.tier);
  console.log('  zone              :', get.body.gceZone);
  console.log('  dbVersion         :', get.body.databaseVersion);
  console.log('  disk              :', get.body.settings?.dataDiskSizeGb, get.body.settings?.dataDiskType);
  console.log('  authorizedNetworks:', (get.body.settings?.ipConfiguration?.authorizedNetworks || []).length, '(NONE)');
  const ipFirst = (get.body.ipAddresses || []).find(a => a.type === 'PRIMARY');
  console.log('  primary IP        :', ipFirst ? `${ipFirst.ipAddress.split('.')[0]}.${ipFirst.ipAddress.split('.')[1]}.x.x (no inbound allowed)` : 'none');

  await ensureSecret('steavpn-cloudsql-connection', CONN_NAME);
  console.log('  secret steavpn-cloudsql-connection → stored');

  // Create DATABASE
  console.log('\nCreating database', DB_NAME, '(utf8mb4)...');
  const dr = await api('POST', 'sqladmin', `/v1/projects/${PROJECT}/instances/${INSTANCE}/databases`, {
    name: DB_NAME, charset: 'utf8mb4', collation: 'utf8mb4_0900_ai_ci',
  });
  if (dr.statusCode < 300) { await sqlWaitOp(dr.body.name); console.log('  DATABASE READY'); }
  else { console.error('createDB failed:', JSON.stringify(dr.body).slice(0, 300)); process.exit(3); }

  console.log('\n✅ Step 4+5 partial success:');
  console.log('  Cloud SQL instance created, DB created, 8 secrets written.');
  console.log('  DB user steavpn_app will be created (with proper per-DB grants) in Step 8');
  console.log('  via a secure Cloud Run migration job using Cloud SQL socket (no public DB).');
  console.log('CONN_NAME=' + CONN_NAME);
})().catch(e => { console.error('\nFATAL:', e.message || e); process.exit(1); });
