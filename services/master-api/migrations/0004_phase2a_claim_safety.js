#!/usr/bin/env node
'use strict';
/**
 * 0004_phase2a_claim_safety.js — follow-up drift & safety migration.
 *
 * Minimal additive-only changes:
 * 1. Add provisioning_jobs.node_code_assignment VARCHAR(32) NULL
 *    + index — used to target pending jobs to a specific node by code, and to
 *      permanently lock LEGACY rows from being claimed accidentally when
 *      Phase 2 agent boots.
 * 2. Add provisioning_jobs.attempted_by_node JSON NULL — audit of which nodes
 *    tried a job (kept as JSON for flexibility; nullable to keep row small).
 * 3. Add provisioning_jobs.dry_run + meta + wg_peer_id_snapshot + node_id cols if missing.
 * 4. Ensure vpn_nodes operational columns exist (if 0003 missed them).
 *
 * Invoked by scripts/migrate.js inside a transaction as:
 *   m.up({ pool, conn, log, mysql }) — uses the provided conn so DDL + the
 *   schema_migrations INSERT happen on the same connection (and same pool,
 *   which we do NOT close — migrate.js owns pool lifecycle).
 *
 * When run stand-alone (require.main === module), builds its own temp pool,
 * acquires one connection, runs work, releases, ends pool, and exits.
 */
exports.version = '0004';
exports.name = 'phase2a_claim_safety';
const path = require('node:path');
const { getPool, buildDatabaseConfig } = require(path.resolve(__dirname, '../src/db'));

async function columnExists(db, table, column) {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  return Number(rows[0]?.c || 0) > 0;
}
async function indexExists(db, table, indexName) {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, indexName],
  );
  return Number(rows[0]?.c || 0) > 0;
}
async function jobAdd(db, table, col, def) {
  if (await columnExists(db, table, col)) return /* exists — noop */;
  await db.query(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
async function ensureIndex(db, table, indexName, cols, opts = '') {
  if (await indexExists(db, table, indexName)) return;
  await db.query(`CREATE INDEX ${indexName} ON ${table} (${cols}) ${opts}`);
}

async function applyChanges(conn, log) {
  log('adding provisioning_jobs.node_code_assignment + attempted_by_node + dry_run + meta + wg_peer_id_snapshot + node_id');
  await jobAdd(conn, 'provisioning_jobs', 'node_code_assignment', 'VARCHAR(32) NULL');
  await jobAdd(conn, 'provisioning_jobs', 'attempted_by_node', 'JSON NULL');
  await jobAdd(conn, 'provisioning_jobs', 'dry_run', 'TINYINT(1) NOT NULL DEFAULT 0');
  await jobAdd(conn, 'provisioning_jobs', 'meta', 'JSON NULL');
  await jobAdd(conn, 'provisioning_jobs', 'wg_peer_id_snapshot', 'VARCHAR(64) NULL');
  await jobAdd(conn, 'provisioning_jobs', 'node_id', 'BIGINT UNSIGNED NULL');
  await ensureIndex(conn, 'provisioning_jobs', 'ix_jobs_node_code_assignment', 'node_code_assignment, status, lease_expires_at');
  await ensureIndex(conn, 'provisioning_jobs', 'ix_jobs_dry_run', 'dry_run, status');
  await ensureIndex(conn, 'provisioning_jobs', 'ix_jobs_node_status', 'node_id, status, lease_expires_at');

  log('extending vpn_nodes operational columns (if missing)');
  await jobAdd(conn, 'vpn_nodes', 'public_hostname', 'VARCHAR(255) NULL');
  await jobAdd(conn, 'vpn_nodes', 'wireguard_port', 'INT UNSIGNED NULL');
  await jobAdd(conn, 'vpn_nodes', 'protocol', "ENUM('wireguard') NULL");
  await jobAdd(conn, 'vpn_nodes', 'description', 'VARCHAR(500) NULL');
  await jobAdd(conn, 'vpn_nodes', 'agent_version', 'VARCHAR(32) NULL');
  await jobAdd(conn, 'vpn_nodes', 'node_secret_version', 'INT UNSIGNED NULL DEFAULT 1');

  // --- Phase 2 schema drift vs Phase 1 baseline ---
  // Some Phase 1 deployments are missing newer columns that the seed-dryrun
  // / Phase 2 code expects. Add them idempotently (columnExists is cheap).
  log('adding subscriptions.renewal_token + meta + auto_renewal_enabled (if missing)');
  await jobAdd(conn, 'subscriptions', 'renewal_token', 'VARCHAR(128) NULL');
  await jobAdd(conn, 'subscriptions', 'meta', 'JSON NULL');
  await jobAdd(conn, 'subscriptions', 'auto_renewal_enabled', 'TINYINT(1) NOT NULL DEFAULT 0');
  await jobAdd(conn, 'subscriptions', 'next_renewal_at', 'DATETIME(6) NULL');

  log('adding orders.payment_provider + payment_ref + duration_months + bandwidth_gb (if missing)');
  await jobAdd(conn, 'orders', 'payment_provider', 'VARCHAR(64) NULL');
  await jobAdd(conn, 'orders', 'payment_ref', 'VARCHAR(255) NULL');
  await jobAdd(conn, 'orders', 'duration_months', 'INT UNSIGNED NULL');
  await jobAdd(conn, 'orders', 'bandwidth_gb', 'INT UNSIGNED NULL');

  log('adding vpn_devices.meta + platform extended (if missing)');
  await jobAdd(conn, 'vpn_devices', 'meta', 'JSON NULL');
  await jobAdd(conn, 'vpn_devices', 'node_assignment', 'VARCHAR(32) NULL');
}

/**
 * Accepts either (logFn) — stand-alone mode — OR ({ pool, conn, log }) from
 * the migrate framework (preferred and used inside runInTransaction).
 */
async function up(arg0, _unused_log) {
  // Normalize args: allow legacy signature up(log) OR up({ pool, conn, log }).
  const t = typeof arg0;
  let conn = null;
  let pool = null;
  let log = _unused_log;
  let ownedPool = false;
  let ownedConn = false;
  if (t === 'function') {
    log = arg0;
    const cfg = buildDatabaseConfig();
    pool = getPool(cfg);
    ownedPool = true;
    conn = await pool.getConnection();
    ownedConn = true;
  } else if (arg0 && typeof arg0 === 'object') {
    pool = arg0.pool || null;
    conn = arg0.conn || null;
    log = typeof arg0.log === 'function' ? arg0.log : (msg => process.stdout.write(String(msg) + '\n'));
    if (!conn && pool) {
      conn = await pool.getConnection();
      ownedConn = true;
    }
  } else {
    throw new Error('migration up() expected ({pool,conn,log}|log)');
  }
  try {
    await applyChanges(conn, log);
  } finally {
    if (ownedConn && conn) { try { conn.release(); } catch (_) {} }
    if (ownedPool && pool) { try { await pool.end(); } catch (_) {} }
  }
}

exports.up = up;

if (require.main === module) {
  up(m => console.log('[0004]', m)).then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
}
