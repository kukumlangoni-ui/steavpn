'use strict';

/**
 * nodeAuth — per-node credential verification + token generation helpers.
 *
 * Design goals:
 *  - Each node owns a high-entropy raw bearer token (stored ONLY in node
 *    env + shown ONCE to admin at issue time via CLI / script).
 *  - Master stores only a SHA-384 hash + a short prefix for human lookups.
 *  - Rotation: node can present old token while new token is being
 *    deployed because master accepts active+rotating rows.
 *  - Idempotency is provided by combining (node_id, secret_version).
 *
 * Token format:
 *   stea_nt_<base62(32 random bytes)><crc8 check byte encoded as 2 hex>
 *   We deliberately keep it opaque. The master validates *by hash*, not
 *   by parsing. The only reason for the prefix+CRC is quick operator
 *   id and local typo detection before hashing.
 */

const crypto = require('crypto');

const TOKEN_PREFIX = 'stea_nt_';

function sha384(buf) {
  return crypto.createHash('sha384').update(buf).digest('hex');
}

function base62(buf) {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const digits = [];
  // Big integer conversion (slow for huge buffers, fine for 32 bytes).
  let value = 0n;
  for (const b of buf) value = (value << 8n) + BigInt(b);
  if (value === 0n) return alphabet[0];
  while (value > 0n) {
    digits.push(alphabet[Number(value % 62n)]);
    value = value / 62n;
  }
  return digits.reverse().join('');
}

function crc8(buf) {
  let c = 0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let j = 0; j < 8; j++) c = (c >>> 1) ^ ((c & 1) ? 0x8c : 0);
  }
  return c & 0xff;
}

function generateNodeToken() {
  const rand = crypto.randomBytes(32);
  const body = base62(rand);
  const bodyBuf = Buffer.from(body, 'utf8');
  const crc = crc8(bodyBuf).toString(16).padStart(2, '0');
  const raw = TOKEN_PREFIX + body + crc;
  const hash = sha384(Buffer.from(raw, 'utf8'));
  const prefix = raw.slice(0, 12); // e.g. 'stea_nt_ABCD'
  return { raw, hash, prefix };
}

function tokenLooksSane(raw) {
  if (!raw || typeof raw !== 'string') return false;
  if (!raw.startsWith(TOKEN_PREFIX)) return false;
  if (raw.length < 40 || raw.length > 256) return false;
  const rest = raw.slice(TOKEN_PREFIX.length);
  // last 2 chars are hex CRC8
  const body = rest.slice(0, -2);
  const crcPart = rest.slice(-2);
  if (!/^[0-9a-f]{2}$/i.test(crcPart)) return false;
  const expected = crc8(Buffer.from(body, 'utf8'));
  return parseInt(crcPart, 16) === expected;
}

function hashRawToken(raw) {
  return sha384(Buffer.from(String(raw || ''), 'utf8'));
}

/**
 * Middleware. Read token from Authorization: Bearer <token>.
 * Populate req.node = { id, code, secret_version }.
 * Otherwise return 401 via next(Boom-ish plain Error with .statusCode=401)
 * so app.js error handler renders JSON.
 */
function createNodeAuthMiddleware({ repos, pool: _pool }) {
  async function findActiveSecretByHash(hash) {
    if (!repos || typeof repos.nodeSecrets?.findByHash !== 'function') {
      // Graceful fallback: pure SQL lookup so this module still works in
      // tests that do not fully populate the repos object.
      return null;
    }
    return repos.nodeSecrets.findByHash(hash);
  }

  return async function requireNode(req, _res, next) {
    try {
      const auth = req.headers && (req.headers.authorization || req.headers.Authorization);
      if (!auth || typeof auth !== 'string' || !auth.toLowerCase().startsWith('bearer ')) {
        const err = new Error('Missing or invalid Authorization header');
        err.statusCode = 401;
        err.code = 'NODE_AUTH_MISSING';
        return next(err);
      }
      const raw = auth.slice('bearer '.length).trim();
      if (!tokenLooksSane(raw)) {
        const err = new Error('Malformed node token');
        err.statusCode = 401;
        err.code = 'NODE_AUTH_MALFORMED';
        return next(err);
      }
      const hash = hashRawToken(raw);
      let secret = await findActiveSecretByHash(hash);
      // Fallback direct query — repo layer may not have nodeSecrets defined during bootstrap tests
      if (!secret && req.app && req.app.get && typeof (req.app.get('pool')?.execute) === 'function') {
        const pool = req.app.get('pool');
        const [rows] = await pool.execute(
          `SELECT ns.id, ns.node_id, ns.secret_version, ns.token_prefix, ns.status, ns.expires_at,
                  n.code AS node_code, n.status AS node_status, n.environment AS node_environment
             FROM node_secrets ns
             JOIN vpn_nodes n ON n.id = ns.node_id
            WHERE ns.token_hash = ?
              AND ns.status IN ('active','rotating')
              AND (ns.expires_at IS NULL OR ns.expires_at > CURRENT_TIMESTAMP(6))
            LIMIT 1`,
          [hash],
        );
        secret = rows[0] || null;
      }
      if (!secret) {
        const err = new Error('Unknown node token');
        err.statusCode = 401;
        err.code = 'NODE_AUTH_UNKNOWN';
        return next(err);
      }
      if (!secret.node_status || secret.node_status !== 'active') {
        const err = new Error('Node disabled');
        err.statusCode = 403;
        err.code = 'NODE_AUTH_NODE_DISABLED';
        return next(err);
      }
      // Bump last_used_at — best effort, do not block request
      if (repos?.nodeSecrets?.recordUse) {
        repos.nodeSecrets.recordUse(secret.id).catch(() => {});
      } else if (req.app?.get?.('pool')) {
        const pool = req.app.get('pool');
        pool.execute(
          'UPDATE node_secrets SET last_used_at = CURRENT_TIMESTAMP(6) WHERE id = ?',
          [secret.id],
        ).catch(() => {});
      }

      req.node = {
        id: secret.node_id,
        code: secret.node_code,
        secretVersion: secret.secret_version,
        environment: secret.node_environment,
      };
      next();
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      if (!e.statusCode) e.statusCode = 500;
      next(e);
    }
  };
}

module.exports = {
  TOKEN_PREFIX,
  generateNodeToken,
  tokenLooksSane,
  hashRawToken,
  createNodeAuthMiddleware,
};
