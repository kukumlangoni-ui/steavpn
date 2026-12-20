'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createAuthService, publicUser } = require('../auth');
const { hashPassword, verifyPassword } = require('../password');

function makeFixture() {
  const rows = [];
  const auditEvents = [];

  const users = {
    async findByEmail(email) {
      return rows.find((r) => r.email === email) || null;
    },

    async findById(id) {
      return rows.find((r) => Number(r.id) === Number(id)) || null;
    },

    async recordLogin() {},

    async changePassword(id, passwordHash) {
      const row = rows.find((r) => Number(r.id) === Number(id));
      if (!row) return null;

      row.password_hash = passwordHash;
      row.must_change_password = 0;
      row.auth_version += 1;

      return { ...row };
    },
  };

  const audit = {
    async record(type, payload) {
      auditEvents.push({ type, payload });
    },
  };

  const sessions = {
    sign(user) {
      return `session:${user.id}:${user.auth_version}`;
    },

    verify(token) {
      const [, id, ver] = String(token).split(':');
      return {
        sub: Number(id),
        ver: Number(ver),
      };
    },
  };

  return {
    rows,
    auditEvents,
    sessions,
    auth: createAuthService({ users, audit, sessions }),
  };
}

test('public user exposes mustChangePassword', () => {
  const user = publicUser({
    id: 66,
    email: 'customer@example.com',
    role: 'customer',
    status: 'active',
    must_change_password: 1,
  });

  assert.equal(user.mustChangePassword, true);
});

test('temporary password login exposes forced-change state', async () => {
  const f = makeFixture();

  f.rows.push({
    id: 66,
    email: 'customer@example.com',
    password_hash: await hashPassword('TempPass9!'),
    role: 'customer',
    status: 'active',
    auth_version: 4,
    must_change_password: 1,
  });

  const result = await f.auth.customerLogin(
    'customer@example.com',
    'TempPass9!'
  );

  assert.ok(result);
  assert.equal(result.user.mustChangePassword, true);
});

test('customer password change clears flag and invalidates old session', async () => {
  const f = makeFixture();

  const oldPassword = 'TempPass9!';
  const newPassword = 'MyNewPassword8!';

  const row = {
    id: 66,
    email: 'customer@example.com',
    password_hash: await hashPassword(oldPassword),
    role: 'customer',
    status: 'active',
    auth_version: 4,
    must_change_password: 1,
  };

  f.rows.push(row);

  const oldToken = f.sessions.sign(row);

  const result = await f.auth.changeCustomerPassword(
    row,
    oldPassword,
    newPassword
  );

  assert.equal(result.ok, true);
  assert.equal(result.user.mustChangePassword, false);
  assert.equal(row.must_change_password, 0);
  assert.equal(row.auth_version, 5);

  assert.equal(
    await verifyPassword(oldPassword, row.password_hash),
    false
  );

  assert.equal(
    await verifyPassword(newPassword, row.password_hash),
    true
  );

  assert.equal(
    await f.auth.authenticateToken(oldToken),
    null
  );
});

test('wrong current password does not clear forced-change state', async () => {
  const f = makeFixture();

  const row = {
    id: 66,
    email: 'customer@example.com',
    password_hash: await hashPassword('TempPass9!'),
    role: 'customer',
    status: 'active',
    auth_version: 4,
    must_change_password: 1,
  };

  f.rows.push(row);

  const result = await f.auth.changeCustomerPassword(
    row,
    'WrongPassword!',
    'MyNewPassword8!'
  );

  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_CURRENT_PASSWORD');
  assert.equal(row.must_change_password, 1);
  assert.equal(row.auth_version, 4);
});

test('weak replacement does not clear forced-change state', async () => {
  const f = makeFixture();

  const row = {
    id: 66,
    email: 'customer@example.com',
    password_hash: await hashPassword('TempPass9!'),
    role: 'customer',
    status: 'active',
    auth_version: 4,
    must_change_password: 1,
  };

  f.rows.push(row);

  const result = await f.auth.changeCustomerPassword(
    row,
    'TempPass9!',
    '12345'
  );

  assert.equal(result.ok, false);
  assert.equal(result.code, 'WEAK_PASSWORD');
  assert.equal(row.must_change_password, 1);
  assert.equal(row.auth_version, 4);
});
