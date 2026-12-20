'use strict';

/**
 * 0009 — VPN Operations Control Plane.
 *
 * Adds:
 *   - provisioning_jobs.job_type ENUM widened with node-operation job types
 *     (health_check, refresh_metrics, sync_peers, restart_agent).
 *   - vpn_nodes columns for admin-managed capacity + maintenance metadata.
 *   - audit_logs index for fast DESC listing on the admin page.
 *   - VPN business_settings seed defaults that mirror VPN_SETTING_DEFAULTS
 *     in app.js so the Settings → VPN panel is DB-backed and editable.
 *
 * Idempotent — every ALTER / CREATE / INSERT is guarded by an existence
 * pre-check so re-running the migration is safe. Key names are aligned to
 * the existing app.js convention (vpn_*).
 */

exports.version = '0009';
exports.name = 'vpn_operations_control_plane';

exports.up = async ({ pool: _pool, conn, log }) => {
  // ---------------------------------------------------------------------
  // 1. Widen provisioning_jobs.job_type ENUM with node-operation job types.
  //    Keep this in sync with the runtime startup-widener in app.js.
  // ---------------------------------------------------------------------
  log('widening provisioning_jobs.job_type ENUM with node-operation types');
  try {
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
           'fetch_qrcode',
           'health_check',
           'refresh_metrics',
           'sync_peers',
           'restart_agent'
         ) NOT NULL DEFAULT 'provision_subscription'`,
    );
  } catch (e) {
    log(`job_type ENUM widen skipped: ${String(e.message || e).slice(0, 120)}`);
  }

  // ---------------------------------------------------------------------
  // 2. vpn_nodes: admin-managed capacity ceiling + maintenance metadata.
  // ---------------------------------------------------------------------
  log('extending vpn_nodes with admin capacity + maintenance columns');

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

  // peer_capacity already added by 0003; peer_capacity_admin lets the operator
  // set a ceiling below the raw node-reported value (e.g. reserve headroom).
  await addCol('peer_capacity_admin', 'INT UNSIGNED NULL');
  await addCol('provisioning_enabled', "TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'allow new create_peer jobs to target this node'");
  await addCol('maintenance_note', 'VARCHAR(255) NULL');
  await addCol('disabled_at', 'DATETIME(6) NULL');

  // ---------------------------------------------------------------------
  // 3. audit_logs: index for fast DESC listing on the admin page.
  // ---------------------------------------------------------------------
  log('ensuring audit_logs listing index');
  const [[auditIdx]] = await conn.execute(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_logs' AND INDEX_NAME = 'ix_audit_created_desc'`,
  );
  if (!auditIdx.c) {
    await conn.execute(`CREATE INDEX ix_audit_created_desc ON audit_logs (created_at DESC, id DESC)`);
  }

  // ---------------------------------------------------------------------
  // 4. Seed VPN business_settings defaults (idempotent INSERT IGNORE).
  //    Key names mirror VPN_SETTING_DEFAULTS in app.js so the Settings → VPN
  //    panel is DB-backed and editable without source edits.
  //
  //    NOTE on safety: vpn_provisioning_enabled seeds to '1' to match the
  //    existing code default. Real wg-easy mutation is still gated by the
  //    node-agent's STEA_DRY_RUN env (kept true during implementation per
  //    the project hard constraints). Operators flip STEA_DRY_RUN=false on
  //    the node VM to enable real peer creation; the master switch is a
  //    separate operational control.
  // ---------------------------------------------------------------------
  log('seeding VPN business_settings defaults');
  await conn.execute(
    `INSERT IGNORE INTO business_settings (setting_key, setting_value) VALUES
       ('vpn_provisioning_enabled', '1'),
       ('vpn_automatic_node_assignment', '1'),
       ('vpn_default_node_code', 'USA-01'),
       ('vpn_customer_device_registration_enabled', '1'),
       ('vpn_customer_qr_enabled', '1'),
       ('vpn_customer_config_download_enabled', '1'),
       ('vpn_usage_monitoring_enabled', '1'),
       ('vpn_auto_disable_expired', '1'),
       ('vpn_auto_disable_exhausted', '1'),
       ('vpn_heartbeat_online_seconds', '45'),
       ('vpn_heartbeat_offline_seconds', '120'),
       ('vpn_provisioning_lease_seconds', '90'),
       ('vpn_provisioning_max_attempts', '3'),
       ('vpn_global_maintenance_mode', '0')`,
  );

  log('0009 vpn_operations_control_plane applied');
};
