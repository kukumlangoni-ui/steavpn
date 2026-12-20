const crypto = require('node:crypto');
const { verifyPassword, hashPassword, customerPasswordPolicy, passwordPolicy } = require('./password');

const ADMIN_ROLES = new Set(['admin', 'superAdmin']);
const DUMMY_PASSWORD_HASH =
  'scrypt$lfn5Up-ujgj4aVfJjiLSmQ$Ymt6gMhZdvNlmuwyYx0obOiqLiGfhSnEvLwWlleSqhJ2LpiViUrCgA7QLgm3mH3w_u4XARH3TgK84v3FDAmmiw';

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    status: user.status,
    mustChangePassword: Number(user.must_change_password || 0) === 1,
  };
}

function subjectHash(email) {
  return crypto.createHash('sha256').update(String(email || '').trim().toLowerCase()).digest('hex').slice(0, 24);
}

function createAuthService({ users, audit, sessions }) {
  async function authenticateToken(token) {
    let payload;
    try {
      payload = sessions.verify(token);
    } catch {
      return null;
    }
    const user = await users.findById(payload.sub);
    if (!user || user.status !== 'active') return null;
    if ((user.auth_version || 0) !== payload.ver) return null;
    return user;
  }

  return {
    async login(emailInput, password, auditMeta) {
      const email = emailInput.trim().toLowerCase();
      const user = await users.findByEmail(email);
      const valid = await verifyPassword(password, user?.password_hash || DUMMY_PASSWORD_HASH);
      if (!user || !valid || user.status !== 'active' || !ADMIN_ROLES.has(user.role)) {
        await audit.record('ADMIN_LOGIN_FAILED', {
          safeIdentifierHash: subjectHash(email),
          ipHash: auditMeta?.ipHash || null,
          metadata: auditMeta?.ua ? { ua: auditMeta.ua } : null,
        });
        return null;
      }
      await users.recordLogin(user.id);
      await audit.record('ADMIN_LOGIN_SUCCESS', {
        actorUserId: user.id,
        ipHash: auditMeta?.ipHash || null,
      });
      return { token: sessions.sign(user), user: publicUser(user) };
    },

    async customerLogin(emailInput, password, auditMeta) {
      const email = emailInput.trim().toLowerCase();
      const user = await users.findByEmail(email);
      const valid = await verifyPassword(password, user?.password_hash || DUMMY_PASSWORD_HASH);
      if (!user || !valid || user.status !== 'active') {
        await audit.record('CUSTOMER_LOGIN_FAILED', {
          safeIdentifierHash: subjectHash(email),
          ipHash: auditMeta?.ipHash || null,
          metadata: auditMeta?.ua ? { ua: auditMeta.ua } : null,
        });
        return null;
      }
      await users.recordLogin(user.id);
      await audit.record('CUSTOMER_LOGIN_SUCCESS', {
        actorUserId: user.id,
        ipHash: auditMeta?.ipHash || null,
      });
      return { token: sessions.sign(user), user: publicUser(user) };
    },

    async registerCustomer(emailInput, password, auditMeta) {
      const email = emailInput.trim().toLowerCase();
      if (!customerPasswordPolicy(password)) {
        return { ok: false, code: 'WEAK_PASSWORD', error: 'Password needs at least 6 characters.' };
      }
      const existing = await users.findByEmail(email);
      if (existing) {
        return { ok: false, code: 'EMAIL_EXISTS', error: 'An account with this email already exists.' };
      }
      const passwordHash = await hashPassword(password);
      const user = await users.createCustomer(email, passwordHash);
      await audit.record('CUSTOMER_REGISTERED', {
        actorUserId: user.id,
        ipHash: auditMeta?.ipHash || null,
      });
      return { ok: true, token: sessions.sign(user), user: publicUser(user) };
    },

    async googleCustomerLogin(emailInput, auditMeta) {
      const email = String(emailInput || '').trim().toLowerCase();
      let user = await users.findByEmail(email);

      // Never turn an admin account into a customer Google session.
      if (user && (user.status !== 'active' || user.role !== 'customer')) {
        await audit.record('CUSTOMER_GOOGLE_LOGIN_FAILED', {
          safeIdentifierHash: subjectHash(email),
          ipHash: auditMeta?.ipHash || null,
        });
        return null;
      }

      if (!user) {
        // Google-auth customers still receive an unusable random local
        // password hash because password_hash is NOT NULL in the schema.
        const randomPassword = crypto.randomBytes(48).toString('base64url');
        user = await users.createCustomer(email, await hashPassword(randomPassword));

        await audit.record('CUSTOMER_GOOGLE_REGISTERED', {
          actorUserId: user.id,
          ipHash: auditMeta?.ipHash || null,
          metadata: { provider: 'google' },
        });
      }

      await users.recordLogin(user.id);

      await audit.record('CUSTOMER_GOOGLE_LOGIN_SUCCESS', {
        actorUserId: user.id,
        ipHash: auditMeta?.ipHash || null,
      });

      return {
        token: sessions.sign(user),
        user: publicUser(user),
      };
    },

    authenticateToken,

    async changeCustomerPassword(user, currentPassword, newPassword) {
      if (!customerPasswordPolicy(newPassword)) {
        return { ok: false, code: 'WEAK_PASSWORD' };
      }

      if (!(await verifyPassword(currentPassword, user.password_hash))) {
        return { ok: false, code: 'INVALID_CURRENT_PASSWORD' };
      }

      const updated = await users.changePassword(
        user.id,
        await hashPassword(newPassword)
      );

      await audit.record('CUSTOMER_PASSWORD_CHANGED', {
        actorUserId: user.id,
      });

      return {
        ok: true,
        token: sessions.sign(updated),
        user: publicUser(updated),
      };
    },

    async changePassword(user, currentPassword, newPassword) {
      if (!passwordPolicy(newPassword)) return { ok: false, code: 'WEAK_PASSWORD' };
      if (!(await verifyPassword(currentPassword, user.password_hash))) {
        return { ok: false, code: 'INVALID_CURRENT_PASSWORD' };
      }
      const updated = await users.changePassword(user.id, await hashPassword(newPassword));
      await audit.record('ADMIN_PASSWORD_CHANGED', { actorUserId: user.id });
      return { ok: true, token: sessions.sign(updated), user: publicUser(updated) };
    },
    publicUser,
    ADMIN_ROLES,
  };
}

module.exports = { ADMIN_ROLES, DUMMY_PASSWORD_HASH, publicUser, subjectHash, createAuthService };
