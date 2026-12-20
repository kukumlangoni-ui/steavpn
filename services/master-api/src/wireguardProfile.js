'use strict';

/**
 * STEA VPN — WireGuard profile format helpers.
 *
 * STEA runs real WireGuard infrastructure only. These pure helpers turn
 * a transient WireGuard .conf (fetched from the node) into the other
 * client formats that genuinely support a WireGuard outbound:
 *
 *   - sing-box JSON profile  (Hiddify / NekoBox / sing-box)
 *   - Mihomo YAML proxy      (Clash Verge Rev / Mihomo Party)
 *
 * No VLESS/VMess/Trojan/Shadowsocks/Hysteria2/TUIC values are ever
 * synthesised — STEA has no such server infrastructure. No DB access,
 * no side effects, fully unit-testable in isolation.
 */

function parseWireGuardConfig(text) {
  const raw = String(text || '');
  if (!/\[Interface\]/i.test(raw) || !/\[Peer\]/i.test(raw)) return null;
  const sections = {};
  let current = null;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) continue;
    const sectionMatch = /^\[(.+)\]$/.exec(trimmed);
    if (sectionMatch) {
      current = sectionMatch[1].toLowerCase();
      sections[current] = sections[current] || {};
      continue;
    }
    if (!current) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim().toLowerCase();
    const val = trimmed.slice(eq + 1).trim();
    sections[current][key] = val;
  }
  const iface = sections.interface || {};
  const peer = sections.peer || {};
  const splitList = (v) => (v ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : []);
  const endpoint = String(peer.endpoint || '');
  const colon = endpoint.lastIndexOf(':');
  const host = colon > 0 ? endpoint.slice(0, colon).trim().replace(/^\[|\]$/g, '') : '';
  const port = colon > 0 ? Number(endpoint.slice(colon + 1)) : NaN;
  return {
    privateKey: String(iface.privatekey || ''),
    addresses: splitList(iface.address),
    dns: splitList(iface.dns),
    mtu: iface.mtu ? Number(iface.mtu) : 1280,
    publicKey: String(peer.publickey || ''),
    allowedIps: splitList(peer.allowedips),
    endpoint,
    host,
    port,
    persistentKeepalive: peer.persistentkeepalive ? Number(peer.persistentkeepalive) : 0,
    preSharedKey: String(peer.presharedkey || ''),
  };
}

function buildSingBoxConfig(parsed, customTag) {
  if (!parsed || !parsed.privateKey || !parsed.publicKey || !parsed.host ||
      !parsed.addresses?.length || !parsed.allowedIps?.length ||
      !Number.isInteger(parsed.port) || parsed.port < 1 || parsed.port > 65535) {
    return null;
  }
  const tag = customTag || '🇺🇸 STEA USA';
  const outbound = {
    type: 'wireguard',
    tag,
    server: parsed.host,
    server_port: parsed.port,
    local_address: parsed.addresses,
    private_key: parsed.privateKey,
    peer_public_key: parsed.publicKey,
    mtu: Number.isFinite(parsed.mtu) ? parsed.mtu : 1280,
  };
  if (parsed.preSharedKey) outbound.pre_shared_key = parsed.preSharedKey;
  if (parsed.dns?.length) outbound.dns = parsed.dns;
  return {
    log: {
      disabled: true,
    },
    outbounds: [outbound],
    route: {
      final: tag,
    },
  };
}

function buildSingBoxSubscription(entries) {
  const valid = (Array.isArray(entries) ? entries : []).filter((entry) => {
    const p = entry && entry.parsed;
    if (!p || !p.privateKey || !p.publicKey || !p.host) return false;
    if (!Array.isArray(p.addresses) || !p.addresses.length) return false;
    if (!Array.isArray(p.allowedIps) || !p.allowedIps.length) return false;
    if (!Number.isInteger(p.port) || p.port < 1 || p.port > 65535) return false;
    return true;
  });

  if (!valid.length) return null;

  const usaEntry = valid.find(e => String(e.name || '').toUpperCase().includes('USA') || String(e.name || '').toUpperCase().includes('US')) || valid[0];
  const p = usaEntry.parsed;

  const outbound = {
    type: 'wireguard',
    tag: 'STEA USA',
    server: p.host,
    server_port: p.port,
    local_address: p.addresses,
    private_key: p.privateKey,
    peer_public_key: p.publicKey,
    mtu: Number.isFinite(p.mtu) ? p.mtu : 1280,
  };
  if (p.preSharedKey) outbound.pre_shared_key = p.preSharedKey;

  return {
    log: {
      disabled: true,
    },
    outbounds: [outbound],
    route: {
      final: 'STEA USA',
    },
  };
}

