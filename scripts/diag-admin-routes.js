'use strict';
const https = require('https');
const { api, PROJECT } = require('./gcp.js');

const BASE = process.argv[2] || 'https://steavpn.web.app';

function req(method, p, opts = {}) {
  return new Promise((resolve) => {
    const url = new URL(BASE + p);
    const hdrs = { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'diag' };
    if (opts.cookie) hdrs.Cookie = opts.cookie;
    const body = opts.body ? JSON.stringify(opts.body) : null;
    if (body) hdrs['Content-Length'] = Buffer.byteLength(body);
    const r = https.request({ method, hostname: url.hostname, path: url.pathname + url.search, headers: hdrs, timeout: 30000 }, (res) => {
      let data = '';
      let session = null;
      for (const c of (res.headers['set-cookie'] || [])) {
        const m = c.match(/(__session=[^;]+)/);
        if (m) session = m[1];
      }
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, body: data, cookie: session, ct: res.headers['content-type'] }));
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

  // Try admin/login endpoint like acceptance-0.7 does
  console.log('POST /api/auth/admin/login', email);
  const alogin = await req('POST', '/api/auth/admin/login', { body: { email, password } });
  console.log('  HTTP', alogin.status, 'cookie?', !!alogin.cookie, 'ct=', alogin.ct, 'body=', alogin.body.slice(0, 200));
  const cookie = alogin.cookie;
  if (!cookie) process.exit(1);

  const me = await req('GET', '/api/auth/me', { cookie });
  console.log('\nGET /api/auth/me HTTP', me.status, me.body.slice(0,200));
  const acc = await req('GET', '/api/admin/access', { cookie });
  console.log('GET /api/admin/access HTTP', acc.status, acc.body.slice(0,200));

  // Try the suspect routes with NO limit/offset params (as they are in app.js)
  for (const route of ['/api/admin/users', '/api/admin/provisioning', '/api/admin/orders']) {
    const r = await req('GET', route, { cookie });
    const j = (() => { try { return JSON.parse(r.body); } catch { return null; } })();
    const shape = Array.isArray(j) ? `arr[${j.length}]` : (j && typeof j === 'object' ? `obj keys=${Object.keys(j).slice(0,6).join(',')}` : `text len=${r.body.length}: "${String(r.body).slice(0,80)}"`);
    console.log(`\nGET ${route} HTTP ${r.status} ct=${r.ct || '-'} → ${shape}`);
    if (Array.isArray(j) && j.length > 0) console.log('  [0]=', JSON.stringify(j[0]).slice(0, 300));
    if (route === '/api/admin/users' && Array.isArray(j)) j.forEach(u => console.log('   user:', u.id, u.email, u.role, u.status, 'sub_id=', u.subscription_id));
    if (route === '/api/admin/provisioning' && Array.isArray(j)) j.forEach(p => console.log('   pjob:', p.id, p.status, 'sub=', p.subscription_id, 'user=', p.user_id, 'ikey=', p.idempotency_key ? 'yes' : 'no'));
  }
})().catch(e => { console.error(e); process.exit(1); });
