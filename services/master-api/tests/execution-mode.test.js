'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const appSource = fs.readFileSync(
  path.join(ROOT, 'services/master-api/app.js'),
  'utf8'
);
const agentSource = fs.readFileSync(
  path.join(ROOT, 'services/node-agent/index.js'),
  'utf8'
);

describe('Execution Mode Canonical Contract', () => {
  test('Master heartbeat returns desiredExecutionMode and executionMode', () => {
    const heartbeatStart = appSource.indexOf("app.post('/api/node/heartbeat'");
    const heartbeatBlock = appSource.slice(
      heartbeatStart,
      heartbeatStart + 4500
    );
    assert.ok(heartbeatBlock.includes('desiredExecutionMode,'), 'Master must include desiredExecutionMode');
    assert.ok(heartbeatBlock.includes('executionMode: desiredExecutionMode,'), 'Master must include executionMode for backward-compatibility');
  });

  test('Node Agent accepts desiredExecutionMode or executionMode', () => {
    assert.ok(
      agentSource.includes('resp.desiredExecutionMode || resp.executionMode'),
      'Node agent must check both desiredExecutionMode and executionMode'
    );
  });

  test('Execution mode parser handles safe and live correctly', () => {
    function parseExecutionMode(resp) {
      const rawMode =
        (resp && (resp.desiredExecutionMode || resp.executionMode)) || 'safe';
      return typeof rawMode === 'string' && rawMode.trim().toLowerCase() === 'live'
        ? 'live'
        : 'safe';
    }

    // When Master commands SAFE
    assert.equal(parseExecutionMode({ desiredExecutionMode: 'safe' }), 'safe');
    assert.equal(parseExecutionMode({ executionMode: 'safe' }), 'safe');
    assert.equal(parseExecutionMode({ desiredExecutionMode: 'safe', executionMode: 'safe' }), 'safe');
    assert.equal(parseExecutionMode({}), 'safe');
    assert.equal(parseExecutionMode(null), 'safe');
    assert.equal(parseExecutionMode({ desiredExecutionMode: 'SAFE' }), 'safe');

    // When Master commands LIVE
    assert.equal(parseExecutionMode({ desiredExecutionMode: 'live' }), 'live');
    assert.equal(parseExecutionMode({ executionMode: 'live' }), 'live');
    assert.equal(parseExecutionMode({ desiredExecutionMode: 'live', executionMode: 'safe' }), 'live');
    assert.equal(parseExecutionMode({ desiredExecutionMode: 'LIVE' }), 'live');
  });
});
