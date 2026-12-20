'use strict';

exports.version = '0023';
exports.name = 'single_active_server_enforcement';

exports.up = async function up(context) {
  const conn = context && context.conn ? context.conn : context;
  if (!conn || typeof conn.execute !== 'function') {
    throw new Error('migration 0023 requires a database connection');
  }
  // 1. Add active_node_id to vpn_devices if missing
  const [devCols] = await conn.execute(`
    SELECT COUNT(*) AS n
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'vpn_devices'
       AND COLUMN_NAME = 'active_node_id'
  `);

  if (!Number(devCols?.[0]?.n || 0)) {
    await conn.execute(`
      ALTER TABLE vpn_devices
      ADD COLUMN active_node_id BIGINT UNSIGNED NULL AFTER node_id
    `);
  }

  // 2. Index on vpn_wg_peers (device_id, status) for fast active-peer checks
  const [peerIdx] = await conn.execute(`
    SELECT COUNT(*) AS n
      FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'vpn_wg_peers'
       AND INDEX_NAME = 'ix_wg_peer_device_status'
  `);

  if (!Number(peerIdx?.[0]?.n || 0)) {
    await conn.execute(`
      ALTER TABLE vpn_wg_peers
      ADD INDEX ix_wg_peer_device_status (device_id, status)
    `);
  }
};
