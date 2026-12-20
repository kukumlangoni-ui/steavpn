'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const yaml = require('js-yaml');
const {
  parseWireGuardConfig,
  buildSingBoxConfig,
  buildSingBoxSubscription,
  buildMihomoConfig,
} = require('../src/wireguardProfile');

const SAMPLE_CONF = [
  '[Interface]',
  'PrivateKey = YHW2k7v1ExampleClientPrivateKeyABC123defGHI=',
  'Address = 10.7.0.2/32, fd:7:1::2/128',
  'DNS = 1.1.1.1, 8.8.8.8',
  'MTU = 1280',
  '',
  '[Peer]',
  'PublicKey = RServerPublicKeyExampleXYZ789abc=',
  'AllowedIPs = 0.0.0.0/0, ::/0',
  'Endpoint = vpn.stea.africa:51820',
  'PersistentKeepalive = 25',
].join('\n');

const FORBIDDEN_PROTOCOL_MARKERS = [
  'vless://',
  'vmess://',
  'trojan://',
  'ss://',
  'hysteria2://',
  'tuic://',
];

test('parseWireGuardConfig parses a valid .conf into all fields', () => {
  const p = parseWireGuardConfig(SAMPLE_CONF);
  assert.ok(p);
  assert.equal(p.privateKey, 'YHW2k7v1ExampleClientPrivateKeyABC123defGHI=');
  assert.deepEqual(p.addresses, ['10.7.0.2/32', 'fd:7:1::2/128']);
  assert.deepEqual(p.dns, ['1.1.1.1', '8.8.8.8']);
  assert.equal(p.mtu, 1280);
  assert.equal(p.publicKey, 'RServerPublicKeyExampleXYZ789abc=');
  assert.deepEqual(p.allowedIps, ['0.0.0.0/0', '::/0']);
  assert.equal(p.host, 'vpn.stea.africa');
  assert.equal(p.port, 51820);
  assert.equal(p.persistentKeepalive, 25);
});

test('parseWireGuardConfig returns null without [Interface]', () => {
  assert.equal(parseWireGuardConfig('[Peer]\nPublicKey = x\nEndpoint = h:1\n'), null);
});

test('parseWireGuardConfig returns null without [Peer]', () => {
  assert.equal(parseWireGuardConfig('[Interface]\nPrivateKey = x\nAddress = 10.0.0.2/32\n'), null);
});

test('parseWireGuardConfig returns null for empty / garbage input', () => {
  assert.equal(parseWireGuardConfig(''), null);
  assert.equal(parseWireGuardConfig(null), null);
  assert.equal(parseWireGuardConfig(undefined), null);
  assert.equal(parseWireGuardConfig('not a config at all'), null);
});

test('parseWireGuardConfig ignores comments and blank lines', () => {
  const conf = [
    '# STEA VPN config',
    '[Interface]',
    'PrivateKey = k=',
    '; a comment',
    '[Peer]',
    'PublicKey = p',
    'Endpoint = host.example:51820',
  ].join('\n');
  const p = parseWireGuardConfig(conf);
  assert.ok(p);
  assert.equal(p.privateKey, 'k=');
  assert.equal(p.host, 'host.example');
  assert.equal(p.port, 51820);
});

test('parseWireGuardConfig handles [ipv6] endpoint host', () => {
  const conf = '[Interface]\nPrivateKey = k\nAddress = 10.0.0.2/32\n\n[Peer]\nPublicKey = p\nEndpoint = [2001:db8::1]:51820\n';
  const p = parseWireGuardConfig(conf);
  assert.equal(p.host, '2001:db8::1');
  assert.equal(p.port, 51820);
});

test('buildSingBoxConfig produces valid JSON that round-trips through JSON.parse', () => {
  const p = parseWireGuardConfig(SAMPLE_CONF);
  const sb = buildSingBoxConfig(p);
  assert.ok(sb);
  const str = JSON.stringify(sb);
  const reparsed = JSON.parse(str);
  assert.equal(reparsed.outbounds[0].type, 'wireguard');
  assert.equal(reparsed.outbounds[0].server, 'vpn.stea.africa');
  assert.equal(reparsed.outbounds[0].server_port, 51820);
  assert.deepEqual(reparsed.outbounds[0].local_address, ['10.7.0.2/32', 'fd:7:1::2/128']);
  assert.equal(reparsed.outbounds[0].private_key, p.privateKey);
  assert.equal(reparsed.outbounds[0].peer_public_key, p.publicKey);
  assert.deepEqual(reparsed.outbounds[0].dns, ['1.1.1.1', '8.8.8.8']);
  assert.equal(reparsed.outbounds[0].persistent_keepalive_interval, undefined);
});

  test('buildSingBoxConfig returns null when required fields are missing', () => {
  assert.equal(buildSingBoxConfig(null), null);
  assert.equal(buildSingBoxConfig({}), null);
  assert.equal(buildSingBoxConfig({ privateKey: 'k', publicKey: 'p' }), null);
  assert.equal(buildSingBoxConfig({ privateKey: 'k', publicKey: 'p', host: 'h' }), null);
  assert.equal(buildSingBoxConfig({ privateKey: 'k', host: 'h', port: 51820 }), null);
  });

  test('builders refuse invented addresses, routes, and invalid ports', () => {
    const parsed = parseWireGuardConfig(SAMPLE_CONF);
    assert.equal(buildSingBoxConfig({ ...parsed, addresses: [] }), null);
    assert.equal(buildSingBoxConfig({ ...parsed, allowedIps: [] }), null);
    assert.equal(buildSingBoxConfig({ ...parsed, port: 70000 }), null);
    assert.equal(buildMihomoConfig({ ...parsed, addresses: ['fd00::2/128'] }), null);
  });

