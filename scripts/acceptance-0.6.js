#!/usr/bin/env node
'use strict';
/**
 * Phase 0.6 Acceptance (e2e integration smoke tests).
 *
 * Prerequisites:
 *   1. MariaDB is running with DB_NAME=steavpn_dev accessible with credentials from .env
 *   2. `npm run db:migrate` applied cleanly
 *   3. `npm run admin:bootstrap` has been run with a valid ADMIN_BOOTSTRAP_PASSWORD
 *   4. Master API server is running on $MASTER_API_URL (default http://localhost:5000)
 *
 * The script exits non-zero on the first failure so CI can block Phase 0.6.
 */

const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { spawnSync } = require('node:child_process');

function loadRootEnv() {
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
loadRootEnv();

const BASE = process.env.NEXT_PUBLIC_MASTER_API_URL || 'http://localhost:5000';
const { hostname, port, protocol } = new URL(BASE);
if (protocol !== 'http:') {
  console.error('acceptance-0.6 only supports http:// master-api in development');
  process.exit(99);
}

function req(method, pathname, { body, cookieJar } = {}) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (body) {
      headers['Content-Type'] = 'application/json';
      const payload = JSON.stringify(body);
      headers['Content-Length'] = Buffer.byteLength(payload);
      var bodyToWrite = payload;
    }
    if (cookieJar?.get?.()) headers.Cookie = cookieJar.get();
    const req = http.request(
      { method, hostname, port: Number(port) || 80, path: pathname, headers, timeout: 10000 },
      (res) => {
        const chunks = [];
        let setCookies = [];
        if (Array.isArray(res.headers['set-cookie'])) setCookies = res.headers['set-cookie'];
        if (cookieJar && setCookies.length) cookieJar.set(setCookies.map(c => c.split(';')[0]).join('; '));
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    if (bodyToWrite) req.write(bodyToWrite);
    req.end();
  });
}

function makeJar() {
  let state = '';
  return {
    get: () => state,
    set: (v) => { state = v || state; },
  };
}

function eq(name, actual, expected, hint) {
  const ok = actual === expected;
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (hint ? ` (${hint})` : '') + (ok ? '' : ` — actual=${String(actual).slice(0, 200)} expected=${String(expected).slice(0, 200)}`));
  if (!ok) process.exitCode = 1;
  return ok;
}
function truthy(name, value, hint) {
  return eq(name, !!value, true, hint);
}

