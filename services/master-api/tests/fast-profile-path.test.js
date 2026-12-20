'use strict';

/**
 * Tests the fast-path decision logic for encrypted profile material delivery
 * without hitting MySQL or Cloud Run. We test a pure "fast-path-or-slow-path"
 * decision function that mirrors what deliverSubscriptionProfile and
 * deliverTransientPayload actually do.
 *
 * - Cached config fast path: when valid encrypted material exists → extractor called directly with synthetic { config } payload, slow not enqueued
 * - Missing cache → slow enqueued
 * - Revoked peer → 410 denied even if cache exists
 * - sing-box generation from decrypted WireGuard config
 * - Mihomo generation from decrypted WireGuard config
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

// Re-use wireguardProfile for format generators
const { parseWireGuardConfig, buildSingBoxConfig, buildMihomoConfig } = require('../src/wireguardProfile.js');

const VALID_WG_CONFIG = `[Interface]
PrivateKey = sDt0Xt88Xb1Ql32XyJ5qW8pX1e3jQcR7n3kX9mT5j0s=
Address = 10.11.12.13/32
DNS = 1.1.1.1, 8.8.8.8
MTU = 1280

[Peer]
PublicKey = 9KjK3xX1t2oI8k3lY9z5cN8yM3g0T1rS6kB5dL7p23s=
Endpoint = vpn-ca-01.stea.africa:51820
AllowedIPs = 0.0.0.0/0, ::/0
PersistentKeepalive = 25
`;

const TUPLE = { peer_id: 10, device_id: 20, user_id: 30, subscription_id: 40, node_id: 50 };

// Build encrypted blob for 32-byte base64 key
function buildEncrypted(keyB64, tuple, plainObj) {
  delete require.cache[require.resolve('../src/profileCrypto.js')];
  const prev = process.env.CONFIG_ENCRYPTION_KEY;
  process.env.CONFIG_ENCRYPTION_KEY = keyB64;
  const mod = require('../src/profileCrypto.js');
  const enc = mod.encryptProfileMaterial({ plaintextObj: plainObj, ownershipTuple: tuple });
  if (prev === undefined) delete process.env.CONFIG_ENCRYPTION_KEY; else process.env.CONFIG_ENCRYPTION_KEY = prev;
  delete require.cache[require.resolve('../src/profileCrypto.js')];
  return enc;
}

function readCacheOnly(keyB64, peerRow, userId, jobType) {
  delete require.cache[require.resolve('../src/profileCrypto.js')];
  const prev = process.env.CONFIG_ENCRYPTION_KEY;
  process.env.CONFIG_ENCRYPTION_KEY = keyB64;
  const mod = require('../src/profileCrypto.js');
  const d = mod.readCachedWireGuardConfig({ peerRow, userId, jobType });
  if (prev === undefined) delete process.env.CONFIG_ENCRYPTION_KEY; else process.env.CONFIG_ENCRYPTION_KEY = prev;
  delete require.cache[require.resolve('../src/profileCrypto.js')];
  return d;
}

// Pure fast-path decision logic (mirrors tryFastPathDelivery in app.js).
// Accepts same inputs the app would have after DB read. Returns:
//   { outcome: 'fast', payload: ... }       → extractor called with synthetic { config }
//   { outcome: 'denied', status: 410 }      → peer revoked
//   { outcome: 'slow' }                     → must fall back to transient fetch_config
function tryFastPathDecision({ peerRow, jobType, keyB64 }) {
  if (jobType !== 'fetch_config') return { outcome: 'slow' };
  if (!peerRow) return { outcome: 'slow' };
  const ownerId = peerRow.device_user_id ?? peerRow.user_id;
  if (String(ownerId) !== String(TUPLE.user_id)) return { outcome: 'slow' };
  if (String(peerRow.status) === 'revoked') return { outcome: 'denied', status: 410 };
  if (!peerRow.wg_peer_id || !peerRow.node_id) return { outcome: 'slow' };
  const cfg = readCacheOnly(keyB64, peerRow, TUPLE.user_id, jobType);
  if (!cfg) return { outcome: 'slow' };
  return { outcome: 'fast', payload: { config: cfg, __profileFastPath: true } };
}

const K = crypto.randomBytes(32).toString('base64');
const ENCRYPTED = buildEncrypted(K, TUPLE, {
  wireguardConfig: VALID_WG_CONFIG,
  profileGeneratedAt: new Date().toISOString(),
  configSha256: crypto.createHash('sha256').update(VALID_WG_CONFIG).digest('hex'),
});

describe('Fast-path decision (pure logic, no DB)', () => {
  test('cached config fast path success → extractor receives synthetic { config }', () => {
    const peer = {
      id: 10, device_id: 20, user_id: 30, subscription_id: 40, node_id: 50,
      device_user_id: 30, status: 'active', wg_peer_id: 'peer-abc', wg_public_key: 'abc',
      profile_material_version: 1, encrypted_profile_material: ENCRYPTED.blob,
    };
    const r = tryFastPathDecision({ peerRow: peer, jobType: 'fetch_config', keyB64: K });
    assert.equal(r.outcome, 'fast');
    assert.ok(r.payload.__profileFastPath);
    assert.ok(r.payload.config.includes('[Interface]'));
    assert.ok(r.payload.config.includes('[Peer]'));
    assert.ok(r.payload.config.includes('PrivateKey'));
  });

  test('missing cache blob → slow path', () => {
    const peer = {
      id: 10, device_id: 20, user_id: 30, subscription_id: 40, node_id: 50,
      device_user_id: 30, status: 'active', wg_peer_id: 'peer-abc',
      profile_material_version: 0, encrypted_profile_material: null,
    };
    const r = tryFastPathDecision({ peerRow: peer, jobType: 'fetch_config', keyB64: K });
    assert.equal(r.outcome, 'slow');
  });

  test('profile_material_version 0 (absent sentinel) → slow', () => {
    const peer = {
      id: 10, device_id: 20, user_id: 30, subscription_id: 40, node_id: 50,
      device_user_id: 30, status: 'active', wg_peer_id: 'peer-abc',
      profile_material_version: 0, encrypted_profile_material: ENCRYPTED.blob,
    };
    const r = tryFastPathDecision({ peerRow: peer, jobType: 'fetch_config', keyB64: K });
    assert.equal(r.outcome, 'slow');
  });

  test('revoked peer → 410 denied even with valid blob', () => {
    const peer = {
      id: 10, device_id: 20, user_id: 30, subscription_id: 40, node_id: 50,
      device_user_id: 30, status: 'revoked', wg_peer_id: 'peer-abc',
      profile_material_version: 1, encrypted_profile_material: ENCRYPTED.blob,
    };
    const r = tryFastPathDecision({ peerRow: peer, jobType: 'fetch_config', keyB64: K });
    assert.equal(r.outcome, 'denied');
    assert.equal(r.status, 410);
  });

  test('ownership mismatch → slow path (falls through to transient where it blocks with 404)', () => {
    const peer = {
      id: 10, device_id: 20, user_id: 9999, subscription_id: 40, node_id: 50,
      device_user_id: 9999, status: 'active', wg_peer_id: 'peer-abc',
      profile_material_version: 1, encrypted_profile_material: ENCRYPTED.blob,
    };
    const r = tryFastPathDecision({ peerRow: peer, jobType: 'fetch_config', keyB64: K });
    assert.equal(r.outcome, 'slow');
  });

  test('non fetch_config job → never takes fast path (QR stays transient)', () => {
    const peer = {
      id: 10, device_id: 20, user_id: 30, subscription_id: 40, node_id: 50,
      device_user_id: 30, status: 'active', wg_peer_id: 'peer-abc',
      profile_material_version: 1, encrypted_profile_material: ENCRYPTED.blob,
    };
    const r = tryFastPathDecision({ peerRow: peer, jobType: 'fetch_qrcode', keyB64: K });
    assert.equal(r.outcome, 'slow');
  });

  test('tampered blob → slow fallback (silent decrypt failure, not crash)', () => {
    const tampered = Buffer.from(ENCRYPTED.blob);
    tampered[25] ^= 1;
    const peer = {
      id: 10, device_id: 20, user_id: 30, subscription_id: 40, node_id: 50,
      device_user_id: 30, status: 'active', wg_peer_id: 'peer-abc',
      profile_material_version: 1, encrypted_profile_material: tampered,
    };
    const r = tryFastPathDecision({ peerRow: peer, jobType: 'fetch_config', keyB64: K });
    assert.equal(r.outcome, 'slow');
  });
});

describe('sing-box generation from decrypted WireGuard config', () => {
  test('parseWireGuardConfig succeeds + buildSingBoxConfig yields valid wireguard outbound', () => {
    const parsed = parseWireGuardConfig(VALID_WG_CONFIG);
    assert.ok(parsed, 'parseWireGuardConfig failed');
    const sb = buildSingBoxConfig(parsed);
    assert.ok(sb, 'buildSingBoxConfig returned null');
    const outb = sb.outbounds[0];
    assert.equal(outb.type, 'wireguard');
    assert.equal(outb.server, 'vpn-ca-01.stea.africa');
    assert.equal(outb.server_port, 51820);
    assert.equal(outb.private_key, 'sDt0Xt88Xb1Ql32XyJ5qW8pX1e3jQcR7n3kX9mT5j0s=');
    assert.equal(outb.peer_public_key, '9KjK3xX1t2oI8k3lY9z5cN8yM3g0T1rS6kB5dL7p23s=');
    assert.ok(Array.isArray(outb.local_address));
    assert.ok(outb.local_address.includes('10.11.12.13/32'));
    // JSON serialization roundtrip
    const s = JSON.stringify(sb);
    const back = JSON.parse(s);
    assert.equal(back.outbounds[0].type, 'wireguard');
  });
});

describe('Mihomo generation from decrypted WireGuard config', () => {
  test('parseWireGuardConfig succeeds + buildMihomoConfig yields valid wireguard proxy with proxies[]', () => {
    const parsed = parseWireGuardConfig(VALID_WG_CONFIG);
    assert.ok(parsed);
    const yaml = buildMihomoConfig(parsed);
    assert.ok(yaml, 'buildMihomoConfig returned null');
    // Regex parse the YAML for Mihomo structure assertions
    assert.ok(/type:\s*wireguard\b/.test(yaml), 'must have type: wireguard');
    assert.ok(/proxies:/.test(yaml), 'must have proxies: list (mihomo/Clash.Meta format)');
    assert.ok(/name:\s*\"?STEA-VPN\"?/.test(yaml), 'proxy name should be STEA-VPN (quoted or unquoted)');
    assert.ok(/server:\s*\"?vpn-ca-01\.stea\.africa\"?/.test(yaml), 'server field (quoted or unquoted)');
    assert.ok(/port:\s*51820/.test(yaml), 'port field');
    assert.ok(/private-key:\s*\"?sDt0Xt88/.test(yaml), 'private-key field (quoted or unquoted)');
    assert.ok(/public-key:\s*\"?9KjK3xX1/.test(yaml), 'peer public-key field (quoted or unquoted)');
    assert.ok(/udp:\s*true/.test(yaml), 'udp: true for WireGuard UDP');
  });
});
