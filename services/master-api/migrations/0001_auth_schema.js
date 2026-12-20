'use strict';

exports.version = '0001';
exports.name = 'auth_schema';

/**
 * Phase 0.6 minimum authentication schema.
 *
 * - users table with superAdmin / admin / user roles, active / suspended / disabled status,
 *   auth_version for session invalidation, last_login_at and UTC timestamps.
 * - audit_logs table with privacy-preserving subject_hash for failed login tracking,
 *   metadata JSON for safe structured info, and required events support.
 *
 * If a users table already exists from legacy `database.sql`, this migration
 * extends it SAFELY (adds columns, widens ENUMs) instead of creating a duplicate.
 */

exports.up = async ({ pool: _pool, conn, log }) => {
  // ==== Users ====
  const [[usersExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'`
  );

  if (!usersExists.c) {
    log('creating users table');
    await conn.execute(
      `CREATE TABLE users (
         id             BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         email          VARCHAR(255) NOT NULL,
         password_hash  VARCHAR(255) NOT NULL,
         role           ENUM('user','admin','superAdmin') NOT NULL DEFAULT 'user',
         status         ENUM('active','suspended','disabled') NOT NULL DEFAULT 'active',
         auth_version   INT NOT NULL DEFAULT 1,
         last_login_at  DATETIME(6) NULL,
         created_at     DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at     DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
                                                        ON UPDATE CURRENT_TIMESTAMP(6),
         CONSTRAINT ux_users_email UNIQUE (email),
         INDEX ix_users_role_status (role, status)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
  } else {
    log('extending existing users table');
    // Schema alignment with Phase 0.6 requirements:
    //  1. Ensure role ENUM supports superAdmin (legacy has ENUM('user','admin'))
    //  2. Ensure status ENUM supports disabled (legacy has 'active','suspended','exhausted')
    //  3. Ensure columns auth_version / updated_at / last_login_at exist
    const [cols] = await conn.execute(
      `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT
         FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'`
    );
    const have = new Map(cols.map(c => [String(c.COLUMN_NAME).toLowerCase(), c]));

    if (!have.has('role')) {
      await conn.execute(`ALTER TABLE users ADD COLUMN role ENUM('user','admin','superAdmin') NOT NULL DEFAULT 'user'`);
    } else {
      const type = String(cols.find(c => String(c.COLUMN_NAME).toLowerCase() === 'role').COLUMN_TYPE);
      if (!/superAdmin/.test(type)) {
        await conn.execute(`ALTER TABLE users MODIFY COLUMN role ENUM('user','admin','superAdmin') NOT NULL DEFAULT 'user'`);
      }
    }

    if (!have.has('status')) {
      await conn.execute(`ALTER TABLE users ADD COLUMN status ENUM('active','suspended','disabled') NOT NULL DEFAULT 'active'`);
    } else {
      const statusType = String(cols.find(c => String(c.COLUMN_NAME).toLowerCase() === 'status').COLUMN_TYPE);
      if (!/disabled/.test(statusType)) {
        // Preserve legacy 'exhausted' in enum if present; disabled is the new canonical one.
        const values = /exhausted/.test(statusType)
          ? "ENUM('active','suspended','exhausted','disabled')"
          : "ENUM('active','suspended','disabled')";
        await conn.execute(`ALTER TABLE users MODIFY COLUMN status ${values} NOT NULL DEFAULT 'active'`);
      }
    }

    if (!have.has('auth_version'))
      await conn.execute(`ALTER TABLE users ADD COLUMN auth_version INT NOT NULL DEFAULT 1 AFTER status`);
    if (!have.has('last_login_at'))
      await conn.execute(`ALTER TABLE users ADD COLUMN last_login_at DATETIME(6) NULL AFTER auth_version`);
    if (!have.has('created_at'))
      await conn.execute(`ALTER TABLE users ADD COLUMN created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)`);
    if (!have.has('updated_at'))
      await conn.execute(
        `ALTER TABLE users ADD COLUMN updated_at DATETIME(6) NOT NULL
             DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)`
      );

    const [[uxEmail]] = await conn.execute(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'ux_users_email'`
    );
    if (!uxEmail.c) await conn.execute(`ALTER TABLE users ADD CONSTRAINT ux_users_email UNIQUE (email)`);

    const [[ixRole]] = await conn.execute(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'ix_users_role_status'`
    );
    if (!ixRole.c) await conn.execute(`ALTER TABLE users ADD INDEX ix_users_role_status (role, status)`);
  }

  // ==== Audit logs ====
  const [[auditExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_logs'`
  );

  if (!auditExists.c) {
    log('creating audit_logs table');
    await conn.execute(
      `CREATE TABLE audit_logs (
         id                    BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         event_type            VARCHAR(64) NOT NULL,
         actor_user_id         BIGINT UNSIGNED NULL,
         target_user_id        BIGINT UNSIGNED NULL,
         safe_identifier_hash  VARCHAR(64) NULL COMMENT 'SHA-256 prefix for failed-login subject, never PII',
         ip_hash               VARCHAR(64) NULL COMMENT 'optional HMAC of client IP for abuse review',
         metadata              JSON NULL,
         created_at            DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         INDEX ix_audit_event_time (event_type, created_at),
         INDEX ix_audit_actor (actor_user_id, created_at)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
  } else {
    log('audit_logs already exists; skipping create');
  }
};
