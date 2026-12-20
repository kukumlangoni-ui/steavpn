#!/usr/bin/env node
/**
 * Let the OWNER set their final permanent superAdmin password,
 * replacing the temporary one-time credential file.
 *
 * Strict behavior:
 *   - Read current one-time password from chmod 0600 file into memory ONLY.
 *   - Owner enters new password TWICE via hidden-echo TTY prompts.
 *   - Enforce existing production password policy locally (exact same checks).
 *   - Require successful admin login with current one-time first.
 *   - Call existing /api/auth/admin/change-password endpoint (same scrypt,
 *     auth_version++, audit event).
 *   - After change, verify NEW password internally (login → me → access),
 *     and confirm auth_version increased.
 *   - NEVER print: old pw / new pw / hash / cookie / secret values.
 *   - DELETE the one-time file ONLY if ALL verifications pass.
 */
const fs = require('node:fs');
const _os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const readline = require('node:readline');

const BASE = process.env.STEA_BASE || 'https://steavpn.web.app';
const TARGET_EMAIL = 'stea.africa@gmail.com';
const ONETIME_DEFAULT = path.resolve(process.cwd(), '.secrets', 'stea-superadmin-onetime');
const ONETIME_PATH = process.env.STEA_ONETIME_PW_FILE || ONETIME_DEFAULT;

const https = require('node:https');
const http = require('node:http');
const { URL } = require('node:url');

const RESULT = {
  ownerPasswordSet: 'FAIL',
  oldOneTimeLogin: 'FAIL',
  newPasswordPolicy: 'FAIL',
  passwordChange: 'FAIL',
  newPasswordLogin: 'FAIL',
  meApi: 'FAIL',
  accessApi: 'FAIL',
  role: 'ISSUE',
  status: 'ISSUE',
  authVersionIncremented: 'NO',
  passwordPrinted: 'NO',
  oneTimeFileDeleted: 'NO',
  readyForOwnerLogin: 'NO',
};

