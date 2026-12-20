#!/usr/bin/env node
'use strict';
/**
 * Phase 0.7 production acceptance — runs against a REAL HTTPS base URL.
 *
 * Usage:
 *   node scripts/acceptance-0.7.js <BASE_URL>
 *   e.g. node scripts/acceptance-0.7.js https://stea-master-api-xxxx-uc.a.run.app
 *        node scripts/acceptance-0.7.js https://steavpn.web.app
 *
 * The superAdmin password is read from Secret Manager (steavpn-admin-bootstrap-password)
 * and is NEVER printed. Checks:
 *   1. GET  /api/health            → 200, status=ok, database=connected
 *   2. POST /api/auth/admin/login  → 200, Set-Cookie HttpOnly Secure SameSite
 *   3. GET  /api/auth/me (cookie)  → 200, role=superAdmin
 *   4. GET  /api/admin/access      → 200
 *   5. GET  /api/auth/me (no cookie) → 401
 *   6. POST /api/auth/logout       → 200, cookie cleared
 *   7. GET  /api/auth/me after logout → 401
 *   8. POST login wrong password   → 401 generic
 */

const https = require('node:https');
const { api, PROJECT } = require('./gcp');

const BASE = (process.argv[2] || '').replace(/\/$/, '');
if (!/^https:\/\//.test(BASE)) {
  console.error('usage: node scripts/acceptance-0.7.js https://<host>');
  process.exit(2);
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (ok ? '' : ' — ' + String(detail || '').slice(0, 220)));
  if (!ok) failures++;
  return ok;
}

function request(method, pathname, { body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(BASE + pathname);
    const headers = { Accept: 'application/json' };
    let payload;
    if (body) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (cookie) headers.Cookie = cookie;
    const req = https.request({ method, hostname: u.hostname, path: u.pathname + u.search, headers, timeout: 25000 }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        setCookies: res.headers['set-cookie'] || [],
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  // Fetch superAdmin password from Secret Manager (never printed).
  const sec = await api('GET', 'secretmanager', `/v1/projects/${PROJECT}/secrets/steavpn-admin-bootstrap-password/versions/latest:access`, null);
  if (sec.statusCode !== 200) throw new Error('cannot read bootstrap password secret HTTP ' + sec.statusCode);
  const password = Buffer.from(sec.body.payload.data, 'base64').toString('utf8');
  const email = 'stea.africa@gmail.com';

  console.log('Acceptance base:', BASE);

  // 1. health
  const h = await request('GET', '/api/health');
  let hj = {}; try { hj = JSON.parse(h.body); } catch (_) {}
  check('GET /api/health → 200', h.status === 200, h.status + ' ' + h.body.slice(0, 120));
  check('health status=ok', hj.status === 'ok', h.body.slice(0, 120));
  check('health database=connected', hj.database === 'connected', h.body.slice(0, 120));

  // 2. login
  const login = await request('POST', '/api/auth/admin/login', { body: { email, password } });
  check('POST login → 200', login.status === 200, login.status + ' ' + login.body.slice(0, 160));
  // Strictly require __session — Firebase Hosting only forwards this cookie name.
  // stea_admin_session is the old broken name; if it appears here the backend fix was not deployed.
  const setCookie = login.setCookies.find(c => /^__session=/i.test(c)) || login.setCookies[0] || '';
  const cookieValue = setCookie.split(';')[0];
  check('Set-Cookie present', Boolean(cookieValue), login.setCookies.join(' | ').slice(0, 160));
  check('cookie name is __session', /^__session=/i.test(cookieValue), `got: ${cookieValue.split('=')[0]}`);
  check('cookie HttpOnly', /httponly/i.test(setCookie), setCookie.slice(0, 160));
  check('cookie Secure', /secure/i.test(setCookie), setCookie.slice(0, 160));
  check('cookie SameSite', /samesite=/i.test(setCookie), setCookie.slice(0, 160));

  // 3. me with cookie
  const me = await request('GET', '/api/auth/me', { cookie: cookieValue });
  let mej = {}; try { mej = JSON.parse(me.body); } catch (_) {}
  const meUser = mej.user || mej;
  check('GET /api/auth/me → 200', me.status === 200, me.status + ' ' + me.body.slice(0, 160));
  check('me role=superAdmin', meUser.role === 'superAdmin', me.body.slice(0, 160));
  check('me email matches', String(meUser.email || '').toLowerCase() === email, me.body.slice(0, 160));

  // 4. admin access
  const acc = await request('GET', '/api/admin/access', { cookie: cookieValue });
  check('GET /api/admin/access → 200', acc.status === 200, acc.status + ' ' + acc.body.slice(0, 120));

  // 5. me without cookie
  const anon = await request('GET', '/api/auth/me');
  check('GET /api/auth/me (no cookie) → 401', anon.status === 401, anon.status);

  // 6. logout
  const out = await request('POST', '/api/auth/logout', { cookie: cookieValue });
  check('POST /api/auth/logout → 204', out.status === 204, out.status + ' ' + out.body.slice(0, 120));
  const cleared = out.setCookies.some(c => /^__session=/i.test(c) && /(expires=thu, 01 jan 1970|max-age=0)/i.test(c));
  check('logout clears __session cookie', cleared, out.setCookies.join(' | ').slice(0, 160));

  // 7. me after logout (same cookie value should now be invalid)
  const after = await request('GET', '/api/auth/me', { cookie: cookieValue });
  check('GET /api/auth/me after logout → 401', after.status === 401, after.status);

  // 8. wrong password
  const bad = await request('POST', '/api/auth/admin/login', { body: { email, password: 'Wrong-Password-123!' } });
  check('wrong password → 401', bad.status === 401, bad.status + ' ' + bad.body.slice(0, 120));
  check('wrong password generic message', !/password|hash|scrypt/i.test(bad.body) || /invalid/i.test(bad.body), bad.body.slice(0, 120));

  console.log(failures === 0 ? '\n✅ ALL ACCEPTANCE CHECKS PASSED' : `\n❌ ${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('acceptance error:', e.message); process.exit(1); });
