#!/usr/bin/env node
/**
 * Verify superAdmin account safely:
 *  - Fetches existing Secret Manager bootstrap password into memory ONLY.
 *  - POST /api/auth/admin/login to confirm current secret still works (pass/fail only).
 *  - GET /api/admin/me to print only safe fields: id, email, role, status, auth_version, dates.
 *  - NEVER prints any secret, password, or password_hash.
 */
const { api } = require('./gcp.js');
const PROJECT = process.env.STEA_PROJECT || 'steavpn';
const BASE = process.env.STEA_BASE || 'https://steavpn.web.app';

const https = require('node:https');
const http = require('node:http');
const { URL } = require('node:url');

function request(method, path, opts = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(BASE + path);
    const h = url.protocol === 'https:' ? https : http;
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json',
      ...(opts.headers || {}),
    };
    if (opts.cookie) headers.cookie = opts.cookie;
    const payload = opts.body ? JSON.stringify(opts.body) : null;
    if (payload) headers['content-length'] = Buffer.byteLength(payload);
    const req = h.request({
      method,
      host: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      headers,
      timeout: 25000,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
        setCookies: Array.isArray(res.headers['set-cookie']) ? res.headers['set-cookie'] : [],
      }));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  const email = 'stea.africa@gmail.com';
  console.log('STEA VPN — SUPERADMIN ACCOUNT VERIFICATION (SAFE)');
  console.log('Project:', PROJECT);
  console.log('Base:', BASE);
  console.log('Target email:', email);
  console.log('');

  // 1. Secret fetch into memory only
  const sec = await api('GET', 'secretmanager', `/v1/projects/${PROJECT}/secrets/steavpn-admin-bootstrap-password/versions/latest:access`, null);
  if (sec.statusCode !== 200) {
    console.log('SECRET FETCH: FAIL (HTTP ' + sec.statusCode + ')');
    process.exit(1);
  }
  const password = Buffer.from(sec.body.payload.data, 'base64').toString('utf8');
  console.log('Secret Manager bootstrap secret: FETCH OK (value NOT printed)');

  // 2. Try admin login using that secret — report PASS/FAIL only, no body secrets
  const login = await request('POST', '/api/auth/admin/login', { body: { email, password } });
  const secretLoginPass = login.status === 200;
  console.log('CURRENT SECRET LOGIN:', secretLoginPass ? 'PASS' : 'FAIL');
  if (!secretLoginPass) {
    console.log('Login HTTP status:', login.status, 'body-length:', login.body.length);
    // do not print body (may leak error detail not relevant, but safe)
    // Actually the body only contains { error: 'Invalid email or password.' } — not secret, but be conservative.
  }

  // 3. If login OK, grab safe cookie → GET /api/admin/me
  let _meInfo = null;
  if (secretLoginPass) {
    const setCookie = (login.setCookies.find(c => /^__session=/i.test(c)) || login.setCookies[0] || '');
    const cookieValue = setCookie.split(';')[0];
    console.log('Session cookie obtained: cookie name is __session =', /^__session=/i.test(cookieValue) ? 'YES' : 'NO');

    const me = await request('GET', '/api/admin/me', { cookie: cookieValue });
    let mej;
    try { mej = JSON.parse(me.body); } catch (_) { mej = null; }
    if (me.status !== 200 || !mej || mej.email !== email) {
      console.log('/api/admin/me: FAIL (HTTP', me.status, 'body:', JSON.stringify(mej ? { email: mej.email, role: mej.role, status: mej.status } : null), ')');
    } else {
      _meInfo = mej;
      console.log('');
      console.log('========== SAFE ACCOUNT INFO ==========');
      console.log('SUPERADMIN EXISTS: YES');
      console.log('USER ID:', mej.id);
      console.log('EMAIL:', mej.email);
      console.log('ROLE:', mej.role);
      console.log('STATUS:', mej.status);
      console.log('AUTH_VERSION:', mej.auth_version);
      console.log('CREATED_AT:', mej.created_at);
      console.log('UPDATED_AT:', mej.updated_at);
      console.log('LAST_LOGIN_AT:', mej.last_login_at);
      console.log('========================================');
      console.log('');
      console.log('NO password_hash or secret values printed.');
    }
  } else {
    console.log('Cannot retrieve account details without a valid secret login.');
    console.log('Suggestion: proceed to password reset script anyway, as it also validates and will overwrite.');
  }

  process.exit(secretLoginPass ? 0 : 2);
})().catch((e) => {
  console.error('VERIFY ERROR:', e.name, e.message);
  process.exit(3);
});
