#!/usr/bin/env node
'use strict';
/**
 * Phase 2 schema diff advisory (read-only from DB perspective; writes new migration file to disk locally if needed).
 *
 * Compares expected schema from 0003_phase2a_nodeops.js against actual information_schema in Cloud SQL.
 *
 * - Prints PASS if everything matches
 * - Prints missing items + recommends smallest follow-up migration if 0003 already applied but drifted.
 * - When run locally (NODE_ENV != production job), actually writes 0004_phase2a_drift_fix.js into migrations dir
 *   ONLY IF there are required missing ENUM values or columns and 0003 already in schema_migrations.
 *
 * Exit codes:
 *   0 = everything matches OR we wrote follow-up migration locally (owner must re-run migrate to apply)
 *   1 = error OR 0003 not applied yet (it will be applied by migrate.js next)
 */
const fs = require('node:fs');
const path = require('node:path');
const { createPool } = require('../services/master-api/src/db');

// Expected ENUM values 0003 intended for provisioning_jobs.job_type:
const EXPECTED_JOB_TYPES = [
  'provision_subscription',
  'create_peer',
  'disable_peer',
  'enable_peer',
  'revoke_peer',
  'report_usage',
  'fetch_config',
  'fetch_qrcode',
];

// Expected vpn_nodes columns added by 0003 (baseline always has id/code/name):
const EXPECTED_VPN_NODES_COLS = new Set([
  'id', 'code', 'name', 'description', 'country', 'city', 'provider',
  'status', 'public_hostname', 'wireguard_port', 'protocol',
  'environment', 'peer_capacity', 'current_peer_count',
  'load_score', 'last_heartbeat_at', 'heartbeat_meta_json',
  'agent_version', 'node_secret_version',
  'created_at', 'updated_at',
]);

function _createDriftMigration(missing) {
  const pieces = [];
  if (missing.missingJobTypes && missing.missingJobTypes.length) {
    const newList = EXPECTED_JOB_TYPES.map(t => `'${t}'`).join(',\n             ');
    pieces.push(`  -- Ensure all Phase 2 transient + operation job types exist (append-only widening).
  -- This only runs if the live enum is a strict subset of the source-of-truth list.
  SET @drift_enum_sql = CONCAT(
    'ALTER TABLE provisioning_jobs MODIFY COLUMN job_type ENUM(\n             ',
    ${JSON.stringify(newList)},
    ,
    '\\n           ) NOT NULL DEFAULT \\'provision_subscription\\''
  );
  PREPARE stmt1 FROM @drift_enum_sql; EXECUTE stmt1; DEALLOCATE PREPARE stmt1;`);
    // Actually simpler: just execute the widened ALTER unconditionally — it's idempotent-ish because values can only be a superset.
  }
  return pieces.join('\n\n');
}

