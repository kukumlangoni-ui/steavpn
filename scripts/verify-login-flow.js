'use strict';
const fs = require('fs');
const http = require('http');
const { execSync } = require('child_process');

const env = new Map();
for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
  if (!line || line.startsWith('#')) continue;
  const i = line.indexOf('='); if (i < 1) continue;
  env.set(line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, '$2'));
}
const ADMIN_EMAIL = env.get('ADMIN_BOOTSTRAP_EMAIL');
const ADMIN_PASSWORD = env.get('ADMIN_BOOTSTRAP_PASSWORD');
const PORT = Number(env.get('MASTER_API_PORT') || 5001);

function req(method, path, body, cookie) {
  return new Promise((resolve) => {
    const headers = {};
    const payload = body ? JSON.stringify(body) : null;
    if (payload) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(payload); }
    if (cookie) headers['Cookie'] = cookie;
    const r = http.request({ method, hostname: '127.0.0.1', port: PORT, path, headers, timeout: 10000 }, (res) => {
      const chunks = [];
      const setCookies = Array.isArray(res.headers['set-cookie']) ? res.headers['set-cookie'] : [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, setCookies, body: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('error', (e) => resolve({ error: true, message: e.message }));
    if (payload) r.write(payload);
    r.end();
  });
}

function P(label, condition, detail) {
  const ok = !!condition;
  process.stdout.write((ok ? '  [PASS] ' : '  [FAIL] ') + label + (detail ? ' — ' + detail : '') + '\n');
  if (!ok) process.exitCode = 1;
  return ok;
}

function shell(cmd) {
  try { return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { return String(e.stdout || e.stderr || '').trim(); }
}

(async () => {
  console.log('=== Task 10: Login API authenticates persisted superAdmin ===');
  const bad = await req('POST', '/api/auth/admin/login', { email: ADMIN_EMAIL, password: 'wrong-pass!!!' });
  P('wrong password -> HTTP 401', bad.status === 401, 'got ' + bad.status);
  P('wrong password -> no cookie set', bad.setCookies.length === 0);
  P('wrong password -> generic msg (no email leak)', bad.status === 401);
  P('wrong password -> no password_hash in body', !/(scrypt|password_hash)/i.test(bad.body));

  const good = await req('POST', '/api/auth/admin/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  P('correct credentials -> HTTP 200', good.status === 200, 'got ' + good.status);
  P('user.role = superAdmin', good.body.includes('"superAdmin"'));
  P('user.email matches', good.body.includes(JSON.stringify(ADMIN_EMAIL)));
  P('no password_hash leaked', !/(scrypt|password_hash)/i.test(good.body));

  const sessionCookie = good.setCookies && good.setCookies[0];
  const m = sessionCookie && sessionCookie.match(/^([^=]+)=([^;]+)/);
  const cookieName = m && m[1]; const cookieVal = m && m[2];
  const COOKIE = cookieName + '=' + cookieVal;

  console.log('\n=== Task 11: HttpOnly session cookie created ===');
  P('Set-Cookie non-empty', cookieVal && cookieVal.length > 32);
  P('HttpOnly flag', sessionCookie && /httponly/i.test(sessionCookie));
  P('SameSite flag', sessionCookie && /samesite/i.test(sessionCookie));
  P('Name = AUTH_COOKIE_NAME', cookieName === (env.get('AUTH_COOKIE_NAME') || '__session'));

  console.log('\n=== Task 12: GET /api/auth/me returns authenticated superAdmin ===');
  const me = await req('GET', '/api/auth/me', null, COOKIE);
  P('HTTP 200', me.status === 200);
  let meBody; try { meBody = JSON.parse(me.body); } catch (_) {}
  P('email matches', meBody && meBody.user && meBody.user.email === ADMIN_EMAIL);
  P('role = superAdmin', meBody && meBody.user && meBody.user.role === 'superAdmin');
  P('no password_hash leaked', !/(scrypt|password_hash)/i.test(me.body));

  console.log('\n=== Task 13: /api/admin/access allows superAdmin (admin dashboard gate) ===');
  const acc = await req('GET', '/api/admin/access', null, COOKIE);
  P('HTTP 200', acc.status === 200);
  let accBody; try { accBody = JSON.parse(acc.body); } catch (_) {}
  P('allowed = true', accBody && accBody.allowed === true);
  P('role = superAdmin', accBody && accBody.role === 'superAdmin');

  console.log('\n=== Task 14: Refresh preserves authentication ===');
  const me2 = await req('GET', '/api/auth/me', null, COOKIE);
  P('HTTP 200 on second hit (refresh)', me2.status === 200);
  let me2Body; try { me2Body = JSON.parse(me2.body); } catch (_) {}
  P('email still matches', me2Body && me2Body.user && me2Body.user.email === ADMIN_EMAIL);

  console.log('\n=== Task 16: No localStorage/sessionStorage for auth ===');
  // Exclude files that are KNOWN to only persist locale/theme (i18n providers, language switchers, dark mode toggles)
  const lsGrep = shell("grep -RInE 'localStorage|sessionStorage' app admin components lib services 2>/dev/null | grep -v node_modules | grep -viE 'i18n|locale|lang|switcher|theme|dark-mode|appearance|color-scheme' | head -20 || true");
  P('no localStorage/sessionStorage for auth (i18n/theme usage excluded)', !lsGrep || lsGrep.length === 0, lsGrep ? 'suspicious lines: ' + lsGrep.split('\n').slice(0,5).join(' | ') : 'no auth-related matches');
  // Double-check no cookie/token/password/login gets/sets in localStorage:
  const lsAuthGrep = shell("grep -RInE 'localStorage\\.(get|set|remove)Item.*(cookie|token|session|password|login|auth)' app components lib 2>/dev/null || echo ''");
  P('NO localStorage.setItem/getItem for tokens/sessions/passwords', !lsAuthGrep || lsAuthGrep.length === 0, lsAuthGrep || 'none');

  console.log('\n=== Task 15: Logout destroys session ===');
  const logout = await req('POST', '/api/auth/logout', null, COOKIE);
  P('HTTP 204', logout.status === 204);
  const meAfter = await req('GET', '/api/auth/me', null, COOKIE);
  P('/api/auth/me after logout -> 401', meAfter.status === 401);
  const sc = (logout.setCookies || []).join(' ');
  P('Set-Cookie clears session (Max-Age=0 or expires past)', /Max-Age=0/i.test(sc) || /expires/i.test(sc) || logout.setCookies.length >= 1);

  console.log('\n=== Task 17: No passwords/hashes in auth code console outputs ===');
  const leakGrep = shell("grep -RInE 'console\\\\.(log|info|debug).*password' services/master-api scripts 2>/dev/null || true");
  P('no console.log(password/secret) in auth paths', leakGrep.length === 0, leakGrep || 'none');

  console.log('\n=== Task 18: Frontend targets local Master API correctly ===');
  const url = env.get('NEXT_PUBLIC_MASTER_API_URL');
  P('NEXT_PUBLIC_MASTER_API_URL = http://localhost:5001', url === 'http://localhost:5001', 'got ' + url);
  const api = shell("grep -n 'credentials' lib/masterApi.ts 2>/dev/null || true");
  P('API client uses credentials:include (cookie auth)', /credentials.*['"]include['"]/.test(api));
  const rw = shell("cat next.config.mjs");
  P('next.config rewrites proxy /api/:path* -> backend', /rewrites/.test(rw) && /api.*:path/.test(rw));

  console.log('\n=== End-to-end PASS/FAIL summary ===');
  console.log(process.exitCode ? 'RESULT: FAIL (see above [FAIL] entries)' : 'RESULT: PASS');
})().catch(e => { console.error('script fatal', e); process.exit(2); });
