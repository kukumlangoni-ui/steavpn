'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const yaml = require('js-yaml');

const {
  parseWireGuardConfig,
  buildMihomoSubscription,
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
MTU = 1380

[Peer]
PublicKey = ${publicKey}
AllowedIPs = 0.0.0.0/0
Endpoint = ${endpoint}
PersistentKeepalive = 25
`.trim();
}

test('buildMihomoSubscription emits several real WireGuard servers', () => {
  const usa = parseWireGuardConfig(config({
    privateKey: 'USA_PRIVATE_KEY',
    publicKey: 'USA_PUBLIC_KEY',
    address: '10.8.0.2/32',
    endpoint: 'usa.example.test:51820',
  }));

  const singapore = parseWireGuardConfig(config({
    privateKey: 'SG_PRIVATE_KEY',
    publicKey: 'SG_PUBLIC_KEY',
    address: '10.8.0.3/32',
    endpoint: 'sg.example.test:51820',
  }));

  const korea = parseWireGuardConfig(config({
    privateKey: 'KR_PRIVATE_KEY',
    publicKey: 'KR_PUBLIC_KEY',
    address: '10.8.0.4/32',
    endpoint: 'kr.example.test:51820',
  }));

  const tokyo = parseWireGuardConfig(config({
    privateKey: 'JP_PRIVATE_KEY',
    publicKey: 'JP_PUBLIC_KEY',
    address: '10.8.0.5/32',
    endpoint: 'jp.example.test:51820',
  }));

  const output = buildMihomoSubscription([
    { name: '🇺🇸 STEA USA', parsed: usa },
    { name: '🇸🇬 STEA Singapore', parsed: singapore },
    { name: '🇰🇷 STEA Korea', parsed: korea },
    { name: '🇯🇵 STEA Tokyo', parsed: tokyo },
  ]);

  assert.ok(output);

  const parsed = yaml.load(output);

  assert.equal(parsed.proxies.length, 4);

  assert.deepEqual(
    parsed.proxies.map((p) => p.name),
    [
      '🇺🇸 STEA USA',
      '🇸🇬 STEA Singapore',
      '🇰🇷 STEA Korea',
      '🇯🇵 STEA Tokyo',
    ]
  );

  for (const proxy of parsed.proxies) {
    assert.equal(proxy.type, 'wireguard');
    assert.equal(proxy.udp, true);
    assert.equal(proxy.server, undefined);
    assert.equal(proxy.port, undefined);
    assert.equal(proxy['public-key'], undefined);
    assert.equal(proxy['allowed-ips'], undefined);
    assert.equal(proxy.reserved, undefined);
    assert.equal(Array.isArray(proxy.peers), true);
    assert.equal(proxy.peers.length, 1);
    assert.equal(typeof proxy.peers[0].server, 'string');
    assert.equal(typeof proxy.peers[0].port, 'number');
    assert.equal(typeof proxy.peers[0]['public-key'], 'string');
    assert.equal(Array.isArray(proxy.peers[0]['allowed-ips']), true);
    assert.equal(proxy['persistent-keepalive'], 25);
    assert.deepEqual(proxy.dns, ['1.1.1.1']);
  }

  const manual = parsed['proxy-groups'].find(
    (g) => g.name === '🌍 STEA Servers'
  );

  const automatic = parsed['proxy-groups'].find(
    (g) => g.name === '⚡ STEA Auto'
  );

  const root = parsed['proxy-groups'].find(
    (g) => g.name === 'STEA VPN'
  );

  assert.ok(root);
  assert.ok(manual);
  assert.ok(automatic);

  assert.equal(manual.proxies.length, 4);
  assert.equal(automatic.proxies.length, 4);
  assert.equal(automatic.type, 'url-test');

  assert.ok(
    parsed.rules.includes('MATCH,STEA VPN')
  );
});
