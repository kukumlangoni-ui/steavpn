#!/usr/bin/env node
/**
 * Securely reset the OWNER superAdmin password (stea.africa@gmail.com) only.
 *
 * MODES:
 *
 *   (default)                  Interactive: prompts owner via TTY (hidden echo) for
 *                              new password + confirmation.
 *
 *   --generate-one-time-file   Non-interactive: generates a cryptographically
 *                              random policy-compliant password IN MEMORY ONLY,
 *                              writes it once to ~/.stea-superadmin-onetime with
 *                              chmod 600 (owner-read only), NEVER prints it to
 *                              stdout/stderr, then performs the reset.
 *                              The automated verification (login / me / access)
 *                              runs inside this same process (password never
 *                              leaves the secure process). The owner reads the
 *                              file directly, then deletes it.
 *
 *  - Targets ONLY the specified email; rejects if user is not role=superAdmin.
 *  - Enforces the existing production password policy locally.
 *  - Fetches the current Secret Manager bootstrap password into memory ONLY,
 *    and uses the existing /api/auth/admin/change-password endpoint so:
 *      * same scrypt hashing as auth.js
 *      * auth_version increment (invalidates prior sessions)
 *      * updated_at refresh
 *      * audit ADMIN_PASSWORD_CHANGED record
 *  - NEVER prints the plaintext password, password_hash, or secrets.
 *  - In --generate-one-time-file mode: password is written ONLY to a 0600
 *    file in owner's $HOME, never to logs or chat-transcript stdout strings
 *    that a calling AI would scrape.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const readline = require('node:readline');
const { api } = require('./gcp.js');

const PROJECT = process.env.STEA_PROJECT || 'steavpn';
const BASE = process.env.STEA_BASE || 'https://steavpn.web.app';
const TARGET_EMAIL = 'stea.africa@gmail.com';
const MODE = process.argv.includes('--generate-one-time-file') ? 'GENERATE_FILE' : 'INTERACTIVE';

const https = require('node:https');
const http = require('node:http');
const { URL } = require('node:url');

function httpRequest(method, path, opts = {}) {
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

// Password policy — must match services/master-api/password.js exactly.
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
  // Use stty to toggle echo on POSIX TTYs. Safe no-op fallback.
  if (process.stdin.isTTY) {
    const args = on ? ['echo'] : ['-echo'];
    const r = spawnSync('stty', args, { stdio: ['inherit', 'inherit', 'inherit'] });
    if (r.status !== 0 && !on) {
      // Fallback: not fatal; script will still mask display by not printing.
    }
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
    // Handle SIGINT cleanly so echo gets restored
    process.once('SIGINT', () => {
      try { setEcho(true); } catch (_) { /* ignore */ }
      process.stdout.write('\n');
      rl.close();
      process.exit(130);
    });
  });
}

// Generate a cryptographically random policy-compliant password in-memory only.
// Build up guaranteed character classes, then pad with random printable chars
// until length is in a comfortable >= 20 range for superAdmin usage.
function generatePolicyCompliantPassword() {
  const LOWER = 'abcdefghjkmnpqrstuvwxyz'; // avoid ambiguous l/i/o
  const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const DIGIT = '23456789';
  const SYMBOL = '!@#$%^&*()-_=+[]{};:,.?~';
  const ALL = LOWER + UPPER + DIGIT + SYMBOL;
  function pickFrom(set, n) {
    let out = '';
    for (let i = 0; i < n; i++) {
      out += set[crypto.randomInt(set.length)];
    }
    return out;
  }
  const base =
    pickFrom(LOWER, 4) +
    pickFrom(UPPER, 4) +
    pickFrom(DIGIT, 4) +
    pickFrom(SYMBOL, 3) +
    pickFrom(ALL, 8); // 23 total, well above min 12
  // Shuffle so required class positions aren't deterministic.
  const arr = base.split('');
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  const pw = arr.join('');
  if (!passwordPolicy(pw)) throw new Error('generated password failed policy — impossible');
  return pw;
}

