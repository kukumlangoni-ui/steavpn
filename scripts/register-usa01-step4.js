#!/usr/bin/env node
'use strict';
/**
 * Phase 2 Step 4 helper — register USA-01 node via admin endpoint and write raw token to .secrets/usa01-node-token (mode 0600).
 *
 * Uses ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD from:
 *   1. env vars
 *   2. Secret Manager (via owner's current GCP identity) — if env missing.
 *
 * No secrets printed. Token only written to a local file.
 */
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { api, PROJECT } = require('./gcp.js');

const SECRETS_DIR = path.resolve(__dirname, '../.secrets');
const TOKEN_PATH = process.env.NODE_TOKEN_FILE || path.join(SECRETS_DIR, 'usa01-node-token');
const SERVICE_URL = process.env.MASTER_URL || 'https://stea-master-api-2c5qgachpa-uc.a.run.app';
const LOGIN_URL = SERVICE_URL.replace(/\/$/, '') + '/api/auth/admin/login';
const REGISTER_URL = SERVICE_URL.replace(/\/$/, '') + '/api/admin/nodes/register';
const SERVERS_URL = SERVICE_URL.replace(/\/$/, '') + '/api/admin/servers';

function httpsJson({ method, url, headers, body, timeoutMs = 20000 }) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const postBody = body ? JSON.stringify(body) : null;
    const req = https.request({
      method, hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(postBody ? { 'Content-Length': Buffer.byteLength(postBody) } : {}),
        ...(headers || {}),
      },
      timeout: timeoutMs,
    }, (res) => {
      const setCookie = (res.headers['set-cookie'] || []).join('\n');
      let d = ''; res.on('data', c => (d += c)); res.on('end', () => {
        try { resolve({ statusCode: res.statusCode, body: JSON.parse(d || '{}'), setCookie }); }
        catch { resolve({ statusCode: res.statusCode, raw: d, setCookie }); }
      });
    });
    req.on('error', reject);
    if (postBody) req.write(postBody);
    req.end();
  });
}

async function secretVersionValue(secretName) {
  // Use Secret Manager v1 REST: access secret version latest
  const r = await api('GET', 'secretmanager', `v1/projects/${PROJECT}/secrets/${secretName}/versions/latest:access`);
  if (r.statusCode !== 200) throw new Error('secret ' + secretName + ' HTTP ' + r.statusCode + ' ' + JSON.stringify(r.body).slice(0, 400));
  const data = r.body?.payload?.data;
  if (!data) throw new Error('secret ' + secretName + ' no payload.data');
  return Buffer.from(data, 'base64').toString('utf8').replace(/[\r\n]+$/, '');
}

(async () => {
  // Resolve admin credentials
  let email = process.env.ADMIN_BOOTSTRAP_EMAIL;
  let password = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  if (!email || !password) {
    console.log('Fetching admin bootstrap credentials from Secret Manager (steavpn)...');
    const [e, p] = await Promise.all([
      secretVersionValue('steavpn-admin-bootstrap-email'),
      secretVersionValue('steavpn-admin-bootstrap-password'),
    ]);
    email = email || e; password = password || p;
  }
  if (!email || !password) throw new Error('admin credentials not resolved');

  // Log in as admin to get __session cookie
  console.log('Logging into', SERVICE_URL, 'as admin...');
  const login = await httpsJson({ method: 'POST', url: LOGIN_URL, body: { email, password } });
  if (login.statusCode !== 200) throw new Error('login HTTP ' + login.statusCode + ' ' + JSON.stringify(login.body || login.raw).slice(0, 400));
  const sessionCookie = (login.setCookie.split('\n').find(s => /^__session=/.test(s)) || '').split(';')[0];
  if (!sessionCookie) throw new Error('login response did not set __session cookie; set-cookie: ' + login.setCookie.slice(0, 200));
  console.log('Login ok, session cookie obtained.');

  // Step 4 payload: register USA-01 against existing VM stea-vpn-test-01.
  // Do NOT pass rotate=true on first attempt.
  const body = {
    code: 'USA-01',
    name: 'STEA USA 01',
    country: 'US',
    city: 'Council Bluffs',
    provider: 'Google Cloud',
    environment: 'test',
    publicHostname: '34.122.235.239',
    wireguardPort: 51820,
    protocol: 'wireguard',
    status: 'active',
  };
  let registerResp = await httpsJson({
    method: 'POST',
    url: REGISTER_URL,
    headers: { Cookie: sessionCookie },
    body,
  });
  // If 409 "already issued" → retry with rotate=true to issue a fresh SINGLE credential (rotate revokes old one first per endpoint rules).
  if (registerResp.statusCode === 409 && registerResp.body?.error && /already exists.*rotate/i.test(registerResp.body.error || '')) {
    console.log('USA-01 was previously registered; issuing new credential (rotate=true). Previous active version is revoked.');
    registerResp = await httpsJson({
      method: 'POST',
      url: REGISTER_URL,
      headers: { Cookie: sessionCookie },
      body: { ...body, rotate: true },
    });
  }
  if (registerResp.statusCode !== 200) {
    console.error('register HTTP', registerResp.statusCode, 'body:', JSON.stringify(registerResp.body || registerResp.raw).slice(0, 600));
    process.exit(1);
  }
  const { token, tokenPrefix, secretVersion, node } = registerResp.body || {};
  if (!token) throw new Error('register response missing token field');

  // Write ONLY to local disk, mode 0600, do not print to stdout/stderr.
  if (!fs.existsSync(SECRETS_DIR)) fs.mkdirSync(SECRETS_DIR, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(SECRETS_DIR, 0o700); } catch (_) {}
  const tmpFile = TOKEN_PATH + '.tmp.' + process.pid;
  fs.writeFileSync(tmpFile, token, { mode: 0o600 });
  fs.chmodSync(tmpFile, 0o600);
  fs.renameSync(tmpFile, TOKEN_PATH);
  fs.chmodSync(TOKEN_PATH, 0o600);
  console.log('');
  console.log('✅ USA-01 registered. Master stored hash-only for version v' + String(secretVersion || '?') + '. Node id:', node?.id, 'code:', node?.code);
  console.log('Token prefix:', tokenPrefix);
  console.log('Raw token written locally (0600):', TOKEN_PATH);
  console.log('Token length:', String(token || '').length);

  // Confirm node in /api/admin/servers
  const servers = await httpsJson({ method: 'GET', url: SERVERS_URL, headers: { Cookie: sessionCookie } });
  if (servers.statusCode === 200) {
    const rows = Array.isArray(servers.body) ? servers.body : [];
    console.log('\nAdmin /api/admin/servers row count:', rows.length);
    const usa = rows.find(r => String(r.code || '').toUpperCase() === 'USA-01');
    if (usa) {
      console.log('  USA-01 id=', usa.id, 'code=', usa.code, 'status=', usa.status, 'env=', usa.environment);
      console.log('  node_secret_version=', usa.node_secret_version, 'lastHeartbeat=', usa.last_heartbeat_at || '(none yet)');
      console.log('  provider=', usa.provider, 'publicHostname=', usa.public_hostname, 'wgPort=', usa.wireguard_port);
    } else {
      console.log('  USA-01 not yet visible in /api/admin/servers — maybe migration drift?');
      console.log('  rows codes:', rows.map(r => r.code).join(','));
    }
  } else {
    console.log('WARN GET servers HTTP', servers.statusCode);
  }
})().catch(err => {
  console.error('STEP 4 FAILED:', err?.message || String(err));
  process.exit(1);
});
