'use strict';

exports.version = '0025';
exports.name = 'node_runtime_health';

exports.up = async function up(context) {
  const conn = context && context.conn ? context.conn : context;

  if (!conn || typeof conn.execute !== 'function') {
    throw new Error('migration 0025 requires a database connection');
  }

  const [wgCols] = await conn.execute(`
    SELECT COUNT(*) AS n
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'vpn_nodes'
       AND COLUMN_NAME = 'wireguard_healthy'
  `);

  if (!Number(wgCols?.[0]?.n || 0)) {
    await conn.execute(`
      ALTER TABLE vpn_nodes
      ADD COLUMN wireguard_healthy TINYINT(1) NULL
        AFTER provisioning_enabled
    `);
  }

  const [modeCols] = await conn.execute(`
    SELECT COUNT(*) AS n
      FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'vpn_nodes'
       AND COLUMN_NAME = 'execution_mode'
  `);

  if (!Number(modeCols?.[0]?.n || 0)) {
    await conn.execute(`
      ALTER TABLE vpn_nodes
      ADD COLUMN execution_mode ENUM('safe','live') NULL
        AFTER wireguard_healthy
    `);
  }
};
