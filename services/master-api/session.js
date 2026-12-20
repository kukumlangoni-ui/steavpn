const crypto = require('node:crypto');

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function createSessionService(config) {
  const customerTtlSeconds = Number(
    config.customerSessionTtlSeconds ||
    config.sessionTtlSeconds ||
    2592000
  );

  const adminTtlSeconds = Number(
    config.adminSessionTtlSeconds ||
    604800
  );

  function isPrivileged(user) {
    return user?.role === 'admin' || user?.role === 'superAdmin';
  }

  function ttlFor(user) {
    return isPrivileged(user)
      ? adminTtlSeconds
      : customerTtlSeconds;
  }

  function cookieFor(user) {
    return {
      httpOnly: true,
      secure: config.environment === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: ttlFor(user) * 1000,
    };
  }

  const sharedCookie = {
    httpOnly: true,
    secure: config.environment === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: Math.max(customerTtlSeconds, adminTtlSeconds) * 1000,
  };

  function sign(user) {
    const ttl = ttlFor(user);

    const payload = encode({
      sub: String(user.id),
      role: user.role,
      ver: user.auth_version || 0,
      exp: Math.floor(Date.now() / 1000) + ttl,
      jti: crypto.randomUUID(),
    });

    const signature = crypto
      .createHmac('sha256', config.authSecret)
      .update(payload)
      .digest('base64url');

    return `${payload}.${signature}`;
  }

  function verify(token) {
    const [payload, signature] = String(token).split('.');

    if (!payload || !signature) {
      throw new Error('Invalid session');
    }

    const expected = crypto
      .createHmac('sha256', config.authSecret)
      .update(payload)
      .digest();

    const actual = Buffer.from(signature, 'base64url');

    if (
      actual.length !== expected.length ||
      !crypto.timingSafeEqual(actual, expected)
    ) {
      throw new Error('Invalid session');
    }

    const decoded = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    );

    if (
      !decoded.exp ||
      decoded.exp <= Math.floor(Date.now() / 1000)
    ) {
      throw new Error('Expired session');
    }

    return decoded;
  }

  function decodeCookie(rawCookie) {
    const empty = { customer: null, admin: null };

    if (!rawCookie) return empty;

    const raw = String(rawCookie);

    // New multiplexed cookie.
    if (raw.startsWith('m1.')) {
      try {
        const body = JSON.parse(
          Buffer.from(raw.slice(3), 'base64url').toString('utf8')
        );

        return {
          customer:
            typeof body?.c === 'string' && body.c.length > 10
              ? body.c
              : null,
          admin:
            typeof body?.a === 'string' && body.a.length > 10
              ? body.a
              : null,
        };
      } catch {
        return empty;
      }
    }

    // Backwards compatibility with the existing single-token cookie.
    try {
      const decoded = verify(raw);

      if (
        decoded?.role === 'admin' ||
        decoded?.role === 'superAdmin'
      ) {
        return { customer: null, admin: raw };
      }

      return { customer: raw, admin: null };
    } catch {
      return empty;
    }
  }

  function encodeCookie(slots) {
    const body = {};

    if (slots.customer) body.c = slots.customer;
    if (slots.admin) body.a = slots.admin;

    if (!body.c && !body.a) return null;

    return `m1.${Buffer.from(JSON.stringify(body)).toString('base64url')}`;
  }

  function tokenFromCookie(rawCookie, scope) {
    const slots = decodeCookie(rawCookie);
    return scope === 'admin' ? slots.admin : slots.customer;
  }

  function mergeCookie(rawCookie, scope, token) {
    const slots = decodeCookie(rawCookie);

    if (scope === 'admin') {
      slots.admin = token;
    } else {
      slots.customer = token;
    }

    return encodeCookie(slots);
  }

  function removeFromCookie(rawCookie, scope) {
    const slots = decodeCookie(rawCookie);

    if (scope === 'admin') {
      slots.admin = null;
    } else {
      slots.customer = null;
    }

    return encodeCookie(slots);
  }

  return {
    // Kept for existing tests/tools.
    cookie: cookieFor({ role: 'customer' }),
    cookieFor,
    sharedCookie,

    sign,
    verify,

    tokenFromCookie,
    mergeCookie,
    removeFromCookie,
  };
}

module.exports = { createSessionService };
