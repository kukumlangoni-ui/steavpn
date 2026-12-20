'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const migration = require('../migrations/0023_single_active_server_enforcement');

test('migration 0023 exports version and name', () => {
  assert.equal(migration.version, '0023');
  assert.equal(migration.name, 'single_active_server_enforcement');
});

test('migration 0023 up adds active_node_id and ix_wg_peer_device_status idempotently', async () => {
  const executed = [];
  const mockConn = {
    async execute(sql, params) {
      executed.push({ sql: sql.trim(), params });
      if (sql.includes('COLUMNS')) {
        return [[{ n: 0 }]];
      }
      if (sql.includes('STATISTICS')) {
        return [[{ n: 0 }]];
      }
      return [[]];
    },
  };

  await migration.up(mockConn);

  const hasCol = executed.some((e) => e.sql.includes('active_node_id'));
  const hasIdx = executed.some((e) => e.sql.includes('ix_wg_peer_device_status'));

  assert.ok(hasCol, 'migration 0023 must add active_node_id to vpn_devices');
  assert.ok(hasIdx, 'migration 0023 must add ix_wg_peer_device_status to vpn_wg_peers');
});
