const test = require('node:test');
const assert = require('node:assert/strict');
const { ADMIN_ROLES, createAuthService } = require('../auth');
const { createSessionService } = require('../session');
const { hashPassword, verifyPassword } = require('../password');

async function fixture() {
  const password = 'Correct-Horse-42!';
  const rows = [
    { id: 1, email: 'super@example.com', password_hash: await hashPassword(password), role: 'superAdmin', status: 'active', auth_version: 0 },
    { id: 2, email: 'admin@example.com', password_hash: await hashPassword(password), role: 'admin', status: 'active', auth_version: 0 },
    { id: 3, email: 'user@example.com', password_hash: await hashPassword(password), role: 'user', status: 'active', auth_version: 0 },
    { id: 4, email: 'disabled@example.com', password_hash: await hashPassword(password), role: 'admin', status: 'disabled', auth_version: 0 },
  ];
  const audits = [];
  const users = {
    findByEmail: async (email) => rows.find((row) => row.email === email) || null,
    findById: async (id) => rows.find((row) => String(row.id) === String(id)) || null,
    recordLogin: async (id) => { rows.find((row) => row.id === id).last_login_at = new Date(); },
    changePassword: async (id, passwordHash) => {
      const row = rows.find((item) => item.id === id);
      row.password_hash = passwordHash;
      row.auth_version += 1;
      return row;
    },
  };
  const audit = { record: async (event, data = {}) => audits.push({ event, data }) };
  const sessions = createSessionService({
    environment: 'test', authSecret: 'test-only-secret-that-is-longer-than-thirty-two-characters',
    cookieName: '__session', sessionTtlSeconds: 1800,
  });
  const auth = createAuthService({ users, audit, sessions });
  return { password, rows, audits, sessions, auth };
}

test('unknown email and wrong password receive identical authentication failure', async () => {
  const f = await fixture();
  assert.equal(await f.auth.login('missing@example.com', f.password), null);
  assert.equal(await f.auth.login('super@example.com', 'Wrong-Password-42!'), null);
  assert.equal(f.audits.filter((entry) => entry.event === 'ADMIN_LOGIN_FAILED').length, 2);
  assert.equal(JSON.stringify(f.audits).includes(f.password), false);
});

test('admin and superAdmin authenticate with short-lived signed sessions', async () => {
  const f = await fixture();
  for (const email of ['admin@example.com', 'super@example.com']) {
    const result = await f.auth.login(email, f.password);
    assert.ok(result);
    assert.equal(result.user.email, email);
    assert.equal('password_hash' in result.user, false);
    assert.equal(JSON.stringify(result).includes(f.password), false);
    const authenticated = await f.auth.authenticateToken(result.token);
    assert.equal(authenticated.email, email);
    assert.equal(ADMIN_ROLES.has(authenticated.role), true);
  }
  assert.equal(f.sessions.cookie.httpOnly, true);
  assert.equal(f.sessions.cookie.sameSite, 'lax');
  assert.equal(f.sessions.cookie.maxAge, 1_800_000);
});

test('normal user has no admin role and disabled admin cannot authenticate', async () => {
  const f = await fixture();
  const normal = await f.auth.authenticateToken(f.sessions.sign(f.rows[2]));
  assert.equal(normal.role, 'user');
  assert.equal(ADMIN_ROLES.has(normal.role), false);
  assert.equal(await f.auth.authenticateToken(f.sessions.sign(f.rows[3])), null);
  assert.equal(await f.auth.login('disabled@example.com', f.password), null);
});

test('missing, malformed, and modified session values are rejected', async () => {
  const f = await fixture();
  const token = f.sessions.sign(f.rows[0]);
  assert.throws(() => f.sessions.verify(''));
  assert.throws(() => f.sessions.verify('not-a-session'));
  assert.throws(() => f.sessions.verify(`${token}x`));
});

test('multiplexed session removal clears only the requested scope', async () => {
  const f = await fixture();
  const customerToken = f.sessions.sign({ ...f.rows[2], role: 'customer' });
  const adminToken = f.sessions.sign(f.rows[0]);

  const mergedCustomer = f.sessions.mergeCookie('', 'customer', customerToken);
  const mergedBoth = f.sessions.mergeCookie(mergedCustomer, 'admin', adminToken);

  assert.equal(f.sessions.tokenFromCookie(mergedBoth, 'customer'), customerToken);
  assert.equal(f.sessions.tokenFromCookie(mergedBoth, 'admin'), adminToken);

  const afterCustomerLogout = f.sessions.removeFromCookie(mergedBoth, 'customer');
  assert.equal(f.sessions.tokenFromCookie(afterCustomerLogout, 'customer'), null);
  assert.equal(f.sessions.tokenFromCookie(afterCustomerLogout, 'admin'), adminToken);

  const afterAdminLogout = f.sessions.removeFromCookie(afterCustomerLogout, 'admin');
  assert.equal(afterAdminLogout, null);
});

test('password change hashes new value, audits event, and invalidates old sessions', async () => {
  const f = await fixture();
  const login = await f.auth.login('super@example.com', f.password);
  const nextPassword = 'New-Strong-Password-73!';
  const changed = await f.auth.changePassword(f.rows[0], f.password, nextPassword);
  assert.equal(changed.ok, true);
  assert.equal(await verifyPassword(nextPassword, f.rows[0].password_hash), true);
  assert.equal(f.rows[0].password_hash.includes(nextPassword), false);
  assert.equal(await f.auth.authenticateToken(login.token), null);
  assert.equal((await f.auth.authenticateToken(changed.token)).email, 'super@example.com');
  assert.ok(f.audits.some((entry) => entry.event === 'ADMIN_PASSWORD_CHANGED'));
});

test('weak replacement password is rejected without changing stored hash', async () => {
  const f = await fixture();
  const before = f.rows[0].password_hash;
  const result = await f.auth.changePassword(f.rows[0], f.password, 'too-weak');
  assert.deepEqual(result, { ok: false, code: 'WEAK_PASSWORD' });
  assert.equal(f.rows[0].password_hash, before);
});