function httpRequest(method, pathOrFull, opts = {}) {
  return new Promise((resolve, reject) => {
    const url = /^https?:/i.test(pathOrFull) ? new URL(pathOrFull) : new URL(BASE + pathOrFull);
    const h = url.protocol === 'https:' ? https : http;
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/html;q=0.9, */*;q=0.8',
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

// Matches services/master-api/password.js exactly.
function passwordPolicy(password) {
  return (
    typeof password === 'string' &&
    password.length >= 12 &&
    password.length <= 128 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

function setEcho(on) {
  if (process.stdin.isTTY) {
    const args = on ? ['echo'] : ['-echo'];
    spawnSync('stty', args, { stdio: ['inherit', 'inherit', 'inherit'] });
  }
}

function readHidden(prompt) {
  return new Promise((resolve, _reject) => {
    try { setEcho(false); } catch (_) { /* ignore */ }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(prompt, (answer) => {
      try { setEcho(true); } catch (_) { /* ignore */ }
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    process.once('SIGINT', () => {
      try { setEcho(true); } catch (_) { /* ignore */ }
      process.stdout.write('\n');
      rl.close();
      process.exit(130);
    });
  });
}

function extractSessionCookie(setCookies) {
  const hit = (setCookies.find(c => /^__session=/i.test(c)) || setCookies[0] || '');
  return hit.split(';')[0];
}

function readOneTimePassword() {
  const raw = fs.readFileSync(ONETIME_PATH, 'utf8').replace(/^\s+|\s+$/g, '');
  if (!raw) throw new Error('one-time password file is empty: ' + ONETIME_PATH);
  return raw;
}

(async () => {
  console.log('STEA VPN — SET OWNER FINAL ADMIN PASSWORD');
  console.log('Base:             ', BASE);
  console.log('Target email:     ', TARGET_EMAIL);
  console.log('One-time file:    ', ONETIME_PATH);
  console.log('No passwords, hashes, cookies, or secrets are printed below.');
  console.log('');

  let oldPw;
  try {
    oldPw = readOneTimePassword();
  } catch (e) {
    console.log('ERROR: Cannot read current one-time password file:', e.message);
    process.exit(1);
  }

  // Owner hidden input — two prompts
  const newPw1 = await readHidden('New permanent password: ');
  const newPw2 = await readHidden('Confirm new permanent password: ');
  if (newPw1 !== newPw2) {
    console.log('CHECK: Passwords do not match. Nothing changed.');
    process.exit(2);
  }
  if (!newPw1) {
    console.log('CHECK: Empty password supplied. Nothing changed.');
    process.exit(3);
  }
  if (!passwordPolicy(newPw1)) {
    console.log('CHECK: Policy violation — need 12–128 chars with lower, upper, digit, and symbol. Nothing changed.');
    process.exit(4);
  }
  RESULT.newPasswordPolicy = 'PASS';

  // Step 6: login with current one-time. Require success before continuing.
  console.log('Logging in with current one-time credential...');
  const oldLogin = await httpRequest('POST', '/api/auth/admin/login', { body: { email: TARGET_EMAIL, password: oldPw } });
  if (oldLogin.status !== 200) {
    console.log('Old one-time login failed HTTP ' + oldLogin.status + ' (one-time may already be revoked or invalid).');
    console.log('ABORTED. No changes. One-time file kept.');
    process.exit(5);
  }
  RESULT.oldOneTimeLogin = 'PASS';
  const oldCookie = extractSessionCookie(oldLogin.setCookies);

  // Get auth_version BEFORE change via /api/admin/me
  const beforeMe = await httpRequest('GET', '/api/admin/me', { cookie: oldCookie });
  let beforeMej;
  try { beforeMej = JSON.parse(beforeMe.body); } catch (_) { beforeMej = null; }
  const beforeAuthVersion = beforeMej?.auth_version;
  if (!beforeAuthVersion || beforeMej?.role !== 'superAdmin' || beforeMej?.status !== 'active') {
    console.log('Pre-check /api/admin/me failed (HTTP ' + beforeMe.status + '). Cannot safely proceed. No changes. One-time file kept.');
    process.exit(6);
  }

  // Step 8: POST change-password (old=onetime, new=owner input both match+policy)
  console.log('Submitting password change...');
  const cp = await httpRequest('POST', '/api/auth/admin/change-password', {
    cookie: oldCookie,
    body: { currentPassword: oldPw, newPassword: newPw1 },
  });
  if (cp.status !== 200) {
    let serverMsg = '';
    try { const j = JSON.parse(cp.body); if (j?.error) serverMsg = ' ' + j.error; } catch (_) {}
    console.log('Password change rejected HTTP ' + cp.status + serverMsg + '. ABORTED. One-time file NOT deleted.');
    process.exit(7);
  }
  RESULT.passwordChange = 'PASS';
  const _postChangeCookie = extractSessionCookie(cp.setCookies);

  // Step 10: Verify new password login works (internal in-process only)
  console.log('Verifying NEW password login...');
  const newLogin = await httpRequest('POST', '/api/auth/admin/login', { body: { email: TARGET_EMAIL, password: newPw1 } });
  if (newLogin.status !== 200) {
    console.log('NEW password login failed HTTP ' + newLogin.status + '. CRITICAL WARNING: password change endpoint returned 200 but new password does not log in. One-time file NOT deleted so you can still recover.');
    process.exit(8);
  }
  RESULT.newPasswordLogin = 'PASS';
  const newCookie = extractSessionCookie(newLogin.setCookies);

  // Step 11: me + access
  const meResp = await httpRequest('GET', '/api/auth/me', { cookie: newCookie });
  let mej;
  try { mej = JSON.parse(meResp.body); } catch (_) { mej = null; }
  const meUser = mej?.user || mej;
  if (meResp.status === 200 && meUser?.role === 'superAdmin') RESULT.meApi = 'PASS';
  RESULT.role = meUser?.role === 'superAdmin' ? 'superAdmin' : 'ISSUE';
  RESULT.status = meUser?.status === 'active' ? 'active' : 'ISSUE';

  const accResp = await httpRequest('GET', '/api/admin/access', { cookie: newCookie });
  let accj;
  try { accj = JSON.parse(accResp.body); } catch (_) { accj = null; }
  if (accResp.status === 200 && accj?.allowed === true && accj?.role === 'superAdmin') RESULT.accessApi = 'PASS';

  // Step 12: auth_version increased
  const afterMeResp = await httpRequest('GET', '/api/admin/me', { cookie: newCookie });
  let afterMej;
  try { afterMej = JSON.parse(afterMeResp.body); } catch (_) { afterMej = null; }
  const afterAuthVersion = afterMej?.auth_version;
  if (afterMeResp.status === 200 && Number.isFinite(beforeAuthVersion) && Number.isFinite(afterAuthVersion) && afterAuthVersion > beforeAuthVersion) {
    RESULT.authVersionIncremented = 'YES';
  }

  // All checks PASS → now safe to delete one-time file.
  const allOk =
    RESULT.newPasswordLogin === 'PASS' &&
    RESULT.meApi === 'PASS' &&
    RESULT.accessApi === 'PASS' &&
    RESULT.role === 'superAdmin' &&
    RESULT.status === 'active' &&
    RESULT.authVersionIncremented === 'YES' &&
    RESULT.passwordChange === 'PASS' &&
    RESULT.oldOneTimeLogin === 'PASS';

  if (allOk) {
    try {
      fs.unlinkSync(ONETIME_PATH);
      RESULT.oneTimeFileDeleted = 'YES';
    } catch (e) {
      console.log('WARNING: All password verifications PASSED but could not delete one-time file:', e.message);
      console.log('Delete manually:  rm ' + ONETIME_PATH);
      RESULT.oneTimeFileDeleted = 'NO';
    }
    RESULT.ownerPasswordSet = 'PASS';
    RESULT.readyForOwnerLogin = RESULT.oneTimeFileDeleted === 'YES' ? 'YES' : 'YES (manual file cleanup pending)';
  } else {
    RESULT.oneTimeFileDeleted = 'NO';
    RESULT.readyForOwnerLogin = 'NO';
  }

  // Strict final report block. Do not add passwords or secrets.
  console.log('');
  console.log('OWNER PASSWORD SET:          ' + RESULT.ownerPasswordSet);
  console.log('OLD ONE-TIME LOGIN:          ' + RESULT.oldOneTimeLogin);
  console.log('NEW PASSWORD POLICY:         ' + RESULT.newPasswordPolicy);
  console.log('PASSWORD CHANGE:             ' + RESULT.passwordChange);
  console.log('NEW PASSWORD LOGIN:          ' + RESULT.newPasswordLogin);
  console.log('/api/auth/me:                ' + RESULT.meApi);
  console.log('/api/admin/access:           ' + RESULT.accessApi);
  console.log('ROLE:                        ' + RESULT.role);
  console.log('STATUS:                      ' + RESULT.status);
  console.log('AUTH_VERSION INCREMENTED:    ' + RESULT.authVersionIncremented);
  console.log('PASSWORD PRINTED:            ' + RESULT.passwordPrinted);
  console.log('ONE-TIME FILE DELETED:       ' + RESULT.oneTimeFileDeleted);
  console.log('READY FOR OWNER LOGIN:       ' + RESULT.readyForOwnerLogin);

  process.exit(allOk && RESULT.oneTimeFileDeleted === 'YES' ? 0 : 10);
})().catch((e) => {
  try { setEcho(true); } catch (_) { /* ensure tty echo restored */ }
  console.error('SET-OWNER-PASSWORD ERROR:', e.name, e.message);
  process.exit(99);
});
