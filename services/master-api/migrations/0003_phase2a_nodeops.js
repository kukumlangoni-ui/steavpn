'use strict';

/**
 * 0003 — Phase 2A node operations + wg peer tables + job result store.
 *
 * Idempotent. Can be re-run safely: every ALTER / CREATE includes
 * IF NOT EXISTS or existence pre-checks.
 *
 * Does NOT store wg-easy password or WireGuard private keys in plaintext
 * secret columns. Values that absolutely must be recoverable (wg-easy
 * base URL + password) are encrypted-at-rest with CONFIG_ENCRYPTION_KEY.
 */

exports.version = '0003';
exports.name = 'phase2a_nodeops';

exports.up = async ({ pool: _pool, conn, log }) => {
  // ---------------------------------------------------------------------
  // 1. Extend vpn_nodes with operational columns
  // ---------------------------------------------------------------------
  log('extending vpn_nodes operational columns');

  const addCol = async (name, def) => {
    const [[row]] = await conn.execute(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vpn_nodes' AND COLUMN_NAME = ?`,
      [name],
    );
    if (!row.c) {
      await conn.execute(`ALTER TABLE vpn_nodes ADD COLUMN ${name} ${def}`);
    }
  };

  await addCol('last_heartbeat_at', 'DATETIME(6) NULL');
  await addCol('agent_version', 'VARCHAR(32) NULL');
  await addCol('wg_easy_version', 'VARCHAR(32) NULL');
  await addCol('wireguard_port', 'INT UNSIGNED NULL');
  await addCol('environment', "VARCHAR(16) NOT NULL DEFAULT 'production' COMMENT 'production | test | staging'");
  await addCol('cpu_percent', 'INT UNSIGNED NULL');
  await addCol('ram_percent', 'INT UNSIGNED NULL');
  await addCol('disk_percent', 'INT UNSIGNED NULL');
  await addCol('peer_count_current', 'INT UNSIGNED NULL');
  await addCol('peer_capacity', 'INT UNSIGNED NULL');
  await addCol('traffic_rx_gb', 'DECIMAL(14,3) UNSIGNED NOT NULL DEFAULT 0');
  await addCol('traffic_tx_gb', 'DECIMAL(14,3) UNSIGNED NOT NULL DEFAULT 0');
  await addCol('wg_base_url_enc', "BLOB NULL COMMENT 'AES-GCM encrypted wg-easy base URL'");
  await addCol('wg_admin_pass_enc', "BLOB NULL COMMENT 'AES-GCM encrypted wg-easy admin password'");
  await addCol('node_secret_version', "INT UNSIGNED NOT NULL DEFAULT 1");

  // Make sure the migration seed VPN row (us-01 / USA 01) reflects environment=test and the correct metadata
  log('ensuring usa-01 test node record exists');
  const [[existingRow]] = await conn.execute(
    `SELECT id, code, name, country, city, provider, status, public_hostname
       FROM vpn_nodes WHERE code = ? LIMIT 1`,
    ['us-01'],
  );
  if (!existingRow) {
    await conn.execute(
      `INSERT INTO vpn_nodes
         (code, name, country, city, provider, status, public_hostname, protocol, environment, wireguard_port)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'wireguard', 'test', 51820)`,
      ['USA-01', 'STEA USA 01', 'US', 'San Jose', 'Google Cloud', 'active', '34.122.235.239'],
    );
  } else {
    // Normalize any legacy seed row to the Phase 2A canonical values
    // (do NOT overwrite status if owner flipped to maintenance/offline; only update environment + wg port + provider text)
    await conn.execute(
      `UPDATE vpn_nodes
          SET name = ?,
              country = ?,
              city = ?,
              provider = CASE WHEN provider IN ('GCP','Google','gcp','google') THEN ? ELSE provider END,
              public_hostname = COALESCE(NULLIF(public_hostname, ''), ?),
              environment = 'test',
              wireguard_port = COALESCE(wireguard_port, 51820)
        WHERE code = ?`,
      ['STEA USA 01', 'US', 'San Jose', 'Google Cloud', '34.122.235.239', existingRow.code],
    );
    // Also rename code from legacy 'us-01' to canonical 'USA-01' if row was there under legacy code
    if (existingRow.code && existingRow.code !== 'USA-01') {
      try {
        await conn.execute(`UPDATE vpn_nodes SET code = 'USA-01' WHERE id = ?`, [existingRow.id]);
      } catch (dupErr) {
        if (!String(dupErr.message || '').includes('Duplicate')) throw dupErr;
      }
    }
  }

  // ---------------------------------------------------------------------
  // 2. node_secrets: rotation-ready per-node authentication material
  // ---------------------------------------------------------------------
  const [[nsExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'node_secrets'`,
  );
  if (!nsExists.c) {
    log('creating node_secrets table');
    await conn.execute(
      `CREATE TABLE node_secrets (
         id                  BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         node_id             BIGINT UNSIGNED NOT NULL,
         secret_version      INT UNSIGNED NOT NULL DEFAULT 1,
         token_hash          VARCHAR(128) NOT NULL COMMENT 'SHA-384 of raw token',
         token_prefix        VARCHAR(16) NOT NULL COMMENT 'first 12 chars of raw token for human id',
         status              ENUM('active','rotating','revoked') NOT NULL DEFAULT 'active',
         issued_at           DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         expires_at          DATETIME(6) NULL,
         revoked_at          DATETIME(6) NULL,
         last_used_at        DATETIME(6) NULL,
         created_at          DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at          DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         CONSTRAINT ux_node_secrets_version UNIQUE (node_id, secret_version),
         INDEX ix_node_secrets_node (node_id, status),
         CONSTRAINT fk_node_secrets_node FOREIGN KEY (node_id) REFERENCES vpn_nodes(id) ON DELETE CASCADE
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );
  }

  // ---------------------------------------------------------------------
  // 3. vpn_wg_peers: authoritative mapping vpn_device ↔ vpn_node ↔ wg peer id
  // ---------------------------------------------------------------------
  const [[peersExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vpn_wg_peers'`,
  );
  if (!peersExists.c) {
    log('creating vpn_wg_peers table');
    await conn.execute(
      `CREATE TABLE vpn_wg_peers (
         id                     BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         node_id                BIGINT UNSIGNED NOT NULL,
         device_id              BIGINT UNSIGNED NOT NULL,
         subscription_id        BIGINT UNSIGNED NOT NULL,
         user_id                BIGINT UNSIGNED NOT NULL,
         wg_peer_id             VARCHAR(128) NOT NULL COMMENT 'opaque id in wg-easy (usually UUID-ish)',
         wg_public_key          VARCHAR(64) NULL COMMENT 'public key only (never the private key)',
         peer_name              VARCHAR(128) NOT NULL,
         status                 ENUM('pending','active','disabled','revoked','failed') NOT NULL DEFAULT 'pending',
         allowed_ips_net        VARCHAR(128) NULL,
         address_assigned       VARCHAR(128) NULL,
         latest_rx_bytes        BIGINT UNSIGNED NOT NULL DEFAULT 0,
         latest_tx_bytes        BIGINT UNSIGNED NOT NULL DEFAULT 0,
         latest_metrics_at      DATETIME(6) NULL,
         created_at             DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         updated_at             DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
         disabled_at            DATETIME(6) NULL,
         revoked_at             DATETIME(6) NULL,
         CONSTRAINT ux_wg_peer_node_external UNIQUE (node_id, wg_peer_id),
         CONSTRAINT ux_wg_peer_device_node      UNIQUE (device_id, node_id),
         INDEX ix_wg_peer_device (device_id),
         INDEX ix_wg_peer_user (user_id),
         INDEX ix_wg_peer_sub (subscription_id),
         INDEX ix_wg_peer_status (status),
         CONSTRAINT fk_wg_peer_node   FOREIGN KEY (node_id)         REFERENCES vpn_nodes(id),
         CONSTRAINT fk_wg_peer_device FOREIGN KEY (device_id)       REFERENCES vpn_devices(id) ON DELETE CASCADE,
         CONSTRAINT fk_wg_peer_sub    FOREIGN KEY (subscription_id) REFERENCES subscriptions(id),
         CONSTRAINT fk_wg_peer_user   FOREIGN KEY (user_id)         REFERENCES users(id)
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );
  }

  // ---------------------------------------------------------------------
  // 4. vpn_devices: link devices to a specific node + wg peer row later
  // ---------------------------------------------------------------------
  log('extending vpn_devices for multi-node peer links');
  const devAdd = async (name, def) => {
    const [[row]] = await conn.execute(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vpn_devices' AND COLUMN_NAME = ?`,
      [name],
    );
    if (!row.c) await conn.execute(`ALTER TABLE vpn_devices ADD COLUMN ${name} ${def}`);
  };
  await devAdd('display_name', 'VARCHAR(128) NULL');
  await devAdd('customer_label', 'VARCHAR(128) NULL');

  // ---------------------------------------------------------------------
  // 5. provisioning_job_results: store structured (redacted) results per
  //    job — never store private keys / config content.
  // ---------------------------------------------------------------------
  const [[resExists]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'provisioning_job_results'`,
  );
  if (!resExists.c) {
    log('creating provisioning_job_results table');
    await conn.execute(
      `CREATE TABLE provisioning_job_results (
         id             BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
         job_id         BIGINT UNSIGNED NOT NULL,
         node_id        BIGINT UNSIGNED NULL,
         result_status  ENUM('claimed','dry-run','in-progress','succeeded','failed') NOT NULL,
         safe_summary   VARCHAR(512) NOT NULL COMMENT 'Short human-safe line for admin',
         result_json    JSON NULL COMMENT 'Structured data, NEVER include private keys',
         created_at     DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
         INDEX ix_pjr_job (job_id),
         INDEX ix_pjr_node (node_id),
         CONSTRAINT fk_pjr_job FOREIGN KEY (job_id) REFERENCES provisioning_jobs(id) ON DELETE CASCADE,
         CONSTRAINT fk_pjr_node FOREIGN KEY (node_id) REFERENCES vpn_nodes(id) ON DELETE SET NULL
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    );
  }

  // ---------------------------------------------------------------------
  // 6. Provisioning jobs: pin a job to a specific node; widen job_type ENUM
  // ---------------------------------------------------------------------
  log('extending provisioning_jobs with node_id');
  const jobAdd = async (name, def) => {
    const [[row]] = await conn.execute(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'provisioning_jobs' AND COLUMN_NAME = ?`,
      [name],
    );
    if (!row.c) await conn.execute(`ALTER TABLE provisioning_jobs ADD COLUMN ${name} ${def}`);
  };
  await jobAdd('node_id', 'BIGINT UNSIGNED NULL');
  await jobAdd('wg_peer_id_snapshot', 'VARCHAR(128) NULL');
  const jobIdx = async (idxName, ddl) => {
    const [[row]] = await conn.execute(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'provisioning_jobs' AND INDEX_NAME = ?`,
      [idxName],
    );
    if (!row.c) {
      try { await conn.execute(ddl); } catch (_) { /* dupe ignore */ }
    }
  };
  await jobIdx(
    'ix_jobs_node_status',
    `CREATE INDEX ix_jobs_node_status ON provisioning_jobs (node_id, status, lease_expires_at)`,
  );
  const [[fkExist]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'provisioning_jobs'
        AND CONSTRAINT_NAME = 'fk_jobs_node'`,
  );
  if (!fkExist.c) {
    try {
      await conn.execute(
        `ALTER TABLE provisioning_jobs ADD CONSTRAINT fk_jobs_node
           FOREIGN KEY (node_id) REFERENCES vpn_nodes(id) ON DELETE SET NULL`,
      );
    } catch (_) { /* duplicate FK ignore */ }
  }

  log('widening provisioning_jobs.job_type ENUM');
  await conn.execute(
    `ALTER TABLE provisioning_jobs
       MODIFY COLUMN job_type ENUM(
         'provision_subscription',
         'create_peer',
         'disable_peer',
         'enable_peer',
         'revoke_peer',
         'report_usage',
         'fetch_config',
         'fetch_qrcode'
       ) NOT NULL DEFAULT 'provision_subscription'`,
  );

  // ---------------------------------------------------------------------
  // 7. Indexes: lease-claim hot path must be fast (idempotency + status)
  // ---------------------------------------------------------------------
  log('adding provisioning_jobs claim-path indexes');
  const idxCheck = async (idxName) => {
    const [[row]] = await conn.execute(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'provisioning_jobs' AND INDEX_NAME = ?`,
      [idxName],
    );
    return !!row.c;
  };
  if (!(await idxCheck('ix_jobs_claim_status_lease'))) {
    try {
      await conn.execute(
        `CREATE INDEX ix_jobs_claim_status_lease
           ON provisioning_jobs (status, lease_expires_at, job_type)`,
      );
    } catch (e) { /* ignore duplicate index races */ }
  }
  if (!(await idxCheck('ix_jobs_sub_type_status'))) {
    await conn.execute(
      `CREATE INDEX ix_jobs_sub_type_status
         ON provisioning_jobs (subscription_id, job_type, status)`,
    );
  }
};

exports.down = async () => {
  // Phase 2A does not roll back tables. To revert manually:
  //   DROP TABLE provisioning_job_results, vpn_wg_peers, node_secrets;
  //   ALTER TABLE vpn_nodes DROP COLUMN last_heartbeat_at, ...;
  //   ALTER TABLE vpn_devices DROP COLUMN display_name, customer_label;
  //   ALTER TABLE provisioning_jobs MODIFY job_type ENUM('provision_subscription') NOT NULL DEFAULT 'provision_subscription';
  throw new Error('0003 down: rollback is a manual DBA operation. See inline comments.');
};