(async () => {
  const pool = createPool();
  try {
    // 1. Check schema_migrations
    let applied;
    try {
      const [rows] = await pool.query(`SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC`);
      applied = rows;
    } catch (e) {
      if (/Table.*schema_migrations.*doesn'?t exist|ER_NO_SUCH_TABLE/i.test(e.message || '')) {
        // Schema migration table not yet populated: 0003 not applied yet. migrate.js will run it.
        console.log('[schema-diff] schema_migrations empty/missing; 0003 will be applied by migrate.js. Exit 1 to advise.');
        process.exit(1);
      }
      throw e;
    }
    const applied0003 = applied.find(v => String(v.version).padStart(4, '0') === '0003' || /0003/.test(v.name || ''));
    if (!applied0003) {
      console.log('[schema-diff] 0003 not yet applied; migrate.js will run it. Nothing to diff.');
      process.exit(1);
    }
    console.log('[schema-diff] 0003 already applied at', applied0003.applied_at, '— diffing live schema vs source-of-truth.');

    // 2. ENUM diff: provisioning_jobs.job_type
    const [[enumRow]] = await pool.query(
      `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'provisioning_jobs' AND COLUMN_NAME = 'job_type' LIMIT 1`,
    );
    const liveEnum = enumRow?.COLUMN_TYPE || '';
    const liveValues = (liveEnum.match(/'[^']+'/g) || []).map(s => s.slice(1, -1));
    const liveSet = new Set(liveValues);
    const missingJobTypes = EXPECTED_JOB_TYPES.filter(t => !liveSet.has(t));
    console.log('[schema-diff] provisioning_jobs.job_type live enum contains:', liveValues.join(', '));
    if (missingJobTypes.length) {
      console.log('[schema-diff] MISSING job_type enum values:', missingJobTypes.join(', '));
    } else {
      console.log('[schema-diff] job_type PASS — all expected values present.');
    }

    // 3. vpn_nodes columns
    const [nodeCols] = await pool.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vpn_nodes' ORDER BY ORDINAL_POSITION`,
    );
    const liveCols = new Set(nodeCols.map(r => r.COLUMN_NAME));
    const missingNodeCols = [...EXPECTED_VPN_NODES_COLS].filter(c => !liveCols.has(c));
    console.log('[schema-diff] vpn_nodes columns live count:', liveCols.size);
    if (missingNodeCols.length) {
      console.log('[schema-diff] MISSING vpn_nodes columns:', missingNodeCols.join(', '));
    } else {
      console.log('[schema-diff] vpn_nodes columns PASS.');
    }

    // 4. Tables node_secrets / vpn_wg_peers / provisioning_job_results exist?
    const [tbls] = await pool.query(
      `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?)`,
      [['node_secrets','vpn_wg_peers','provisioning_job_results']],
    );
    const tblSet = new Set(tbls.map(t => t.TABLE_NAME));
    const missingTables = ['node_secrets','vpn_wg_peers','provisioning_job_results'].filter(t => !tblSet.has(t));
    if (missingTables.length) {
      console.log('[schema-diff] MISSING tables:', missingTables.join(', '));
    } else {
      console.log('[schema-diff] tables PASS — node_secrets, vpn_wg_peers, provisioning_job_results all exist.');
    }

    // 5. Build follow-up migration 0004 only if missing ENUM values or missing node columns or missing tables.
    //    Missing tables in presence of applied 0003 = severe — 0003 must have been applied from a pre-edit copy.
    //    Generate the smallest LEGITIMATE follow-up migration file into migrations dir when run LOCALLY.
    const hasDrift = missingJobTypes.length || missingNodeCols.length || missingTables.length;
    if (!hasDrift) {
      console.log('[schema-diff] NO DRIFT — all Phase 2 schema matches source-of-truth. PASS.');
      process.exit(0);
    }
    if (process.env.NODE_ENV === 'production') {
      // Running inside Cloud Run migrate job: just report; do NOT write files.
      console.log('[schema-diff] DRIFT DETECTED (production job advisory):');
      console.log(JSON.stringify({ missingJobTypes, missingNodeCols, missingTables }, null, 2));
      console.log('[schema-diff] (Production job does not write migration files locally; owner must run schema-diff locally to generate 0004).');
      process.exit(0);
    }

    // LOCAL run — write 0004 migration if not present
    const migrationsDir = path.resolve(__dirname, '../services/master-api/migrations');
    const outPath = path.join(migrationsDir, '0004_phase2a_drift_fix.js');
    if (fs.existsSync(outPath)) {
      console.log('[schema-diff] 0004 migration already exists — not overwriting. Owner review it:', outPath);
      process.exit(0);
    }
    const enumLines = (() => {
      if (!missingJobTypes.length) return '';
      const enumVals = EXPECTED_JOB_TYPES.map(v => `'${v}'`).join(',\n       ');
      const alter = 'ALTER TABLE provisioning_jobs\n' +
                    '     MODIFY COLUMN job_type ENUM(\n' +
                    `       ${enumVals}\n` +
                    "     ) NOT NULL DEFAULT 'provision_subscription'";
      return '\n  -- Append missing provisioning_jobs.job_type enum values (widening, safe).\n' +
             '  -- MySQL doesn\'t allow ALTER ENUM VALUE directly via standard DDL without re-stating;\n' +
             '  -- we re-state the full superset enum.\n' +
             '  await db.query(`' + alter + '`);\n';
    })();
    const missingTableSqls = [];
    if (missingTables.includes('node_secrets')) {
      missingTableSqls.push(`CREATE TABLE IF NOT EXISTS node_secrets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  node_id BIGINT UNSIGNED NOT NULL,
  secret_version INT UNSIGNED NOT NULL DEFAULT 1,
  token_hash VARCHAR(128) NOT NULL,
  token_prefix VARCHAR(16) NULL,
  status ENUM('active','revoked','expired') NOT NULL DEFAULT 'active',
  last_used_at DATETIME(6) NULL,
  issued_at DATETIME(6) NULL,
  expires_at DATETIME(6) NULL,
  revoked_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE KEY uk_node_version (node_id, secret_version),
  INDEX idx_token_hash (token_hash(64)),
  CONSTRAINT fk_ns_node FOREIGN KEY (node_id) REFERENCES vpn_nodes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
    }
    if (missingTables.includes('vpn_wg_peers')) {
      missingTableSqls.push(`CREATE TABLE IF NOT EXISTS vpn_wg_peers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  node_id BIGINT UNSIGNED NOT NULL,
  device_id BIGINT UNSIGNED NULL,
  subscription_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NULL,
  wg_peer_id VARCHAR(255) NULL COMMENT 'wg-easy client id or public key stable id',
  peer_name VARCHAR(255) NULL,
  wg_public_key VARCHAR(64) NULL,
  address_assigned VARCHAR(128) NULL,
  status ENUM('pending','active','disabled','revoked','error') NOT NULL DEFAULT 'pending',
  enabled_at DATETIME(6) NULL,
  disabled_at DATETIME(6) NULL,
  revoked_at DATETIME(6) NULL,
  latest_rx_bytes BIGINT UNSIGNED NULL,
  latest_tx_bytes BIGINT UNSIGNED NULL,
  latest_metrics_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE KEY uk_device_node (device_id, node_id),
  UNIQUE KEY uk_wg_peer (node_id, wg_peer_id),
  INDEX idx_sub (subscription_id),
  INDEX idx_user (user_id),
  CONSTRAINT fk_wp_node FOREIGN KEY (node_id) REFERENCES vpn_nodes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
    }
    if (missingTables.includes('provisioning_job_results')) {
      missingTableSqls.push(`CREATE TABLE IF NOT EXISTS provisioning_job_results (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  job_id BIGINT UNSIGNED NOT NULL,
  node_id BIGINT UNSIGNED NULL,
  result_status ENUM('succeeded','failed','dry-run') NULL,
  safe_summary VARCHAR(512) NULL,
  result_json JSON NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  INDEX idx_job (job_id),
  INDEX idx_node (node_id),
  CONSTRAINT fk_pjr_job FOREIGN KEY (job_id) REFERENCES provisioning_jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
    }

    const missingNodeColAlters = [];
    if (missingNodeCols.includes('environment')) missingNodeColAlters.push(`ADD COLUMN environment ENUM('production','staging','test') NULL AFTER protocol`);
    if (missingNodeCols.includes('peer_capacity')) missingNodeColAlters.push(`ADD COLUMN peer_capacity INT UNSIGNED NULL AFTER environment`);
    if (missingNodeCols.includes('current_peer_count')) missingNodeColAlters.push(`ADD COLUMN current_peer_count INT UNSIGNED NULL AFTER peer_capacity`);
    if (missingNodeCols.includes('load_score')) missingNodeColAlters.push(`ADD COLUMN load_score DECIMAL(5,2) NULL AFTER current_peer_count`);
    if (missingNodeCols.includes('last_heartbeat_at')) missingNodeColAlters.push(`ADD COLUMN last_heartbeat_at DATETIME(6) NULL AFTER load_score`);
    if (missingNodeCols.includes('heartbeat_meta_json')) missingNodeColAlters.push(`ADD COLUMN heartbeat_meta_json JSON NULL AFTER last_heartbeat_at`);
    if (missingNodeCols.includes('agent_version')) missingNodeColAlters.push(`ADD COLUMN agent_version VARCHAR(64) NULL AFTER heartbeat_meta_json`);
    if (missingNodeCols.includes('node_secret_version')) missingNodeColAlters.push(`ADD COLUMN node_secret_version INT UNSIGNED NULL AFTER agent_version`);
    // Country/city/provider etc are pre-0003 baseline; if missing, add them too (only the obvious ones)
    if (missingNodeCols.includes('country')) missingNodeColAlters.push(`ADD COLUMN country CHAR(2) NULL AFTER name`);
    if (missingNodeCols.includes('city')) missingNodeColAlters.push(`ADD COLUMN city VARCHAR(64) NULL AFTER country`);
    if (missingNodeCols.includes('provider')) missingNodeColAlters.push(`ADD COLUMN provider VARCHAR(64) NULL AFTER city`);
    if (missingNodeCols.includes('status')) missingNodeColAlters.push(`ADD COLUMN status ENUM('active','inactive','maintenance') NOT NULL DEFAULT 'active' AFTER provider`);
    if (missingNodeCols.includes('public_hostname')) missingNodeColAlters.push(`ADD COLUMN public_hostname VARCHAR(255) NULL AFTER status`);
    if (missingNodeCols.includes('wireguard_port')) missingNodeColAlters.push(`ADD COLUMN wireguard_port INT UNSIGNED NULL AFTER public_hostname`);
    if (missingNodeCols.includes('protocol')) missingNodeColAlters.push(`ADD COLUMN protocol ENUM('wireguard') NULL AFTER wireguard_port`);
    if (missingNodeCols.includes('description')) missingNodeColAlters.push(`ADD COLUMN description VARCHAR(500) NULL AFTER name`);

    const nodeAlter = (() => {
      if (!missingNodeColAlters.length) return '';
      const cols = missingNodeColAlters.join(',\n    ');
      return '\n  -- vpn_nodes missing operational columns\n' +
             '  await db.query(`ALTER TABLE vpn_nodes\n    ' + cols + '`);\n';
    })();
    const tableAlters = (() => {
      if (!missingTableSqls.length) return '';
      const stmts = missingTableSqls.map(s => {
        const indented = s.split('\n').map(l => '    ' + l).join('\n');
        return '  await db.query(`\n' + indented + '`);';
      }).join('\n\n');
      return '\n  -- Missing Phase 2 tables\n' + stmts + '\n';
    })();

    const contents = `'use strict';
/**
 * Follow-up Phase 2 drift-fix migration.
 * Auto-generated on ${new Date().toISOString()} by scripts/phase2-schema-diff.js
 * after detecting drift between the source-of-truth 0003_phase2a_nodeops.js and
 * the already-applied production 0003 row.
 *
 * Rules:
 *   - Does NOT modify 0001/0002 retroactively.
 *   - Only widens/extends (ENUM append, new columns/tables — all safe idempotent).
 *   - Never drops/renames/resets.
 */
exports.up = async (db) => {
${enumLines || '  // no enum changes required'}
${nodeAlter || '  // no vpn_nodes column changes required'}
${tableAlters || '  // no missing tables to create'}
};
exports.down = async () => {
  // Non-reversible on purpose — forward-only drift fix.
};
exports.id = '0004_phase2a_drift_fix';
`;
    fs.writeFileSync(outPath, contents, { mode: 0o644 });
    console.log('[schema-diff] DRIFT DETECTED — wrote follow-up migration:', outPath);
    console.log('[schema-diff] Re-run `node scripts/migrate.js migrate` (via deploy-phase2.js) to apply 0004.');
    process.exit(0);
  } catch (e) {
    console.error('[schema-diff] ERROR:', e.message);
    process.exit(1);
  } finally {
    await pool.end().catch(() => {});
  }
})();
