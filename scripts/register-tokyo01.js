#!/usr/bin/env node
'use strict';
/**
 * Register TOKYO-01 and write the raw node token once to:
 *   .secrets/tokyo01-node-token
 *
 * Safety contract:
 * - Never rotates automatically.
 * - If an active credential already exists (409), exits without token changes.
 * - Disables node-level provisioning through the supported admin endpoint.
 * - Does not print the raw token.
 */
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { api, PROJECT } = require('./gcp.js');

const SECRETS_DIR = path.resolve(__dirname, '../.secrets');
const TOKEN_PATH = process.env.NODE_TOKEN_FILE || path.join(SECRETS_DIR, 'tokyo01-node-token');
const SERVICE_URL = process.env.MASTER_URL || 'https://stea-master-api-2c5qgachpa-uc.a.run.app';
const LOGIN_URL = SERVICE_URL.replace(/\/$/, '') + '/api/auth/admin/login';
const REGISTER_URL = SERVICE_URL.replace(/\/$/, '') + '/api/admin/nodes/register';
const SERVERS_URL = SERVICE_URL.replace(/\/$/, '') + '/api/admin/servers';

function httpsJson({ method, url, headers, body, timeoutMs = 20000 }) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const postBody = body ? JSON.stringify(body) : null;
    const req = https.request({
      method,
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(postBody ? { 'Content-Length': Buffer.byteLength(postBody) } : {}),
        ...(headers || {}),
      },
      timeout: timeoutMs,
    }, (res) => {
      const setCookie = (res.headers['set-cookie'] || []).join('\n');
      let d = '';
      res.on('data', c => (d += c));
      res.on('end', () => {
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
  const r = await api('GET', 'secretmanager', `v1/projects/${PROJECT}/secrets/${secretName}/versions/latest:access`);
  if (r.statusCode !== 200) throw new Error('secret ' + secretName + ' HTTP ' + r.statusCode);
  const data = r.body?.payload?.data;
  if (!data) throw new Error('secret ' + secretName + ' no payload.data');
  return Buffer.from(data, 'base64').toString('utf8').replace(/[\r\n]+$/, '');
}

(async () => {
  let email = process.env.ADMIN_BOOTSTRAP_EMAIL;
  let password = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  if (!email || !password) {
    console.log('Fetching admin bootstrap credentials from Secret Manager.');
    const [e, p] = await Promise.all([
      secretVersionValue('steavpn-admin-bootstrap-email'),
      secretVersionValue('steavpn-admin-bootstrap-password'),
    ]);
    email = email || e;
    password = password || p;
  }
  if (!email || !password) throw new Error('admin credentials not resolved');

  console.log('Logging into', SERVICE_URL, 'as admin...');
  const login = await httpsJson({ method: 'POST', url: LOGIN_URL, body: { email, password } });
  if (login.statusCode !== 200) throw new Error('login HTTP ' + login.statusCode);
  const sessionCookie = (login.setCookie.split('\n').find(s => /^__session=/.test(s)) || '').split(';')[0];
  if (!sessionCookie) throw new Error('login response did not set __session cookie');
  console.log('Login ok.');

  const body = {
    code: 'TOKYO-01',
    name: 'STEA Tokyo 01',
    country: 'JP',
    city: 'Tokyo',
    provider: 'ExtraVM',
    environment: 'production',
    publicHostname: '216.73.158.162',
    wireguardPort: 51820,
    protocol: 'wireguard',
    status: 'active',
  };

  const registerResp = await httpsJson({
    method: 'POST',
    url: REGISTER_URL,
    headers: { Cookie: sessionCookie },
    body,
  });

  if (registerResp.statusCode === 409) {
    console.error('TOKYO-01 already has an active credential. STOPPING without rotate=true.');
    console.error('Existing credential summary:', JSON.stringify(registerResp.body?.current || {}).slice(0, 400));
    process.exit(2);
  }
  if (registerResp.statusCode !== 200) {
    console.error('register HTTP', registerResp.statusCode, 'body:', JSON.stringify(registerResp.body || registerResp.raw).slice(0, 600));
    process.exit(1);
  }

  const { token, tokenPrefix, secretVersion, node } = registerResp.body || {};
  if (!token || !node?.id) throw new Error('register response missing token or node id');

  if (!fs.existsSync(SECRETS_DIR)) fs.mkdirSync(SECRETS_DIR, { recursive: true, mode: 0o700 });
  fs.chmodSync(SECRETS_DIR, 0o700);
  const tmpFile = TOKEN_PATH + '.tmp.' + process.pid;
  fs.writeFileSync(tmpFile, token, { mode: 0o600 });
  fs.chmodSync(tmpFile, 0o600);
  fs.renameSync(tmpFile, TOKEN_PATH);
  fs.chmodSync(TOKEN_PATH, 0o600);

  const disableProvisioning = await httpsJson({
    method: 'POST',
    url: `${SERVERS_URL}/${encodeURIComponent(String(node.id))}/provisioning`,
    headers: { Cookie: sessionCookie },
    body: { enabled: false },
  });
  if (disableProvisioning.statusCode !== 200) {
    throw new Error('failed to disable TOKYO-01 provisioning HTTP ' + disableProvisioning.statusCode);
  }

  const safeMode = await httpsJson({
    method: 'POST',
    url: `${SERVERS_URL}/${encodeURIComponent(String(node.id))}/execution-mode`,
    headers: { Cookie: sessionCookie },
    body: { mode: 'safe' },
  });
  if (safeMode.statusCode !== 200) {
    throw new Error('failed to set TOKYO-01 execution mode SAFE HTTP ' + safeMode.statusCode);
  }

  const servers = await httpsJson({ method: 'GET', url: SERVERS_URL, headers: { Cookie: sessionCookie } });
  const rows = servers.statusCode === 200 && Array.isArray(servers.body) ? servers.body : [];
  const tokyo = rows.find(r => String(r.code || '').toUpperCase() === 'TOKYO-01') || null;

  console.log('');
  console.log('TOKYO-01 registered. Master stored hash-only for version v' + String(secretVersion || '?') + '.');
  console.log('Node id:', node.id, 'code:', node.code);
  console.log('Token prefix:', tokenPrefix);
  console.log('Raw token written locally (0600):', TOKEN_PATH);
  console.log('Provisioning disabled:', tokyo ? String(Boolean(tokyo.provisioning_enabled ?? tokyo.provisioningEnabled)) : 'unknown');
  console.log('Desired execution mode: safe');
})().catch(err => {
  console.error('TOKYO-01 REGISTRATION FAILED:', err?.message || String(err));
  process.exit(1);
});
