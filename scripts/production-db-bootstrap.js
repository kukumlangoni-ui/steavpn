#!/usr/bin/env node
'use strict';
/**
 * STEA VPN — Production DB bootstrap/repair + verification (Phase 0.7 recovery).
 *
 * Runs INSIDE a Cloud Run Job container where the Cloud SQL Auth Proxy sidecar
 * mounts the instance socket at /cloudsql/<INSTANCE_CONNECTION_NAME>.
 *
 * Uses mysql2 over the Unix socket only — no shell SQL, no secret interpolation,
 * no TLS (Unix socket connections are local; instance still has requireSsl for TCP).
 *
 * Modes:
 *   bootstrap  — privileged (root) repair: ensure DB `steavpn` exists, ensure user
 *                `steavpn_app` exists with ALL PRIVILEGES on `steavpn`.*.
 *   verify     — app-user safe SELECTs: schema_migrations / tables / superAdmin
 *                sanity (never prints password_hash).
 *
 * Required env (injected by Cloud Run via Secret Manager secretKeyRef):
 *   CLOUD_SQL_CONNECTION_NAME, DB_USER, DB_PASSWORD, DB_NAME
 *   ROOT_DB_PASSWORD  (bootstrap mode only)
 */

const mysql = require('mysql2/promise');

function escapeId(s) { return '`' + String(s).replace(/`/g, '``') + '`'; }

const CONN_NAME = process.env.CLOUD_SQL_CONNECTION_NAME;
const DB_USER = process.env.DB_USER || 'steavpn_app';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_NAME = process.env.DB_NAME || 'steavpn';
const ROOT_PASSWORD = process.env.ROOT_DB_PASSWORD || '';

function socketPath() {
  if (!CONN_NAME) throw new Error('CLOUD_SQL_CONNECTION_NAME is not set');
  return '/cloudsql/' + CONN_NAME;
}

async function waitForSocket(fs, p, tries = 15) {
  for (let i = 0; i < tries; i++) {
    try {
      const st = fs.statSync(p);
      if (st.isSocket()) return;
    } catch (_) { /* not yet */ }
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error('Cloud SQL socket never appeared at ' + p);
}

async function bootstrap() {
  const fs = require('node:fs');
  const socket = socketPath();
  await waitForSocket(fs, socket);
  if (!ROOT_PASSWORD) throw new Error('ROOT_DB_PASSWORD is required for bootstrap mode');

  // Privileged connection as root over the Unix socket (no database selected yet).
  const root = await mysql.createConnection({
    socketPath: socket,
    user: 'root',
    password: ROOT_PASSWORD,
    // Unix socket is local to the container; TLS is not applicable here.
    ssl: undefined,
    connectTimeout: 10000,
  });

  try {
    // 1. Ensure database exists.
    await root.execute(
      'CREATE DATABASE IF NOT EXISTS ' + escapeId(DB_NAME) + ' CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci'
    );
    console.log('[bootstrap] database ensured:', DB_NAME);

    // 2. Ensure app user exists. Rotate password to the Secret Manager value.
    //    DDL (CREATE/ALTER USER) does not accept prepared-statement placeholders,
    //    so we use mysql.escape() to safely inline the password value.
    const esc = require('mysql2').escape;
    await root.execute('CREATE USER IF NOT EXISTS ' + escapeId(DB_USER) + '@`%`');
    await root.execute('ALTER USER ' + escapeId(DB_USER) + '@`%` IDENTIFIED BY ' + esc(DB_PASSWORD));
    console.log('[bootstrap] app user ensured:', DB_USER);

    // 3. Grants on the application database only.
    await root.execute('GRANT ALL PRIVILEGES ON ' + escapeId(DB_NAME) + '.* TO ' + escapeId(DB_USER) + '@`%`');
    await root.execute('FLUSH PRIVILEGES');
    console.log('[bootstrap] grants applied on ' + DB_NAME + '.*');
  } finally {
    await root.end();
  }

  // 4. Prove the app credential works end-to-end.
  const app = await mysql.createConnection({
    socketPath: socket,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    connectTimeout: 10000,
  });
  try {
    const [rows] = await app.execute('SELECT 1 AS ok');
    if (rows[0].ok !== 1) throw new Error('app user SELECT 1 failed');
    console.log('[bootstrap] app user connection verified (SELECT 1)');
  } finally {
    await app.end();
  }
  console.log('[bootstrap] DONE');
}

async function verify() {
  const fs = require('node:fs');
  const socket = socketPath();
  await waitForSocket(fs, socket);

  const conn = await mysql.createConnection({
    socketPath: socket,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    connectTimeout: 10000,
  });
  try {
    const [migs] = await conn.execute('SELECT version, name FROM schema_migrations ORDER BY version');
    console.log('[verify] schema_migrations rows=' + migs.length);
    for (const m of migs) console.log('  - ' + m.version + ' ' + m.name);

    const [tables] = await conn.execute(
      "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME",
      [DB_NAME]
    );
    console.log('[verify] tables:', tables.map(t => t.TABLE_NAME).join(', '));

    const [users] = await conn.execute(
      "SELECT email, role, status, auth_version, (password_hash IS NOT NULL AND password_hash <> '') AS has_hash FROM users WHERE email = ?",
      ['stea.africa@gmail.com']
    );
    console.log('[verify] superAdmin rows=' + users.length);
    for (const u of users) {
      console.log('  email=' + u.email, 'role=' + u.role, 'status=' + u.status,
        'auth_version=' + u.auth_version, 'has_hash=' + (u.has_hash ? 'yes' : 'NO'));
    }

    const [audit] = await conn.execute(
      "SELECT COUNT(*) AS c FROM audit_logs WHERE event_type = 'SUPERADMIN_BOOTSTRAPPED'"
    );
    console.log('[verify] SUPERADMIN_BOOTSTRAPPED audit rows=' + audit[0].c);
  } finally {
    await conn.end();
  }
}

(async () => {
  const mode = process.argv[2] || 'verify';
  if (mode === 'bootstrap') return bootstrap();
  if (mode === 'verify') return verify();
  console.error('usage: production-db-bootstrap.js [bootstrap|verify]');
  process.exit(2);
})().catch(e => {
  // Never print credential — only the message.
  console.error('[production-db-bootstrap] FAILED:', e.message);
  process.exit(1);
});
