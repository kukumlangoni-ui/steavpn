'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  parseWireGuardConfig,
  buildSingBoxSubscription,
} = require('../src/wireguardProfile');

function config({
  privateKey,
  publicKey,
  address,
  endpoint,
}) {
  return `
[Interface]
PrivateKey = ${privateKey}
Address = ${address}
DNS = 1.1.1.1
MTU = 1280

[Peer]
PublicKey = ${publicKey}
AllowedIPs = 0.0.0.0/0, ::/0
Endpoint = ${endpoint}
PersistentKeepalive = 25
`.trim();
}

function fourEntries(prefix) {
  return [
    ['🇺🇸 STEA USA', 'usa.example.test:51820'],
    ['🇸🇬 STEA Singapore', 'sg.example.test:51820'],
    ['🇯🇵 STEA Tokyo', 'jp.example.test:51820'],
    ['🇰🇷 STEA Korea', 'kr.example.test:51820'],
  ].map(([name, endpoint], index) => ({
    name,
    parsed: parseWireGuardConfig(config({
      privateKey: `${prefix}_PRIVATE_${index}`,
      publicKey: `${prefix}_PUBLIC_${index}`,
      address: `10.${prefix === 'A' ? 8 : 9}.0.${index + 2}/32`,
      endpoint,
    })),
  }));
}

test('buildSingBoxSubscription emits valid single USA WireGuard diagnostic shape', () => {
  const profile = buildSingBoxSubscription(fourEntries('A'));
  const json = JSON.parse(JSON.stringify(profile));

  assert.equal(Array.isArray(json.outbounds), true);
  assert.equal(json.outbounds.length, 1);
  assert.equal(json.endpoints, undefined);

  const outbound = json.outbounds[0];
  assert.equal(outbound.type, 'wireguard');
  assert.equal(outbound.tag, 'STEA USA');
  assert.equal(typeof outbound.server, 'string');
  assert.equal(typeof outbound.server_port, 'number');
  assert.equal(Array.isArray(outbound.local_address), true);
  assert.equal(typeof outbound.private_key, 'string');
  assert.equal(typeof outbound.peer_public_key, 'string');
  assert.equal(outbound.peers, undefined);
  assert.equal(outbound.allowed_ips, undefined);
  assert.equal(outbound.pre_shared_key, undefined);
  assert.equal(outbound.persistent_keepalive_interval, undefined);
  assert.equal(outbound.reserved, undefined);

  assert.equal(json.route.final, 'STEA USA');
  assert.equal(json.log.disabled, true);
});

test('independent installations produce independent WireGuard credentials', () => {
  const installA = buildSingBoxSubscription(fourEntries('A'));
  const installB = buildSingBoxSubscription(fourEntries('B'));

  const keyA = installA.outbounds[0].private_key;
  const keyB = installB.outbounds[0].private_key;

  assert.notEqual(keyA, keyB);
});

test('Sing-box subscription builder does not log private credentials', () => {
  const originalLog = console.log;
  const originalError = console.error;
  const calls = [];
  console.log = (...args) => calls.push(args.join(' '));
  console.error = (...args) => calls.push(args.join(' '));
  try {
    buildSingBoxSubscription(fourEntries('A'));
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }

  assert.equal(calls.length, 0);
});

test('GET subscription routes reuse existing installation and force live config fetches', () => {
  const appSource = fs.readFileSync(
    path.join(__dirname, '..', 'app.js'),
    'utf8',
  );
  const singboxRouteStart = appSource.indexOf("app.get('/api/subscription/:token/singbox'");
  const mihomoRouteStart = appSource.indexOf("app.get('/api/subscription/:token/mihomo'");
  assert.ok(singboxRouteStart > 0, 'sing-box subscription route must exist');
  assert.ok(mihomoRouteStart > singboxRouteStart, 'mihomo route must still exist after sing-box route');

  const singboxRoute = appSource.slice(singboxRouteStart, mihomoRouteStart);
  assert.match(singboxRoute, /collectInstallationSubscriptionEntries/);
  assert.doesNotMatch(singboxRoute, /repos\.devices\.create/);
  assert.doesNotMatch(singboxRoute, /setStatus\(.*'disabled'/);
  assert.doesNotMatch(singboxRoute, /revokeAllForSubscription/);

  const collectorStart = appSource.indexOf('async function collectInstallationSubscriptionEntries');
  const collectorEnd = appSource.indexOf("app.get('/api/subscription/:token/singbox'");
  const collector = appSource.slice(collectorStart, collectorEnd);
  assert.match(collector, /ensureInstallationServerProfiles/);
  assert.match(collector, /fetchSubscriptionWireGuardConfig/);
  assert.doesNotMatch(collector, /repos\.devices\.create/);

  const fetcherStart = appSource.indexOf('async function fetchSubscriptionWireGuardConfig');
  const fetcherEnd = appSource.indexOf('async function waitForInstallationActivePeers');
  const fetcher = appSource.slice(fetcherStart, fetcherEnd);
  assert.match(fetcher, /forceLive:\s*true/);
});