function buildMihomoConfig(parsed) {
  if (!parsed || !parsed.privateKey || !parsed.publicKey || !parsed.host ||
      !parsed.addresses?.length || !parsed.allowedIps?.length ||
      !Number.isInteger(parsed.port) || parsed.port < 1 || parsed.port > 65535) {
    return null;
  }
  const v4Address = parsed.addresses.find((a) => a.includes('.'));
  if (!v4Address) return null;
  const v4 = v4Address.replace(/\/\d+$/, '');
  const allowedIps = parsed.allowedIps;
  const lines = [];
  lines.push('proxies:');
  lines.push('  - name: "STEA-VPN"');
  lines.push('    type: wireguard');
  lines.push('    ip: ' + v4);
  lines.push('    private-key: ' + JSON.stringify(parsed.privateKey));
  lines.push('    peers:');
  lines.push('      - server: ' + JSON.stringify(parsed.host));
  lines.push('        port: ' + parsed.port);
  lines.push('        public-key: ' + JSON.stringify(parsed.publicKey));
  if (parsed.preSharedKey) lines.push('        pre-shared-key: ' + JSON.stringify(parsed.preSharedKey));
  lines.push('        allowed-ips: [' + allowedIps.map((ip) => JSON.stringify(ip)).join(', ') + ']');
  lines.push('    udp: true');
  lines.push('    mtu: ' + (Number.isFinite(parsed.mtu) ? parsed.mtu : 1280));
  if (parsed.persistentKeepalive) lines.push('    persistent-keepalive: ' + parsed.persistentKeepalive);
  if (parsed.dns.length) {
    lines.push('    remote-dns-resolve: true');
    lines.push('    dns: [' + parsed.dns.map((dns) => JSON.stringify(dns)).join(', ') + ']');
  }
  return lines.join('\n') + '\n';
}


/**
 * Build one Mihomo/Clash.Meta subscription containing multiple
 * real WireGuard profiles.
 *
 * entries:
 * [
 *   { name: 'STEA USA', parsed: <parseWireGuardConfig result> },
 *   ...
 * ]
 */
function buildMihomoSubscription(entries) {
  const valid = (Array.isArray(entries) ? entries : []).filter((entry) => {
    const p = entry && entry.parsed;
    if (!p || !p.privateKey || !p.publicKey || !p.host) return false;
    if (!Array.isArray(p.addresses) || !p.addresses.length) return false;
    if (!Array.isArray(p.allowedIps) || !p.allowedIps.length) return false;
    if (!Number.isInteger(p.port) || p.port < 1 || p.port > 65535) return false;
    return p.addresses.some((a) => String(a).includes('.'));
  });

  if (!valid.length) return null;

  const unique = [];
  const usedNames = new Set();

  for (const entry of valid) {
    let name = String(entry.name || 'STEA VPN').trim() || 'STEA VPN';
    let candidate = name;
    let n = 2;

    while (usedNames.has(candidate)) {
      candidate = `${name} ${n++}`;
    }

    usedNames.add(candidate);
    unique.push({ name: candidate, parsed: entry.parsed });
  }

  const lines = ['proxies:'];

  for (const entry of unique) {
    const p = entry.parsed;
    const v4Address = p.addresses.find((a) => String(a).includes('.'));
    const v4 = String(v4Address).replace(/\/\d+$/, '');

    lines.push(`  - name: ${JSON.stringify(entry.name)}`);
    lines.push('    type: wireguard');
    lines.push(`    ip: ${v4}`);
    lines.push(`    private-key: ${JSON.stringify(p.privateKey)}`);
    lines.push('    peers:');
    lines.push(`      - server: ${JSON.stringify(p.host)}`);
    lines.push(`        port: ${p.port}`);
    lines.push(`        public-key: ${JSON.stringify(p.publicKey)}`);
    if (p.preSharedKey) {
      lines.push(`        pre-shared-key: ${JSON.stringify(p.preSharedKey)}`);
    }
    lines.push(
      '        allowed-ips: [' +
      p.allowedIps.map((ip) => JSON.stringify(ip)).join(', ') +
      ']'
    );
    lines.push('    udp: true');
    lines.push(`    mtu: ${Number.isFinite(p.mtu) ? p.mtu : 1280}`);
    if (p.persistentKeepalive) {
      lines.push(`    persistent-keepalive: ${p.persistentKeepalive}`);
    }
    if (p.dns && p.dns.length) {
      lines.push('    remote-dns-resolve: true');
      lines.push(
        '    dns: [' +
        p.dns.map((dns) => JSON.stringify(dns)).join(', ') +
        ']'
      );
    }
  }

  const names = unique.map((entry) => entry.name);

  lines.push('');
  lines.push('proxy-groups:');

  lines.push('  - name: "STEA VPN"');
  lines.push('    type: select');
  lines.push('    proxies:');
  lines.push('      - "⚡ STEA Auto"');
  lines.push('      - "🌍 STEA Servers"');

  lines.push('  - name: "🌍 STEA Servers"');
  lines.push('    type: select');
  lines.push('    proxies:');
  for (const name of names) {
    lines.push(`      - ${JSON.stringify(name)}`);
  }

  lines.push('  - name: "⚡ STEA Auto"');
  lines.push('    type: url-test');
  lines.push('    url: "https://www.gstatic.com/generate_204"');
  lines.push('    interval: 300');
  lines.push('    tolerance: 80');
  lines.push('    proxies:');
  for (const name of names) {
    lines.push(`      - ${JSON.stringify(name)}`);
  }

  lines.push('');
  lines.push('rules:');
  lines.push('  - "MATCH,STEA VPN"');

  return lines.join('\n') + '\n';
}

module.exports = {
  parseWireGuardConfig,
  buildSingBoxConfig,
  buildSingBoxSubscription,
  buildMihomoConfig,
  buildMihomoSubscription,
};
