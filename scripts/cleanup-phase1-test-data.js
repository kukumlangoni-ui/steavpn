#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * STEA VPN — Cleanup Phase 1 Acceptance Test Data
 *
 * Strictly removes rows that were created by Phase 1 automated acceptance runs
 * and that belong to the CONTROLLED test namespace:
 *
 *     stea-phase1-test+<tag>@stea.africa
 *
 * It NEVER removes:
 *   - stea.africa@gmail.com (owner account)
 *   - stea.africa@other.tld (anything)
 *   - stea-phase1-test without the +tag format
 *   - arbitrary real users of any domain
 *
 * DEFAULT MODE IS DRY RUN:
 *   node scripts/cleanup-phase1-test-data.js
 *     → prints counts it WOULD remove and exits 0.
 *
 * ONLY when the owner explicitly opts in with:
 *   node scripts/cleanup-phase1-test-data.js --confirm-delete-test-data
 *     → transactionally DELETES dependent rows, then the users themselves.
 *
 * Rollback on any failure; logs an audit trail of what was removed.
 */
'use strict';

const path = require('node:path');
const fs = require('node:fs');

// ---------------------------------------------------------------------------
// Minimal .env loader (matches migrate.js pattern)
// ---------------------------------------------------------------------------
function loadEnv() {
  const envPath = path.resolve(__dirname, '../.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadEnv();

const os = require('node:os');
const mysql = require('mysql2/promise');
const { loadConfig } = require('../services/master-api/config');

const TEST_EMAIL_PATTERN = /^stea-phase1-test\+[^@]+@stea\.africa$/i;
const DRY_RUN = !process.argv.includes('--confirm-delete-test-data');

function required(name) {
  const v = process.env[name];
  if (v === undefined || v === null) throw new Error(`Missing required env: ${name}`);
  return v;
}

function getDb() {
  // Match master-api/config.js DB construction logic so we work on both local
  // and GCP Cloud SQL environments.
  function defaultCloudSqlSocketPath() {
    const conn = process.env.CLOUD_SQL_CONNECTION_NAME;
    if (!conn) return undefined;
    if (
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.K_SERVICE ||
      process.env.K_CONFIGURATION ||
      process.env.K_REVISION ||
      process.env.NODE_ENV === 'production'
    ) {
      return '/cloudsql/' + conn;
    }
    return path.join(os.tmpdir(), 'cloudsql', conn);
  }
  const socketOverride = process.env.DB_SOCKET_PATH || defaultCloudSqlSocketPath();
  if (socketOverride) {
    return {
      user: required('DB_USER'),
      password: required('DB_PASSWORD'),
      database: required('DB_NAME'),
      socketPath: socketOverride,
    };
  }
  return {
    host: required('DB_HOST'),
    port: Number(process.env.DB_PORT || 3306),
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    database: required('DB_NAME'),
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
  };
}

function log(section, msg) {
  const ts = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const prefix = DRY_RUN ? '[DRY RUN]' : '[DELETE ]';
  console.log(`${prefix} ${ts}  [${section}]  ${msg}`);
}

function createPool(db) {
  return mysql.createPool({
    ...db,
    waitForConnections: true,
    connectionLimit: 2,
    queueLimit: 0,
  });
}

async function run() {
  console.log('\n===========================================================');
  console.log(' STEA VPN — Phase 1 Acceptance Test Data Cleanup');
  console.log(' Mode : ' + (DRY_RUN ? 'DRY RUN (safe, no changes)' : 'DELETE (requires explicit --confirm-delete-test-data)'));
  console.log(' Scope: ONLY emails matching  stea-phase1-test+<tag>@stea.africa');
  console.log('===========================================================\n');

  let _config;
  try {
    _config = loadConfig({ requireDatabase: true });
  } catch {
    // config.loadConfig throws if AUTH_SECRET missing, but this standalone script
    // only actually needs DB vars. Fallback to direct env DB load.
  }
  const db = getDb();
  const pool = createPool(db);

  // 1. Discover eligible users
  log('DISCOVER', 'Finding test users matching the controlled namespace…');
  const [allCandidateUsers] = await pool.execute(
    `SELECT id, email, role, created_at FROM users WHERE email REGEXP ? ORDER BY id ASC`,
    ['^stea-phase1-test\\+[^@]+@stea\\.africa$']
  );

  // Apply JavaScript-level double-check of the email pattern — never trust regex alone
  const eligible = [];
  const excluded = [];
  for (const u of allCandidateUsers) {
    if (TEST_EMAIL_PATTERN.test(String(u.email || ''))) {
      eligible.push(u);
    } else {
      excluded.push(u);
    }
  }

  if (excluded.length > 0) {
    log('DISCOVER', `Regex also matched ${excluded.length} rows outside JS pattern — EXCLUDED from action (safety net).`);
    for (const u of excluded) {
      console.log(`     → excluded id=${u.id} email=${u.email}`);
    }
  }

  log('DISCOVER', `Eligible users: ${eligible.length}`);
  if (eligible.length === 0) {
    console.log('\nNothing to clean. Bye.\n');
    await pool.end();
    process.exit(0);
  }

  const userIds = eligible.map((u) => u.id).join(',');

  // 2. COUNT dependent rows WITHOUT deleting
  const COUNT_QUERIES = [
    { key: 'users',                 sql: `SELECT COUNT(*) AS c FROM users WHERE id IN (${userIds})` },
    { key: 'orders',                sql: `SELECT COUNT(*) AS c FROM orders WHERE user_id IN (${userIds})` },
    { key: 'payments',              sql: `SELECT COUNT(*) AS c FROM payments WHERE user_id IN (${userIds})` },
    { key: 'subscriptions',         sql: `SELECT COUNT(*) AS c FROM subscriptions WHERE user_id IN (${userIds})` },
    { key: 'devices',               sql: `SELECT COUNT(*) AS c FROM devices WHERE user_id IN (${userIds})` },
    { key: 'provisioning_jobs',     sql: `SELECT COUNT(*) AS c FROM provisioning_jobs WHERE user_id IN (${userIds})` },
    { key: 'order_status_history',  sql: `SELECT COUNT(*) AS c FROM order_status_history osh JOIN orders o ON osh.order_id = o.id WHERE o.user_id IN (${userIds})` },
  ];

  const counts = {};
  for (const q of COUNT_QUERIES) {
    const [rows] = await pool.query(q.sql);
    counts[q.key] = Number(rows && rows[0] && rows[0].c ? rows[0].c : 0);
    log(' COUNT ', `${String(q.key).padEnd(22)} : ${counts[q.key]}`);
  }

  console.log('');
  log('SUMMARY', 'DRY-RUN REPORT (rows that match eligibility criteria):');
  console.log(`
    users ................... ${counts.users}
    orders .................. ${counts.orders}
    payments ................ ${counts.payments}
    subscriptions ........... ${counts.subscriptions}
    devices ................. ${counts.devices}
    provisioning_jobs ....... ${counts.provisioning_jobs}
    order_status_history .... ${counts.order_status_history}
  `);

  // Example list (just 5 email samples, safe non-sensitive)
  console.log(' Sample eligible emails:');
  for (const u of eligible.slice(0, 5)) {
    console.log(`   - id=${u.id}  email=${u.email}  role=${u.role}`);
  }
  if (eligible.length > 5) console.log(`   … and ${eligible.length - 5} more.`);

  if (DRY_RUN) {
    console.log(`
============================================================================
 Dry-run complete. No rows were modified.

 To REALLY delete these rows, re-run with the explicit confirmation flag:
     node scripts/cleanup-phase1-test-data.js --confirm-delete-test-data

 Notes:
   • Run is fully transactional. Any SQL failure triggers automatic ROLLBACK.
   • Row-level audit log is printed if you proceed.
   • Owner email stea.africa@gmail.com is NEVER a match for the test namespace.
   • After successful cleanup, only genuine owner/customer rows remain.
============================================================================
`);
    await pool.end();
    process.exit(0);
  }

  // -------------------------------------------------------------------------
  // 3. ACTUAL DELETE — transactional.
  // -------------------------------------------------------------------------
  log('AUDIT', 'Beginning TRANSACTIONAL delete of eligible rows.');
  const conn = await pool.getConnection();
  const audit = { removed: {}, failed: null, skipped: 0 };
  try {
    await conn.beginTransaction();

    const remove = async (table, sql, args) => {
      const [res] = await conn.query(sql, args);
      const affected = Number((res && res.affectedRows) || 0);
      audit.removed[table] = (audit.removed[table] || 0) + affected;
      log('DELETE', `${table} removed ${affected} rows.`);
      return affected;
    };

    // FK-safe delete order (children → parents)

    // order_status_history → via orders
    await remove(
      'order_status_history',
      `DELETE osh FROM order_status_history osh
         JOIN orders o ON osh.order_id = o.id
        WHERE o.user_id IN (${userIds})`
    );

    // payments (FK user_id, order_id)
    await remove('payments', `DELETE FROM payments WHERE user_id IN (${userIds})`);

    // provisioning_jobs (FK user_id, subscription_id, device_id)
    await remove('provisioning_jobs', `DELETE FROM provisioning_jobs WHERE user_id IN (${userIds})`);

    // devices (FK user_id, subscription_id)
    await remove('devices', `DELETE FROM devices WHERE user_id IN (${userIds})`);

    // subscriptions (FK user_id)
    await remove('subscriptions', `DELETE FROM subscriptions WHERE user_id IN (${userIds})`);

    // orders (FK user_id)
    await remove('orders', `DELETE FROM orders WHERE user_id IN (${userIds})`);

    // users — LAST, after all dependents.
    // Double check emails against pattern at SQL-time too — belt and suspenders.
    const [userDel] = await conn.query(
      `DELETE FROM users WHERE id IN (${userIds}) AND email REGEXP ?`,
      ['^stea-phase1-test\\+[^@]+@stea\\.africa$']
    );
    const actuallyRemovedUsers = Number((userDel && userDel.affectedRows) || 0);
    audit.removed.users = actuallyRemovedUsers;
    log('DELETE', `users removed ${actuallyRemovedUsers} rows.`);

    if (actuallyRemovedUsers !== eligible.length) {
      throw new Error(
        `User delete mismatch: expected to remove ${eligible.length} users, but removed ${actuallyRemovedUsers}. Rolling back as safety.`
      );
    }

    // Verify FK consistency: no orphaned user references in tables.
    // (Cheap belt-and-suspenders — MySQL FK rules would already block this.)
    const orphanChecks = [
      ['orders', 'user_id'],
      ['payments', 'user_id'],
      ['subscriptions', 'user_id'],
      ['devices', 'user_id'],
      ['provisioning_jobs', 'user_id'],
    ];
    for (const [table, col] of orphanChecks) {
      const [rows] = await conn.query(
        `SELECT COUNT(*) AS c FROM ${table} WHERE ${col} IN (${userIds})`
      );
      const orphans = Number(rows && rows[0] && rows[0].c ? rows[0].c : 0);
      if (orphans > 0) {
        throw new Error(`Orphaned rows remain after delete: ${table}.${col} — ${orphans} rows. Rolling back.`);
      }
    }

    await conn.commit();
    log('AUDIT', 'COMMIT. Transaction succeeded.\n');

    console.log('\n===========================================================');
    console.log(' DELETE SUCCESS — final audit counts');
    console.log('===========================================================');
    for (const k of Object.keys(counts)) {
      const removed = audit.removed[k] || 0;
      const marker = removed === counts[k] ? '✓' : '!';
      console.log(`   ${marker}  ${String(k).padEnd(22)} : ${removed} removed  (expected ${counts[k]})`);
    }
    console.log('');
  } catch (err) {
    log('AUDIT', `ROLLBACK triggered: ${err && err.message ? err.message : String(err)}`);
    audit.failed = err && err.message ? err.message : String(err);
    try {
      await conn.rollback();
      log('AUDIT', 'ROLLBACK completed. No rows were modified.');
    } catch (rbErr) {
      log('AUDIT', `ROLLBACK itself failed. Manual investigation required: ${rbErr.message}`);
    }
    console.error(err);
    conn.release();
    await pool.end();
    process.exit(1);
  } finally {
    try { conn.release(); } catch {}
  }

  await pool.end();
  process.exit(0);
}

run().catch((err) => {
  console.error('FATAL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