test('buildSingBoxConfig never emits fake protocol markers', () => {
  const p = parseWireGuardConfig(SAMPLE_CONF);
  const str = JSON.stringify(buildSingBoxConfig(p));
  for (const marker of FORBIDDEN_PROTOCOL_MARKERS) {
    assert.ok(!str.includes(marker), 'sing-box output contained ' + marker);
  }
  assert.equal(JSON.parse(str).outbounds[0].type, 'wireguard');
});

test('buildSingBoxSubscription returns null when no complete entries exist', () => {
  assert.equal(buildSingBoxSubscription(null), null);
  assert.equal(buildSingBoxSubscription([]), null);
  assert.equal(buildSingBoxSubscription([{ name: 'bad', parsed: { privateKey: 'k' } }]), null);
});

test('buildMihomoConfig produces YAML that parses with js-yaml', () => {
  const p = parseWireGuardConfig(SAMPLE_CONF);
  const yml = buildMihomoConfig(p);
  assert.ok(yml);
  const parsed = yaml.load(yml);
  assert.ok(parsed.proxies);
  assert.equal(parsed.proxies.length, 1);
  const proxy = parsed.proxies[0];
  assert.equal(proxy.name, 'STEA-VPN');
  assert.equal(proxy.type, 'wireguard');
  assert.equal(proxy.ip, '10.7.0.2');
  assert.equal(proxy['private-key'], p.privateKey);
  assert.equal(proxy.mtu, 1280);
  assert.equal(proxy.udp, true);
  assert.equal(proxy['persistent-keepalive'], 25);
  assert.equal(proxy['remote-dns-resolve'], true);
  assert.deepEqual(proxy.dns, ['1.1.1.1', '8.8.8.8']);
  assert.equal(proxy.server, undefined);
  assert.equal(proxy.port, undefined);
  assert.equal(proxy['public-key'], undefined);
  assert.equal(proxy['allowed-ips'], undefined);
  assert.equal(proxy.reserved, undefined);
  assert.equal(Array.isArray(proxy.peers), true);
  assert.equal(proxy.peers.length, 1);
  assert.equal(proxy.peers[0].server, 'vpn.stea.africa');
  assert.equal(proxy.peers[0].port, 51820);
  assert.equal(proxy.peers[0]['public-key'], p.publicKey);
  assert.deepEqual(proxy.peers[0]['allowed-ips'], ['0.0.0.0/0', '::/0']);
});

test('buildMihomoConfig returns null when required fields are missing', () => {
  assert.equal(buildMihomoConfig(null), null);
  assert.equal(buildMihomoConfig({}), null);
  assert.equal(buildMihomoConfig({ privateKey: 'k', publicKey: 'p' }), null);
});

test('buildMihomoConfig never emits fake protocol markers and has no secret comments', () => {
  const p = parseWireGuardConfig(SAMPLE_CONF);
  const yml = buildMihomoConfig(p);
  for (const marker of FORBIDDEN_PROTOCOL_MARKERS) {
    assert.ok(!yml.includes(marker), 'mihomo output contained ' + marker);
  }
  assert.ok(!/#.*[A-Za-z0-9+/]{20,}/.test(yml), 'secret-looking value found in a YAML comment');
  assert.equal(yaml.load(yml).proxies[0].type, 'wireguard');
});

test('buildMihomoConfig strips the mask from the ipv4 address for the ip field', () => {
  const conf = '[Interface]\nPrivateKey = k\nAddress = 10.9.9.5/24\n\n[Peer]\nPublicKey = p\nEndpoint = h:51820\nAllowedIPs = 0.0.0.0/0\n';
  const yml = buildMihomoConfig(parseWireGuardConfig(conf));
  assert.equal(yaml.load(yml).proxies[0].ip, '10.9.9.5');
});

test('sing-box and mihomo outputs are consistent with the source .conf', () => {
  const p = parseWireGuardConfig(SAMPLE_CONF);
  const sb = JSON.parse(JSON.stringify(buildSingBoxConfig(p)));
  const mh = yaml.load(buildMihomoConfig(p));
  assert.equal(sb.outbounds[0].server, 'vpn.stea.africa');
  assert.equal(mh.proxies[0].peers[0].server, 'vpn.stea.africa');
  assert.equal(sb.outbounds[0].server_port, 51820);
  assert.equal(mh.proxies[0].peers[0].port, 51820);
  assert.equal(sb.outbounds[0].private_key, p.privateKey);
  assert.equal(mh.proxies[0]['private-key'], p.privateKey);
  assert.equal(sb.outbounds[0].peer_public_key, p.publicKey);
  assert.equal(mh.proxies[0].peers[0]['public-key'], p.publicKey);
});

test('buildSingBoxConfig and buildSingBoxSubscription preserve pre_shared_key when PSK is present', () => {
  const confWithPsk = [
    SAMPLE_CONF,
    'PresharedKey = SecretPresharedKey1234567890=',
  ].join('\n');
  const p = parseWireGuardConfig(confWithPsk);
  assert.equal(p.preSharedKey, 'SecretPresharedKey1234567890=');

  const sbSingle = buildSingBoxConfig(p);
  assert.equal(sbSingle.outbounds[0].pre_shared_key, 'SecretPresharedKey1234567890=');

  const sbSub = buildSingBoxSubscription([{ name: '🇺🇸 STEA USA', parsed: p }]);
  const outbound = sbSub.outbounds.find((o) => o.type === 'wireguard');
  assert.equal(outbound.pre_shared_key, 'SecretPresharedKey1234567890=');
  assert.equal(outbound.persistent_keepalive_interval, undefined);
});

