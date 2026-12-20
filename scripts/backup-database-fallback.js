#!/usr/bin/env node
'use strict';
/**
 * mysqldump fallback — read-only logical export using mysql2/promise.
 *
 * Produces a .sql file with:
 *   - SET session/timezone headers
 *   - CREATE TABLE statements (information_schema-derived)
 *   - INSERT INTO statements using SELECT per-table.
 *
 * This is NOT a production-grade point-in-time backup; use mysqldump when
 * possible. It is intended for local development / small-data environments
 * where mysqldump is not installed.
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

function parseArgs(argv) {
  let outfile = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) outfile = argv[i + 1];
  }
  return { outfile };
}

function escId(id) { return '`' + String(id).replace(/`/g, '``') + '`'; }
function escape(val, buffer, mysqlEscape) {
  // Use the driver escape if available; otherwise do conservative SQL-safe handling
  if (mysqlEscape) return mysqlEscape(val);
  if (val === null) return 'NULL';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'bigint') return val.toString();
  if (typeof val === 'boolean') return val ? '1' : '0';
  if (Buffer.isBuffer(val)) return 'X\'' + val.toString('hex') + '\'';
  if (val instanceof Date) {
    const pad = (n, w = 2) => String(n).padStart(w, '0');
    return '\'' + val.getUTCFullYear() + '-' + pad(val.getUTCMonth() + 1) + '-' + pad(val.getUTCDate()) +
           ' ' + pad(val.getUTCHours()) + ':' + pad(val.getUTCMinutes()) + ':' + pad(val.getUTCSeconds()) + '\'';
  }
  const s = String(val);
  let out = '\'';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\'' || c === '\\') out += '\\' + c;
    else if (c === '\0') out += '\\0';
    else if (c === '\n') out += '\\n';
    else if (c === '\r') out += '\\r';
    else if (c === '\x1a') out += '\\Z';
    else out += c;
  }
  return out + '\'';
}

async function main() {
  const mysql = require('mysql2/promise');
  const { outfile } = parseArgs(process.argv.slice(2));
  if (!outfile) { console.error('--out is required'); process.exit(2); }

  const host = process.env.DB_HOST || 'localhost';
  const port = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  const database = process.env.DB_NAME || 'steavpn_dev';

  const conn = await mysql.createConnection({
    host, port, user, password, database,
    connectTimeout: 6000,
  });

  try {
    const lines = [];
    lines.push('-- STEA VPN fallback database backup');
    lines.push('-- Generated: ' + new Date().toISOString());
    lines.push('-- Host: ' + host + '  Database: ' + database);
    lines.push('');
    lines.push('SET NAMES utf8mb4;');
    lines.push('SET FOREIGN_KEY_CHECKS = 0;');
    lines.push('');

    const [tables] = await conn.execute(
      'SELECT TABLE_NAME, ENGINE, TABLE_COLLATION ' +
      'FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = ? ORDER BY TABLE_NAME',
      [database, 'BASE TABLE']
    );

    for (const t of tables) {
      const name = String(t.TABLE_NAME);
      lines.push('--');
      lines.push('-- Table structure for table ' + escId(name));
      lines.push('--');
      const [[showRow]] = await conn.query('SHOW CREATE TABLE ' + escId(database) + '.' + escId(name));
      const create = showRow['Create Table'];
      lines.push('DROP TABLE IF EXISTS ' + escId(name) + ';');
      lines.push(create + ';');
      lines.push('');

      // Data dump — rows 1 by 1 streaming via LIMIT/OFFSET would be slow; use simple execute with safe limit
      const [cols] = await conn.execute(
        'SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS ' +
        'WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
        [database, name]
      );
      const colNames = cols.map(c => String(c.COLUMN_NAME));
      if (colNames.length) {
        // Never dump password hashes, sessions, or secrets in plain — but we want schema structure exported.
        // For the `users` table, skip `password_hash` column data export (keep the column, substitute NULL placeholder,
        // but the column exists in CREATE TABLE). This prevents accidental secret leakage.
        const safeList = colNames.map((c) => {
          const low = c.toLowerCase();
          if (low === 'password_hash' || low.endsWith('_key') || low.endsWith('_secret')) {
            return 'NULL AS ' + escId(c);
          }
          return escId(c);
        }).join(', ');

        let offset = 0;
        const page = 500;
        while (true) {
          const [rows] = await conn.query(
            'SELECT ' + safeList + ' FROM ' + escId(database) + '.' + escId(name) +
            ' LIMIT ' + page + ' OFFSET ' + offset
          );
          if (!rows.length) break;
          lines.push('LOCK TABLES ' + escId(name) + ' WRITE;');
          for (const row of rows) {
            const values = colNames.map(col => escape(row[col], null, null));
            lines.push('INSERT INTO ' + escId(name) + ' (' + colNames.map(escId).join(', ') + ') VALUES (' + values.join(', ') + ');');
          }
          lines.push('UNLOCK TABLES;');
          lines.push('');
          if (rows.length < page) break;
          offset += page;
        }
      }
    }

    lines.push('SET FOREIGN_KEY_CHECKS = 1;');
    lines.push('');
    lines.push('-- Backup complete.');

    await fs.promises.writeFile(outfile, lines.join('\n') + '\n', 'utf8');
    console.log('[backup] fallback dump written: ' + outfile + ' (' + lines.length + ' statements, ' + tables.length + ' tables)');
  } finally {
    try { await conn.end(); } catch (_) { /* ignore */ }
  }
}

main().catch((e) => { console.error('Backup fallback failed:', e.message); process.exit(1); });
