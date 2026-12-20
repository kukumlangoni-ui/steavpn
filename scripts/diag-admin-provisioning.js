'use strict';
const https = require('https');
const { api, PROJECT } = require('./gcp.js');

const BASE = process.argv[2] || 'https://steavpn.web.app';

function req(method, p, opts = {}) {
  return new Promise((resolve) => {
    const url = new URL(BASE + p);
    const hdrs = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (opts.cookie) hdrs.Cookie = opts.cookie;
    const body = opts.body ? JSON.stringify(opts.body) : null;
    if (body) hdrs['Content-Length'] = Buffer.byteLength(body);
    const r = https.request({ method, hostname: url.hostname, path: url.pathname + url.search, headers: hdrs, timeout: 25000 }, (res) => {
      let data = '';
      let session = null;
      for (const c of (res.headers['set-cookie'] || [])) {
        const m = c.match(/(__session=[^;]+)/);
        if (m) session = m[1];
      }
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, body: data, cookie: session }));
    });
    r.on('error', (e) => resolve({ status: 0, body: String(e) }));
    if (body) r.write(body);
    r.end();
  });
}

(async () => {
  const sec = await api('GET', 'secretmanager', `/v1/projects/${PROJECT}/secrets/steavpn-admin-bootstrap-password/versions/latest:access`, null);
  if (sec.statusCode !== 200) throw new Error('secret read ' + sec.statusCode);
  const password = Buffer.from(sec.body.payload.data, 'base64').toString('utf8');
  const email = 'stea.africa@gmail.com';
  console.log('Login', email);
  const login = await req('POST', '/api/auth/login', { body: { email, password } });
  console.log('  HTTP', login.status, 'cookie?', !!login.cookie, 'body=', login.body.slice(0, 180));
  if (!login.cookie) {
    // try admin login endpoint too
    const login2 = await req('POST', '/api/auth/admin/login', { body: { email, password } });
    console.log('  (admin login fallback) HTTP', login2.status, 'cookie?', !!login2.cookie, login2.body.slice(0, 180));
  }
  const cookie = login.cookie;
  if (!cookie) { process.exit(1); }
  const jobs = await req('GET', '/api/admin/provisioning', { cookie });
  console.log('\nGET /api/admin/provisioning HTTP', jobs.status);
  let arr;
  try { arr = JSON.parse(jobs.body); } catch (e) { arr = null; }
  console.log('  isArray:', Array.isArray(arr), 'length:', Array.isArray(arr) ? arr.length : 'N/A');
  if (Array.isArray(arr)) {
    if (arr.length === 0) {
      console.log('  EMPTY — no provisioning jobs stored at all! (Approve handler likely rolls back or does not commit to DB)');
    }
    arr.forEach((j, idx) => {
      console.log(`  [${idx}]`, JSON.stringify(j));
    });
  } else {
    console.log('  RAW:', jobs.body.slice(0, 800));
  }
  const users = await req('GET', '/api/admin/users', { cookie });
  console.log('\nGET /api/admin/users HTTP', users.status);
  console.log('  body slice:', users.body.slice(0, 500));
})().catch(e => { console.error(e); process.exit(1); });
