'use strict';

exports.version = '0013';
exports.name = 'profile_material_encryption';

/**
 * Phase 6 — Encrypted-at-rest WireGuard profile cache for vpn_wg_peers.
 *
 * Columns:
 *   encrypted_profile_material   BLOB         — AES-256-GCM envelope. Never plaintext.
 *                                                Nonce(12) || ciphertext || auth_tag(16).
 *   profile_material_version     INT UNSIGNED — 0 = absent, 1 = aes-256-gcm v1.
 *   profile_material_generated_at DATETIME(6) — timestamp of material generation.
 *
 * Plaintext envelope contents (inside the encrypted blob only):
 *   { wireguardConfig, profileGeneratedAt, configSha256 }
 *
 * The AAD binds the blob to the exact peer ownership tuple so a stolen
 * ciphertext cannot be re-associated to a different peer.
 *
 * WireGuard private keys, full configs, and QR SVGs are NEVER stored in
 * plaintext columns anywhere in MySQL.
 */
exports.up = async ({ conn, log }) => {
  const [[cols]] = await conn.execute(`
    SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vpn_wg_peers'
       AND COLUMN_NAME = 'encrypted_profile_material'
  `);
  if (!cols.c) {
    log('adding encrypted_profile_material column to vpn_wg_peers');
    await conn.execute(`
      ALTER TABLE vpn_wg_peers
        ADD COLUMN encrypted_profile_material BLOB NULL
          COMMENT 'AES-256-GCM encrypted profile envelope. Never plaintext.'
    `);
  } else {
    log('encrypted_profile_material column already exists — skipping');
  }

  const [[cols2]] = await conn.execute(`
    SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vpn_wg_peers'
       AND COLUMN_NAME = 'profile_material_version'
  `);
  if (!cols2.c) {
    log('adding profile_material_version column to vpn_wg_peers');
    await conn.execute(`
      ALTER TABLE vpn_wg_peers
        ADD COLUMN profile_material_version INT UNSIGNED NOT NULL DEFAULT 0
          COMMENT '0 = absent, 1 = aes-256-gcm v1'
    `);
  } else {
    log('profile_material_version column already exists — skipping');
  }

  const [[cols3]] = await conn.execute(`
    SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vpn_wg_peers'
       AND COLUMN_NAME = 'profile_material_generated_at'
  `);
  if (!cols3.c) {
    log('adding profile_material_generated_at column to vpn_wg_peers');
    await conn.execute(`
      ALTER TABLE vpn_wg_peers
        ADD COLUMN profile_material_generated_at DATETIME(6) NULL
    `);
  } else {
    log('profile_material_generated_at column already exists — skipping');
  }
};