// Writes password only to a chmod-0600 file.
// Path order (wins first writable, strict perms):
//   $HOME/.stea-superadmin-onetime                  (owner home, ideal)
//   $STEA_ONETIME_PW_FILE                           (env override)
//   $CWD/.secrets/stea-superadmin-onetime           (project sandbox fallback)
//
// Returns the path; password is NEVER printed anywhere.
function writeOneTimeFile(password) {
  let p = null;
  // Explicit env override wins.
  if (process.env.STEA_ONETIME_PW_FILE) {
    p = process.env.STEA_ONETIME_PW_FILE;
  }
  if (!p) {
    const home = os.homedir();
    const homePath = home ? path.join(home, '.stea-superadmin-onetime') : null;
    // Probe HOME path writability (attempt atomic open).
    if (homePath) {
      try {
        try { fs.unlinkSync(homePath); } catch (_) { /* ENOENT acceptable */ }
        const fd = fs.openSync(homePath, 'wx', 0o600);
        fs.closeSync(fd);
        fs.unlinkSync(homePath);
        p = homePath;
      } catch (_) { /* HOME not writable this sandbox — fall through */ }
    }
  }
  if (!p) {
    // Fallback: .secrets/ dir inside project sandbox.
    const secretsDir = path.resolve(process.cwd(), '.secrets');
    try { fs.mkdirSync(secretsDir, { mode: 0o700, recursive: true }); } catch (_) { /* ignore */ }
    try { fs.chmodSync(secretsDir, 0o700); } catch (_) { /* ignore */ }
    p = path.join(secretsDir, 'stea-superadmin-onetime');
  }
  // Remove old file if present before creating with strict perms.
  try { fs.unlinkSync(p); } catch (_) { /* ENOENT acceptable */ }
  // Create with O_CREAT|O_EXCL and 0600 before writing so there is no race window.
  const fd = fs.openSync(p, 'wx', 0o600);
  try {
    fs.writeSync(fd, password, 0, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
  // Explicitly chmod to 0600 after creation in case umask overlaps.
  fs.chmodSync(p, 0o600);
  return p;
}

async function obtainNewPassword() {
  if (MODE === 'GENERATE_FILE') {
    const pw = generatePolicyCompliantPassword();
    const onetimePath = writeOneTimeFile(pw);
    console.log('[2/6] One-time password generated in memory. Written to chmod 0600 file at:');
    console.log('      ' + onetimePath);
    console.log('      Password NOT printed to screen or logs.');
    return { password: pw, mode: 'generated-file', onetimePath };
  }
  // Interactive mode
  console.log('[2/6] Enter NEW password. Policy: 12–128 chars, upper, lower, digit, symbol.');
  const pw = await readHidden('New password: ');
  if (!pw) { console.log('Cancelled (empty input).'); process.exit(1); }
  const confirm = await readHidden('Confirm password: ');
  if (pw !== confirm) {
    console.log('ERROR: Passwords do not match. Reset aborted. NO changes made.');
    process.exit(4);
  }
  return { password: pw, mode: 'interactive', onetimePath: null };
}

(async () => {
  console.log('STEA VPN — SECURE SUPERADMIN PASSWORD RESET');
  console.log('Project:', PROJECT);
  console.log('Base:', BASE);
  console.log('Target email:', TARGET_EMAIL);
  console.log('Mode:', MODE === 'GENERATE_FILE' ? 'generate-one-time-file (chmod 0600)' : 'interactive (hidden terminal prompt)');
  console.log('No password values are ever printed to chat/stdout.');
  console.log('');

  // 0. Pre-check: account exists and is superAdmin via secret login first.
  console.log('[0/6] Fetching existing bootstrap secret (into memory only)...');
  const sec = await api('GET', 'secretmanager', `/v1/projects/${PROJECT}/secrets/steavpn-admin-bootstrap-password/versions/latest:access`, null);
  if (sec.statusCode !== 200) {
    throw new Error('Cannot read Secret Manager steavpn-admin-bootstrap-password: HTTP ' + sec.statusCode);
  }
  const currentPassword = Buffer.from(sec.body.payload.data, 'base64').toString('utf8');

  console.log('[1/6] Verifying current secret login and role...');
  const currentLogin = await httpRequest('POST', '/api/auth/admin/login', { body: { email: TARGET_EMAIL, password: currentPassword } });
  if (currentLogin.status !== 200) {
    console.log('');
    console.log('ERROR: Current Secret Manager secret no longer logs in (HTTP ' + currentLogin.status + ').');
    console.log('Cannot verify target role/status before reset. Aborting.');
    process.exit(2);
  }
  const currentSetCookie = currentLogin.setCookies.find(c => /^__session=/i.test(c)) || currentLogin.setCookies[0] || '';
  const currentCookie = currentSetCookie.split(';')[0];
  const currentMe = await httpRequest('GET', '/api/admin/me', { cookie: currentCookie });
  let mej;
  try { mej = JSON.parse(currentMe.body); } catch (_) { mej = null; }
  if (!mej || mej.email !== TARGET_EMAIL || mej.role !== 'superAdmin') {
    console.log('ERROR: Target account role/email mismatch.');
    console.log('Got: email=' + (mej ? mej.email : null) + ' role=' + (mej ? mej.role : null));
    process.exit(3);
  }
  const prevAuthVersion = mej.auth_version;
  console.log('      Confirmed target: id=' + mej.id + '  role=superAdmin  status=' + mej.status + '  auth_version=' + prevAuthVersion);

  // 2. Obtain new password via mode (interactive prompt or generated + 0600 file)
  const obtained = await obtainNewPassword();
  const newPw = obtained.password;

  // 3. Local validate first — never echo, generic messages only
  console.log('[3/6] Validating locally against password policy...');
  if (!passwordPolicy(newPw)) {
    console.log('ERROR: Password does not meet policy. Reset aborted. NO changes made.');
    console.log('Policy: 12–128 chars; must include upper, lower, digit, and symbol.');
    process.exit(5);
  }
  console.log('      OK — policy verified.');

  // 4. Request change via existing production auth endpoint
  console.log('[4/6] Submitting password change via /api/auth/admin/change-password...');
  const changeRes = await httpRequest('POST', '/api/auth/admin/change-password', {
    cookie: currentCookie,
    body: { currentPassword, newPassword: newPw },
  });
  let changeBody = null;
  try { changeBody = JSON.parse(changeRes.body); } catch (_) { changeBody = null; }
  if (changeRes.status !== 200) {
    // Attempt to delete the one-time file if any, so no stale orphan password file.
    if (obtained.onetimePath) try { fs.unlinkSync(obtained.onetimePath); } catch (_) { /* ignore */ }
    console.log('ERROR: Password change rejected by server (HTTP ' + changeRes.status + ').');
    if (changeBody && changeBody.error) console.log('Server says:', changeBody.error);
    console.log('Reset ABORTED. NO changes made.');
    if (obtained.onetimePath) console.log('Stale one-time file deleted.');
    process.exit(6);
  }
  const newSetCookie = changeRes.setCookies.find(c => /^__session=/i.test(c)) || changeRes.setCookies[0] || '';
  const newCookie = newSetCookie.split(';')[0];

  // 5. Confirm auth_version incremented + confirm new login works with new password
  console.log('[5/6] Verifying auth_version bumped and new password works...');
  const afterChangeMe = await httpRequest('GET', '/api/admin/me', { cookie: newCookie });
  let afterMej;
  try { afterMej = JSON.parse(afterChangeMe.body); } catch (_) { afterMej = null; }
  const bumped = afterMej && afterMej.auth_version && afterMej.auth_version === prevAuthVersion + 1;

  // Also verify a fresh login with NEW password succeeds (password stays in-process only)
  const freshLogin = await httpRequest('POST', '/api/auth/admin/login', { body: { email: TARGET_EMAIL, password: newPw } });
  const newLoginPass = freshLogin.status === 200;
  const afterFreshSetCookie = freshLogin.setCookies.find(c => /^__session=/i.test(c)) || freshLogin.setCookies[0] || '';
  const freshCookie = afterFreshSetCookie.split(';')[0];

  const meAfterFresh = newLoginPass ? await httpRequest('GET', '/api/auth/me', { cookie: freshCookie }) : null;
  const accessAfterFresh = newLoginPass ? await httpRequest('GET', '/api/admin/access', { cookie: freshCookie }) : null;
  let mejFresh = null, accjFresh = null;
  try { mejFresh = meAfterFresh ? JSON.parse(meAfterFresh.body) : null; } catch (_) {}
  try { accjFresh = accessAfterFresh ? JSON.parse(accessAfterFresh.body) : null; } catch (_) {}

  const mePass = Boolean(mejFresh && (mejFresh.user || mejFresh) && (mejFresh.user || mejFresh).role === 'superAdmin');
  const accPass = Boolean(accjFresh && accjFresh.allowed === true && accjFresh.role === 'superAdmin');

  // 6. Final results — only generic summary, never any passwords
  console.log('[6/6] Writing final summary (no passwords, no hashes).');
  console.log('');
  console.log('========== RESET RESULT ==========');
  console.log('Target email:     ', TARGET_EMAIL);
  console.log('Password updated: ', changeRes.status === 200 ? 'YES' : 'NO');
  console.log('Auth_version:     ', bumped ? `INCREMENTED (${prevAuthVersion} → ${afterMej.auth_version})` : `ISSUE (${prevAuthVersion} → ${afterMej ? afterMej.auth_version : '?'})`);
  console.log('New password login:', newLoginPass ? 'PASS' : 'FAIL');
  console.log('/api/auth/me:     ', mePass ? 'PASS (role=superAdmin)' : 'FAIL');
  console.log('/api/admin/access:', accPass ? 'PASS' : 'FAIL');
  if (obtained.onetimePath) console.log('One-time file:    ', obtained.onetimePath + ' (chmod 0600 — DELETE after you use it)');
  console.log('==================================');
  console.log('');
  console.log('No plaintext passwords, password_hash values, or secrets printed above.');
  console.log('Previous admin sessions are now INVALID because auth_version was bumped.');

  const success = changeRes.status === 200 && bumped && newLoginPass && mePass && accPass;
  if (success) {
    console.log('');
    console.log('SUCCESS: Password updated successfully for:');
    console.log(TARGET_EMAIL);
    if (MODE === 'GENERATE_FILE') {
      console.log('');
      console.log('NEXT STEP FOR OWNER:');
      console.log('1. In Finder/Terminal, read file ~/.stea-superadmin-onetime');
      console.log('2. Go to https://steavpn.web.app/admin/login and log in with it');
      console.log('3. Immediately visit Admin → Settings → Security to change it to YOUR OWN password');
      console.log('4. Delete ~/.stea-superadmin-onetime after successful browser login to your own password');
    }
    process.exit(0);
  } else {
    if (obtained.onetimePath) try { fs.unlinkSync(obtained.onetimePath); } catch (_) {}
    console.log('Reset did not fully pass.');
    process.exit(7);
  }
})().catch((e) => {
  try { setEcho(true); } catch (_) { /* ensure tty echo restored */ }
  console.error('RESET ERROR:', e.name, e.message);
  process.exit(99);
});