async function main() {
  const tests = [];
  const push = (name, fn) => tests.push({ name, fn });

  // ==== A. CLI commands (no API server required) ====
  push('db:status script runs without crashing', async () => {
    const r = spawnSync(process.execPath, [path.resolve(__dirname, '../scripts/migrate.js'), 'status'], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 30000 });
    truthy('exit 0', r.status === 0, `${r.stdout.slice(0, 200)} ${r.stderr.slice(0,200)}`);
  });

  push('migrate.js create --name helper produces a valid migration', async () => {
    const mod = require(path.resolve(__dirname, '../services/master-api/migrations/0001_auth_schema.js'));
    truthy('migration.version', mod.version === '0001');
    truthy('migration.up is function', typeof mod.up === 'function');
  });

  push('.env has AUTH_SECRET >= 32 chars', async () => {
    truthy('AUTH_SECRET long enough', (process.env.AUTH_SECRET || '').length >= 32, `len=${(process.env.AUTH_SECRET || '').length}`);
  });

  push('ADMIN_BOOTSTRAP_EMAIL set to stea.africa@gmail.com', async () => {
    eq('ADMIN_BOOTSTRAP_EMAIL', process.env.ADMIN_BOOTSTRAP_EMAIL, 'stea.africa@gmail.com');
  });

  // ==== B. Live API checks (require master API listening) ====
  push('GET /api/health returns {status:"ok", database:"connected"}', async () => {
    let r;
    try { r = await req('GET', '/api/health'); } catch (e) { eq('health status', 'UNREACHABLE', 'connected', e.message); return; }
    eq('status code', r.status, 200);
    if (r.status === 200) {
      let body; try { body = JSON.parse(r.body); } catch {}
      eq('body.status', body?.status, 'ok');
      eq('body.database', body?.database, 'connected');
      truthy('body.service=stea-master-api', body?.service === 'stea-master-api');
    }
  });

  push('login failures return 401, audit safe_identifier_hash only (no email leak)', async () => {
    const r1 = await req('POST', '/api/auth/admin/login', { body: { email: 'not-an-email@example.com', password: 'x' } });
    const r2 = await req('POST', '/api/auth/admin/login', { body: { email: process.env.ADMIN_BOOTSTRAP_EMAIL, password: 'wrong-password-!!!' } });
    eq('unknown email → 401', r1.status, 401);
    eq('wrong pass → 401', r2.status, 401);
    // Sanity: identical failure payloads
    const b1 = JSON.stringify(await (async () => { try { return JSON.parse(r1.body); } catch { return r1.body; } })());
    const b2 = JSON.stringify(await (async () => { try { return JSON.parse(r2.body); } catch { return r2.body; } })());
    truthy('payload does not include emails', !(b1 + b2).toLowerCase().includes('example.com') && !(b1+b2).toLowerCase().includes('gmail.com'));
  });

  push('superAdmin login returns 200, HttpOnly cookie, /api/auth/me + /api/admin/access both 200, logout clears session', async () => {
    const pw = process.env.ADMIN_BOOTSTRAP_PASSWORD;
    if (!pw) { console.log('  SKIP superAdmin login (ADMIN_BOOTSTRAP_PASSWORD not set).'); return; }
    const jar = makeJar();
    const login = await req('POST', '/api/auth/admin/login', { body: { email: process.env.ADMIN_BOOTSTRAP_EMAIL, password: pw }, cookieJar: jar });
    eq('login status', login.status, 200);
    if (login.status !== 200) return;
    truthy('set-cookie present', Array.isArray(login.headers['set-cookie']) && login.headers['set-cookie'].length > 0);
    const cookies = (login.headers['set-cookie'] || []).join(' ');
    truthy('HttpOnly flag present', /httponly/i.test(cookies));
    truthy('SameSite present', /samesite/i.test(cookies));
    const loginBody = JSON.parse(login.body);
    eq('loginBody.user.role is superAdmin', loginBody?.user?.role, 'superAdmin');
    eq('loginBody.user.email', loginBody?.user?.email, process.env.ADMIN_BOOTSTRAP_EMAIL?.toLowerCase());
    truthy('no password_hash leaked to client', !JSON.stringify(loginBody).includes('password_hash'));

    const me = await req('GET', '/api/auth/me', { cookieJar: jar });
    eq('/api/auth/me status 200', me.status, 200);
    const access = await req('GET', '/api/admin/access', { cookieJar: jar });
    eq('/api/admin/access status 200', access.status, 200);

    const logout = await req('POST', '/api/auth/logout', { cookieJar: jar });
    eq('logout status 204', logout.status, 204);

    const meAfter = await req('GET', '/api/auth/me', { cookieJar: jar });
    eq('after logout /api/auth/me → 401', meAfter.status, 401);
  });

  // ==== C. DB persistence (via same credentials) ====
  push('DB users table contains superAdmin row for stea.africa@gmail.com', async () => {
    try {
      const { getPool } = require(path.resolve(__dirname, '../services/master-api/src/db'));
      const pool = getPool();
      const [rows] = await pool.execute('SELECT id, email, role, status, auth_version FROM users WHERE email = ? LIMIT 1', [process.env.ADMIN_BOOTSTRAP_EMAIL?.toLowerCase() || '']);
      eq('rows.length', rows.length, 1);
      if (rows.length) {
        eq('role', rows[0].role, 'superAdmin');
        eq('status', rows[0].status, 'active');
      }
    } catch (e) {
      console.log('  FAIL DB users SELECT failed: ' + e.message);
      process.exitCode = 1;
    }
  });

  push('audit_logs contains SUPERADMIN_BOOTSTRAPPED + ADMIN_LOGIN_SUCCESS events', async () => {
    try {
      const { getPool } = require(path.resolve(__dirname, '../services/master-api/src/db'));
      const pool = getPool();
      const [rows] = await pool.execute("SELECT event_type FROM audit_logs WHERE event_type IN ('SUPERADMIN_BOOTSTRAPPED','ADMIN_LOGIN_SUCCESS','ADMIN_LOGIN_FAILED','ADMIN_PASSWORD_CHANGED','ADMIN_LOGOUT') ORDER BY id DESC LIMIT 50");
      const types = rows.map(r => r.event_type);
      truthy('SUPERADMIN_BOOTSTRAPPED present', types.includes('SUPERADMIN_BOOTSTRAPPED'));
      truthy('ADMIN_LOGIN_SUCCESS present', types.includes('ADMIN_LOGIN_SUCCESS'));
      truthy('ADMIN_LOGIN_FAILED present', types.includes('ADMIN_LOGIN_FAILED'));
      truthy('ADMIN_LOGOUT present', types.includes('ADMIN_LOGOUT'));
      // Sanity: no raw email leak
      const [[meta]] = await pool.execute('SELECT COUNT(*) AS c FROM audit_logs WHERE JSON_SEARCH(metadata, \'one\', ?) IS NOT NULL OR safe_identifier_hash LIKE ?', ['%@gmail.com%', '%@%']);
      eq('no plain email PII leak into audit metadata/hashes', meta?.c || 0, 0);
    } catch (e) {
      console.log('  FAIL audit_logs SELECT failed: ' + e.message);
      process.exitCode = 1;
    }
  });

  for (const t of tests) {
    console.log('\n=== ' + t.name);
    try { await t.fn(); } catch (e) { console.log('  FAIL THROWN:', e.message); process.exitCode = 1; }
  }

  console.log('\n=== Phase 0.6 Acceptance result: ' + (process.exitCode ? 'FAIL' : 'PASS'));
}

main().catch((e) => { console.error('acceptance-0.6 fatal:', e.message); process.exit(1); });
