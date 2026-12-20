#!/usr/bin/env node
'use strict';
/**
 * STEA VPN — Migration runner (safe, minimal, forward-only).
 *
 * Usage:
 *   node scripts/migrate.js                # apply pending migrations
 *   node scripts/migrate.js status         # show all migrations + status
 *   node scripts/migrate.js create -- --name <short>  # create next empty migration file (dev helper)
 *
 * Migrations are *.js files in services/master-api/migrations/.
 * Each exports:
 *   exports.version = '0001'               # zero-padded sort key
 *   exports.name    = '...'                # descriptive identifier
 *   exports.up = async ({pool, log}) => {} # DDL + DML in a managed transaction where appropriate
 *
 * No automatic DOWN rollbacks are provided (Phase 0.6 requirement: "Do not
 * create an unsafe automatic destructive rollback command.")
 */

const path = require('node:path');
const fs = require('node:fs');

function loadEnv() {
  const envPath = path.resolve(__dirname, '../.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#')) continue;
    const i = line.indexOf('='); if (i < 1) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadEnv();

const MIGRATIONS_DIR = path.resolve(__dirname, '../services/master-api/migrations');
if (!fs.existsSync(MIGRATIONS_DIR)) fs.mkdirSync(MIGRATIONS_DIR, { recursive: true });

function collectMigrations() {
  return fs.readdirSync(MIGRATIONS_DIR)
    .filter(f => /\.js$/.test(f))
    // Ignore macOS AppleDouble resource forks (._<filename>.js) and other dotfiles
    .filter(f => !f.startsWith('.'))
    .map(f => {
      const mod = require(path.join(MIGRATIONS_DIR, f));
      if (typeof mod.version !== 'string' || !mod.version) throw new Error('Migration missing version: ' + f);
      if (typeof mod.up !== 'function') throw new Error('Migration missing up(): ' + f);
      return {
        file: f,
        version: mod.version,
        name: mod.name || f.replace(/\.js$/, ''),
        up: mod.up,
      };
    })
    .sort((a, b) => a.version.localeCompare(b.version));
}

async function ensureMigrationsTable(pool) {
  // Use CREATE TABLE IF NOT EXISTS so this script is idempotent and safe on first run.
  await pool.execute(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version    VARCHAR(16)  PRIMARY KEY,
       name       VARCHAR(255) NOT NULL,
       applied_at DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
}

async function appliedSet(pool) {
  const [rows] = await pool.execute('SELECT version, name, applied_at FROM schema_migrations ORDER BY version');
  const map = new Map();
  for (const r of rows) map.set(r.version, r);
  return { rows, map };
}

async function runInTransaction(pool, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    try {
      await fn(conn);
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    }
  } finally {
    conn.release();
  }
}

async function cmdMigrate() {
  const { getPool, healthCheck, closePool } = require('../services/master-api/src/db');
  const pool = getPool();
  try {
    await healthCheck(pool);
    await ensureMigrationsTable(pool);
    const migrations = collectMigrations();
    const { map } = await appliedSet(pool);

    let applied = 0;
    for (const m of migrations) {
      if (map.has(m.version)) continue;
      const log = (...lines) => console.log('[migrate] ' + m.version + ' ' + m.name + ':', ...lines);
      log('applying…');
      try {
        await runInTransaction(pool, async (conn) => {
          await m.up({ pool, conn, log, mysql: require('mysql2/promise') });
          await conn.execute(
            `INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, UTC_TIMESTAMP(6))`,
            [m.version, m.name]
          );
        });
        log('OK');
        applied++;
      } catch (e) {
        log('FAILED:', e.message);
        console.error('\nMigration ' + m.version + ' failed. Database rolled back this migration\'s transaction,');
        console.error('but manual review is required. Restore from last known-good backup before retrying.');
        process.exit(4);
      }
    }

    console.log('[migrate] done. applied=' + applied + ' pending=0 total=' + migrations.length);
    const { rows } = await appliedSet(pool);
    for (const r of rows) console.log('  - ' + r.version + '  ' + r.name + '  @ ' + String(r.applied_at));
  } finally {
    await closePool(pool);
  }
}

async function cmdStatus() {
  const migrations = collectMigrations();
  let pool, map = new Map(), rows = [];
  try {
    const { getPool, healthCheck, closePool } = require('../services/master-api/src/db');
    pool = getPool();
    await healthCheck(pool);
    await ensureMigrationsTable(pool);
    ({ map, rows } = await appliedSet(pool));
    await closePool(pool);
  } catch (e) {
    console.log('[status] could not connect to database. Showing migrations on disk only: ' + e.code || e.message);
    if (pool) { const { closePool } = require('../services/master-api/src/db'); await closePool(pool).catch(() => {}); }
  }

  console.log('Migrations on disk: ' + migrations.length);
  if (rows.length) console.log('Applied in database: ' + rows.length);
  console.log('');
  console.log('VERSION  NAME                                  STATUS          APPLIED');
  console.log('-------  ------------------------------------  --------------  --------------------------');
  for (const m of migrations) {
    const r = map.get(m.version);
    const status = r ? 'APPLIED' : 'PENDING';
    const at = r ? String(r.applied_at) : '—';
    console.log((m.version + '  ').padEnd(9, ' ') + (m.name.padEnd(36, ' ').slice(0, 36)) + '  ' + status.padEnd(14) + at);
  }
}

async function cmdCreate(name) {
  const onDisk = collectMigrations();
  const next = String(onDisk.length + 1).padStart(4, '0');
  const safeName = String(name || 'unnamed').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 48) || 'migration';
  const file = path.join(MIGRATIONS_DIR, `${next}_${safeName}.js`);
  const content = [
    `'use strict';`,
    ``,
    `exports.version = '${next}';`,
    `exports.name = '${safeName}';`,
    ``,
    `exports.up = async ({ pool, conn, log }) => {`,
    `  // Use conn for DDL within the migration transaction (pool shared).`,
    `  // await conn.execute('CREATE TABLE ...');`,
    `};`,
    ``,
  ].join('\n');
  fs.writeFileSync(file, content, 'utf8');
  console.log('[migrate create] wrote ' + file);
}

async function main() {
  const argv = process.argv.slice(2);
  const sub = argv[0] || 'migrate';
  if (sub === 'status') return cmdStatus();
  if (sub === 'migrate') return cmdMigrate();
  if (sub === 'create') {
    let name = 'migration';
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--name' && argv[i + 1]) name = argv[i + 1];
    }
    return cmdCreate(name);
  }
  console.error('Usage: migrate.js [migrate|status|create --name X]');
  process.exit(2);
}

main().catch((e) => {
  console.error('migrate command failed:', e.message);
  if (e && e.stack) console.error('stack:', e.stack.split('\n').slice(0, 12).join('\n'));
  process.exit(1);
});
