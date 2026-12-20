#!/usr/bin/env node
'use strict';
/**
 * STEA VPN — Read-only database inventory.
 *
 * SAFETY: This script performs only SELECT / SHOW / INFORMATION_SCHEMA queries.
 * It NEVER executes INSERT/UPDATE/DELETE/ALTER/DROP/TRUNCATE/CREATE.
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

async function main() {
  const mysql = require('mysql2/promise');
  const host = process.env.DB_HOST || 'localhost';
  const port = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  const database = process.env.DB_NAME || '';

  const out = [];
  const log = (s = '') => out.push(s);

  log('# STEA VPN Database Inventory');
  log('');
  log(`Generated: ${new Date().toISOString()}`);
  log('');
  log('Query mode: READ-ONLY (SELECT / SHOW only)');
  log('');

  let conn;
  try {
    conn = await mysql.createConnection({
      host, port, user, password,
      database: database || undefined,
      connectTimeout: 6000,
    });
  } catch (e) {
    log('## Connection Result');
    log('');
    log(`**FAILED** to connect to database.`);
    log('');
    log('- Host: ' + host);
    log('- Port: ' + port);
    log('- User: ' + user);
    log('- Database requested: ' + (database || '(none)'));
    log('- Error code: `' + (e.code || 'UNKNOWN') + '`');
    log('');
    log('## NO EXISTING LIVE DATABASE FOUND');
    log('');
    log('No connection could be made at inventory time. This environment either:');
    log('1. Has no database server running yet (Phase 0.6 STATE C).');
    log('2. Has incomplete credentials (STATE D).');
    log('3. Requires network/VPN access not currently available (STATE B).');
    log('');
    writeDoc(out.join('\n'));
    process.exit(0);
  }

  try {
    log('## Connection');
    log('');
    log('- Host: ' + host);
    log('- Port: ' + port);
    log('- User: ' + user);
    const [[versionRow]] = await conn.execute('SELECT VERSION() AS v, NOW(6) AS ts, CURRENT_USER() AS me');
    log('- Server version: `' + String(versionRow.v) + '`');
    log('- Current user: `' + String(versionRow.me) + '`');
    log('- Connection time: `' + String(versionRow.ts) + '`');

    if (!database) {
      const [dbs] = await conn.query('SHOW DATABASES');
      log('');
      log('## Databases (no schema selected)');
      log('');
      for (const r of dbs) {
        for (const k in r) log('- `' + String(r[k]) + '`');
      }
      writeDoc(out.join('\n'));
      return;
    }

    log('- Selected database: `' + database + '`');
    const [[dbCheck]] = await conn.execute('SELECT DATABASE() AS selected_db, @@global.time_zone AS tz, @@session.time_zone AS stz');
    log('- Session DB context: `' + String(dbCheck.selected_db) + '`');
    log('- Global tz: `' + String(dbCheck.tz) + '`; Session tz: `' + String(dbCheck.stz) + '`');

    await conn.query("SET SESSION time_zone = '+00:00'");

    log('');
    log('## Tables');
    log('');
    const [tables] = await conn.query('SHOW FULL TABLES FROM `' + database + '` WHERE Table_type = ?', ['BASE TABLE']);
    const tableNames = tables.map((r) => { const k = Object.keys(r)[0]; return r[k]; }).sort();
    if (!tableNames.length) {
      log('_No user tables present._');
    } else {
      log('| Table | Rows (approx) | Engine | Collation |');
      log('|---|---|---|---|');
      for (const t of tableNames) {
        // Approximate row count from information_schema only — no SELECT COUNT(*) on huge production tables
        const [[row]] = await conn.execute(
          'SELECT TABLE_ROWS, ENGINE, TABLE_COLLATION ' +
          'FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? LIMIT 1',
          [database, t]
        );
        log('| `' + t + '` | ' +
            (row ? (row.TABLE_ROWS == null ? 'NULL' : Number(row.TABLE_ROWS).toLocaleString()) : 'n/a') + ' | ' +
            (row ? String(row.ENGINE || '') : '') + ' | ' +
            (row ? String(row.TABLE_COLLATION || '') : '') + ' |');
      }
    }

    for (const t of tableNames) {
      log('');
      log('### Table `' + t + '`');
      log('');
      const [cols] = await conn.execute(
        'SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY, COLUMN_DEFAULT, EXTRA ' +
        'FROM INFORMATION_SCHEMA.COLUMNS ' +
        'WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
        [database, t]
      );
      log('#### Columns');
      log('');
      log('| Name | Type | Nullable | Key | Default | Extra |');
      log('|---|---|---|---|---|---|');
      for (const c of cols) {
        log('| `' + String(c.COLUMN_NAME) + '` | ' +
            String(c.COLUMN_TYPE) + ' | ' +
            String(c.IS_NULLABLE) + ' | ' +
            String(c.COLUMN_KEY || '') + ' | ' +
            (c.COLUMN_DEFAULT === null ? 'NULL' : String(c.COLUMN_DEFAULT)) + ' | ' +
            String(c.EXTRA || '') + ' |');
      }

      const [indexes] = await conn.execute(
        'SELECT INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME, NULLABLE ' +
        'FROM INFORMATION_SCHEMA.STATISTICS ' +
        'WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY INDEX_NAME, SEQ_IN_INDEX',
        [database, t]
      );
      log('');
      log('#### Indexes');
      log('');
      if (!indexes.length) {
        log('_No explicit indexes reported._');
      } else {
        log('| Index | Unique | Columns |');
        log('|---|---|---|');
        const grouped = new Map();
        for (const i of indexes) {
          const key = String(i.INDEX_NAME);
          if (!grouped.has(key)) grouped.set(key, { unique: Number(i.NON_UNIQUE) === 0, cols: [] });
          grouped.get(key).cols.push(String(i.COLUMN_NAME));
        }
        for (const [name, info] of grouped.entries()) {
          log('| `' + name + '` | ' + (info.unique ? 'Yes' : 'No') + ' | ' + info.cols.join(', ') + ' |');
        }
      }

      const [fks] = await conn.execute(
        'SELECT CONSTRAINT_NAME, TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME ' +
        'FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE ' +
        'WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL ' +
        'ORDER BY CONSTRAINT_NAME, ORDINAL_POSITION',
        [database, t]
      );
      if (fks.length) {
        log('');
        log('#### Foreign Keys');
        log('');
        log('| Constraint | Column | References |');
        log('|---|---|---|');
        for (const f of fks) {
          log('| `' + String(f.CONSTRAINT_NAME) + '` | ' +
              String(f.COLUMN_NAME) + ' | `' + String(f.REFERENCED_TABLE_NAME) + '.' + String(f.REFERENCED_COLUMN_NAME) + '` |');
        }
      }
    }

    log('');
    log('## Inventory summary');
    log('');
    log('- Server reachable: **YES**');
    log('- Total user tables: **' + tableNames.length + '**');
    log('- Contains `users` table: ' + (tableNames.includes('users') ? '**YES**' : 'NO'));
    log('- Contains `audit_logs` table: ' + (tableNames.includes('audit_logs') ? '**YES**' : 'NO'));
    log('- Contains `orders` table: ' + (tableNames.includes('orders') ? '**YES**' : 'NO'));
    log('- Contains `plans` table: ' + (tableNames.includes('plans') ? '**YES**' : 'NO'));
    log('- Contains `payments` table: ' + (tableNames.includes('payments') ? '**YES**' : 'NO'));
    log('- Contains `subscriptions` table: ' + (tableNames.includes('subscriptions') ? '**YES**' : 'NO'));
    log('- Contains `vpn_nodes` / `servers` / `peers`: ' +
        ([...tableNames].filter(x => /^(servers|vpn_nodes|vpn_peers|peers|nodes)$/.test(x)).join(', ') || 'none'));

    if (tableNames.includes('users')) {
      try {
        const [[userStats]] = await conn.execute(
          'SELECT COUNT(*) AS totalUsers, ' +
          "SUM(CASE WHEN role IN ('admin','superAdmin') THEN 1 ELSE 0 END) AS admins, " +
          "SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS activeUsers " +
          'FROM `users`'
        );
        log('- Users table count: total=' + Number(userStats.totalUsers) +
            ', admins/superAdmin=' + Number(userStats.admins) +
            ', active=' + Number(userStats.activeUsers));
      } catch (_) {
        log('- Users table count query skipped (role/status columns may not exist yet).');
      }
    }
  } finally {
    try { await conn.end(); } catch (_) { /* ignore */ }
  }

  writeDoc(out.join('\n'));
}

function writeDoc(content) {
  const docsDir = path.resolve(__dirname, '../docs');
  if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });
  const target = path.join(docsDir, 'STEA_VPN_DATABASE_INVENTORY.md');
  fs.writeFileSync(target, content + '\n', 'utf8');
  // eslint-disable-next-line no-console
  console.log('Wrote inventory: ' + target);
}

main().catch((e) => {
  console.error('Inventory failed:', e.message);
  process.exit(1);
});
