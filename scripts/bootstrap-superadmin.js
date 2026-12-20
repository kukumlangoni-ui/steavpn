#!/usr/bin/env node
'use strict';
/**
 * Idempotent SuperAdmin bootstrap.
 *
 * ENV VARS required (inherited from services/master-api/config → .env):
 *   ADMIN_BOOTSTRAP_EMAIL    — target email (only stea.africa@gmail.com allowed by default)
 *   ADMIN_BOOTSTRAP_PASSWORD — password to set; if the user exists and is being promoted,
 *                               password is OVERWRITTEN only if ADMIN_BOOTSTRAP_ALLOW_PASSWORD_RESET=true.
 * Optional:
 *   ADMIN_BOOTSTRAP_ALLOW_PROMOTION     = "true" — promote an existing non-admin email
 *   ADMIN_BOOTSTRAP_ALLOW_ANY_EMAIL     = "true" — bypass the single-email allowlist
 *   ADMIN_BOOTSTRAP_ALLOW_PASSWORD_RESET= "true" — overwrite password for existing account
 */

const path = require('node:path');
const fs = require('node:fs');

// Load root .env so we behave the same as the master API (db + auth secrets)
function loadRootEnv() {
  const envPath = path.resolve(__dirname, '../.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#')) continue;
    const i = line.indexOf('='); if (i < 1) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadRootEnv();

const ALLOWED_ADMIN_EMAIL = 'stea.africa@gmail.com';
const { hashPassword, passwordPolicy } = require('../services/master-api/password');
const { getPool } = require('../services/master-api/src/db');
const { createRepositories } = require('../services/master-api/repositories');
const { buildDatabaseConfig } = require('../services/master-api/src/db');

function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!domain || !local) return '***';
  const l = local.length > 2 ? local[0] + '*'.repeat(local.length - 2) + local[local.length - 1] : '*'.repeat(local.length);
  return `${l}@${domain}`;
}

async function main() {
  const email = (process.env.ADMIN_BOOTSTRAP_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD || '';

  if (!email) { console.error('bootstrap-superadmin: ADMIN_BOOTSTRAP_EMAIL is required in .env'); process.exit(2); }
  if (!password) { console.error('bootstrap-superadmin: ADMIN_BOOTSTRAP_PASSWORD is required in .env'); process.exit(2); }
  if (process.env.ADMIN_BOOTSTRAP_ALLOW_ANY_EMAIL !== 'true' && email !== ALLOWED_ADMIN_EMAIL) {
    console.error(`bootstrap-superadmin: ADMIN_BOOTSTRAP_EMAIL must be ${ALLOWED_ADMIN_EMAIL} unless ADMIN_BOOTSTRAP_ALLOW_ANY_EMAIL=true`);
    process.exit(2);
  }
  if (!passwordPolicy(password)) {
    console.error('bootstrap-superadmin: ADMIN_BOOTSTRAP_PASSWORD is too weak. Min 12 chars, upper+lower+number+symbol.');
    process.exit(2);
  }

  const cfg = buildDatabaseConfig();
  const pool = getPool(cfg);
  const connection = await pool.getConnection();
  const { audit } = createRepositories(pool);

  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute('SELECT id, email, role, status, password_hash FROM users WHERE email = ? FOR UPDATE', [email]);

    const passwordHash = await hashPassword(password);
    let userId, action;

    if (rows.length) {
      const user = rows[0];
      userId = user.id;
      if (user.role === 'superAdmin' && process.env.ADMIN_BOOTSTRAP_ALLOW_PASSWORD_RESET !== 'true') {
        action = 'noop';
        await connection.commit();
        console.log('SuperAdmin already exists; no changes made. email=' + maskEmail(user.email));
      } else if (user.role !== 'superAdmin' && process.env.ADMIN_BOOTSTRAP_ALLOW_PROMOTION !== 'true') {
        await connection.rollback();
        console.error(`bootstrap-superadmin: email ${maskEmail(user.email)} exists with role ${user.role}. Set ADMIN_BOOTSTRAP_ALLOW_PROMOTION=true to promote.`);
        process.exit(3);
      } else {
        action = user.role === 'superAdmin' ? 'reset-password' : 'promote+set-password';
        await connection.execute(
          `UPDATE users
              SET role = 'superAdmin', status = 'active',
                  password_hash = ?,
                  auth_version = auth_version + 1,
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE id = ?`,
          [passwordHash, user.id]
        );
        await connection.commit();
        console.log('SuperAdmin ' + action + ' succeeded. email=' + maskEmail(user.email));
      }
    } else {
      const [result] = await connection.execute(
        `INSERT INTO users (email, password_hash, role, status, auth_version, created_at, updated_at)
         VALUES (?, ?, 'superAdmin', 'active', 1, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [email, passwordHash]
      );
      userId = Number(result.insertId);
      action = 'created';
      await connection.commit();
      console.log('SuperAdmin created. email=' + maskEmail(email));
    }

    if (action !== 'noop') {
      try {
        await audit.record('SUPERADMIN_BOOTSTRAPPED', { actorUserId: userId, targetUserId: userId, metadata: { action } });
      } catch (_) { /* never fail the command for an audit write */ }
    }
    process.exit(0);
  } catch (e) {
    try { await connection.rollback(); } catch (_) {}
    console.error('bootstrap-superadmin failed:', e.message);
    process.exit(1);
  } finally {
    connection.release();
    await pool.end().catch(() => {});
  }
}

main().catch((e) => {
  console.error('bootstrap-superadmin unexpected failure:', e.message);
  if (e && e.stack) console.error('stack:', e.stack.split('\n').slice(0, 12).join('\n'));
  process.exit(1);
});
