'use strict';

/**
 * WgEasyV15Adapter — communicates with a LOCAL wg-easy v15 server
 * over plain HTTP (typically http://127.0.0.1:51821) using Basic Auth.
 *
 * Implements: listPeers / createPeer / getConfig / disablePeer /
 * enablePeer / deletePeer / getUsage.
 *
 * CRITICAL SAFETY RULES (enforced here AND in callers):
 *  - Never log / persist private keys or full config content.
 *  - Methods that return config content label it with `sensitive: true`
 *    so callers MUST treat it as ephemeral.
 *  - The adapter is intentionally passive: it does NOT auto-retry on
 *    "peer already exists" errors beyond what's required for HTTP
 *    idempotency. Callers decide idempotency using the wg_peer_id from
 *    vpn_wg_peers table (the authoritative mapping).
 *
 * NOTE ON API CONTRACT (wg-easy v15.4.0 Nitro file-based routing):
 *   GET    /api/client            -> list of all clients (full objects)
 *   GET    /api/client/:id        -> single client
 *   POST   /api/client            -> { name, ...options } creates one
 *   POST   /api/client/:id/disable -> disable peer
 *   POST   /api/client/:id/enable  -> enable peer
 *   DELETE /api/client/:id        -> remove client
 *   GET    /api/client/:id/config -> text/plain .conf file content
 *   GET    /api/client/:id/qrcode -> image/svg+xml QR
 *   GET    /metrics/prometheus    -> wireguard_sent_bytes, received_bytes, etc.
 *
 *   Authentication: HTTP Basic with admin user credentials.
 *   Source: https://wg-easy.github.io/wg-easy/latest/advanced/api/
 */

class WgEasyV15Adapter {
  /**
   * @param {object} opts
   * @param {string} opts.baseUrl  e.g. "http://127.0.0.1:51821"
   * @param {string} opts.username admin username (usually "admin")
   * @param {string} opts.password admin password — NEVER log this
   * @param {object} [opts.fetchImpl]  dependency injection for tests
   * @param {object} [opts.execImpl]   dependency injection for child_process.execFile (tests)
   * @param {object} [opts.logger]     optional logger (must never leak secrets)
   * @param {number} [opts.timeoutMs]
   */
  constructor(opts) {
    if (!opts || !opts.baseUrl || !opts.password) {
      throw new Error('WgEasyV15Adapter requires baseUrl + password');
    }
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.username = opts.username || 'admin';
    this._password = opts.password; // keep private — never expose
    this.fetch = opts.fetchImpl || globalThis.fetch || require('node-fetch');
    this.execImpl = opts.execImpl || null; // injected for tests only
    this.timeoutMs = opts.timeoutMs || 15000;
    this.logger = opts.logger || null;
    this.publicHost =
      String(opts.publicHost || '').trim() || null;
    this.publicPort =
      Number.isInteger(Number(opts.publicPort)) &&
      Number(opts.publicPort) >= 1 &&
      Number(opts.publicPort) <= 65535
        ? Number(opts.publicPort)
        : null;
    const combined = Buffer.from(`${this.username}:${this._password}`, 'utf8').toString('base64');
    this._authHeader = `Basic ${combined}`; // also private
  }

  // --------------------------------------------------------------
  // Internal low-level HTTP
  // --------------------------------------------------------------
  async _request(path, { method = 'GET', body = undefined, headers = {}, expectText = false, expectSvg = false } = {}) {
    const url = `${this.baseUrl}${path}`;
    const init = {
      method,
      headers: {
        Authorization: this._authHeader,
        Accept: expectText || expectSvg ? '*/*' : 'application/json',
        ...headers,
      },
    };
    if (body !== undefined && !(body instanceof Uint8Array) && typeof body !== 'string') {
      init.body = JSON.stringify(body);
      init.headers['Content-Type'] = 'application/json';
    } else if (body !== undefined) {
      init.body = body;
    }
    if (typeof AbortController !== 'undefined') {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), this.timeoutMs);
      init.signal = ctrl.signal;
      try {
        return await this._doFetch(url, init, { expectText, expectSvg });
      } finally {
        clearTimeout(t);
      }
    }
    return this._doFetch(url, init, { expectText, expectSvg });
  }

  async _doFetch(url, init, { expectText, expectSvg }) {
    const res = await this.fetch(url, init);
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(
        `wg-easy HTTP ${res.status} ${res.statusText || ''} on ${init.method} ${url.replace(this.baseUrl, '<wg>')}`,
      );
      err.statusCode = res.status;
      // Do not attach raw body verbatim in case wg-easy leaks credentials
      // (it shouldn't, but defense in depth).
      err.hint = text && text.length ? text.slice(0, 120) : undefined;
      throw err;
    }
    if (expectText || expectSvg) return text;
    try {
      return text ? JSON.parse(text) : null;
    } catch (e) {
      // Some endpoints return empty body on success (DELETE, PATCH).
      if (res.status === 204 || text.length === 0) return null;
      const err = new Error(`wg-easy JSON parse failed (${e.message})`);
      err.cause = e;
      throw err;
    }
  }

  // --------------------------------------------------------------
  // Public interface
  // --------------------------------------------------------------

  /**
   * List all peers. Sensitive private keys are NOT included by wg-easy
   * v15 API in the list response (good). Public keys ARE present (ok).
   * @returns {Promise<Array<object>>}
   */
  async listPeers() {
    const data = await this._request('/api/client');
    // Older wg-easy variants returned { data: [...] }.
    const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
    return list.map((c) => this._normalizeClient(c));
  }

  async getPeerById(peerId) {
    const data = await this._request(`/api/client/${encodeURIComponent(String(peerId))}`);
    return this._normalizeClient(data);
  }

  /**
   * Create a new peer.
   * @param {object} opts
   * @param {string} opts.name peer name (must be unique-ish, STEA uses STEA-user-{userId}-device-{deviceId})
   * @returns {Promise<{ id: string|number, name: string, publicKey: string|null, ipv4Address: string|null, ipv6Address: string|null }>}
   */
  async createPeer({ name }) {
    if (!name || typeof name !== 'string') throw new Error('createPeer requires name');
    // wg-easy v15 POST /api/client expects at least { name }.
    const result = await this._request('/api/client', {
      method: 'POST',
      body: {
        name,
        expiresAt: null,
      },
    });
    // Response shape varies by build: either a full client object, { id },
    // or { data: {...} }. Normalize aggressively.
    const payload = result?.data || result || {};
    const id = payload.id ?? payload.clientId ?? null;
    if (id === null || id === undefined) {
      const err = new Error('wg-easy createPeer returned no id');
      err.hint = JSON.stringify(result).slice(0, 200);
      throw err;
    }
    // Some wg-easy v15 builds return only the created id.
    // Read the peer back so Master receives its real public key/IP.
    let fresh = null;

    try {
      fresh = await this.getPeerById(id);
    } catch (_) {
      // Creation already succeeded. Fall back to POST response.
    }

    return {
      id: String(id),
      name: fresh?.name || payload.name || name,
      publicKey:
        fresh?.publicKey ||
        payload.publicKey ||
        payload.public_key ||
        null,
      ipv4Address:
        fresh?.ipv4Address ||
        payload.ipv4Address ||
        payload.ipv4_address ||
        null,
      ipv6Address:
        fresh?.ipv6Address ||
        payload.ipv6Address ||
        payload.ipv6_address ||
        null,
    };
  }

  /**
   * Disable peer. Idempotent: disabling an already-disabled peer is fine.
   */
  async disablePeer(peerId) {
    try {
      await this._request(`/api/client/${encodeURIComponent(String(peerId))}/disable`, {
        method: 'POST',
      });
      return true;
    } catch (err) {
      if (err && err.statusCode === 404) return true;
      throw err;
    }
  }

  async enablePeer(peerId) {
    await this._request(`/api/client/${encodeURIComponent(String(peerId))}/enable`, {
      method: 'POST',
    });
    return true;
  }

  /**
   * Delete/revoke peer. Idempotent: 404 from wg-easy is treated as success.
   */
  async deletePeer(peerId) {
    try {
      await this._request(`/api/client/${encodeURIComponent(String(peerId))}`, { method: 'DELETE' });
      return true;
    } catch (err) {
      if (err && err.statusCode === 404) return true;
      throw err;
    }
  }

  /**
   * Read a client credential directly inside the LOCAL wg-easy v15 container.
   *
   * wg-easy v15.4 no longer exposes the old:
   *   GET /api/client/:id/config
   *   GET /api/client/:id/qrcode
   *
   * The credential stays on USA-01:
   *   wg-easy SQLite -> docker exec stdout -> node-agent memory -> Master
   *
   * Never log stdout from this helper because it contains private-key material.
   */
  async _readCredentialViaContainer(peerId, mode = 'config') {
    const numericPeerId = Number(peerId);

    if (!Number.isFinite(numericPeerId) || numericPeerId <= 0) {
      throw new Error('Invalid wg-easy peer id');
    }

    if (!['config', 'qr'].includes(mode)) {
      throw new Error('Invalid credential mode');
    }

    // Use injected execImpl for tests, or fall back to real child_process
    const execFileAsync = this.execImpl || (() => {
      const { execFile } = require('node:child_process');
      const { promisify } = require('node:util');
      return promisify(execFile);
    })();

    const script = String.raw`
import { createClient } from '@libsql/client';
import { encodeQR } from 'qr';

const peerId = Number(process.argv[1]);
const mode = String(process.argv[2] || 'config');
const publicHostOverride =
  String(process.argv[3] || '').trim();
const publicPortOverrideRaw =
  String(process.argv[4] || '').trim();
const publicPortOverride =
  publicPortOverrideRaw
    ? Number(publicPortOverrideRaw)
    : null;

if (!Number.isFinite(peerId) || peerId <= 0) {
  throw new Error('invalid peer id');
}

const sql = createClient({
  url: 'file:/etc/wireguard/wg-easy.db',
});

function first(result) {
  return result && Array.isArray(result.rows) ? result.rows[0] : null;
}

function jsonArray(value, fallback = []) {
  if (Array.isArray(value)) return value;

  if (value === null || value === undefined || value === '') {
    return fallback;
  }

  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed : fallback;
  } catch (_) {
    return fallback;
  }
}

try {
  const clientResult = await sql.execute({
    sql: 'SELECT * FROM clients_table WHERE id = ? LIMIT 1',
    args: [peerId],
  });

  const interfaceResult = await sql.execute({
    sql: 'SELECT * FROM interfaces_table WHERE name = ? LIMIT 1',
    args: ['wg0'],
  });

  const configResult = await sql.execute({
    sql: 'SELECT * FROM user_configs_table WHERE id = ? LIMIT 1',
    args: ['wg0'],
  });

  const client = first(clientResult);
  const wgInterface = first(interfaceResult);
  const userConfig = first(configResult);

  if (!client) throw new Error('wg-easy client not found');
  if (!wgInterface) throw new Error('wg0 interface not found');
  if (!userConfig) throw new Error('wg0 user configuration not found');

  if (!client.private_key) {
    throw new Error('client private key unavailable');
  }

  const addresses = [];

  if (client.ipv4_address) {
    addresses.push(String(client.ipv4_address) + '/32');
  }

  if (client.ipv6_address) {
    addresses.push(String(client.ipv6_address) + '/128');
  }

  if (!addresses.length) {
    throw new Error('client VPN address unavailable');
  }

  const defaultDns = jsonArray(userConfig.default_dns, ['1.1.1.1', '8.8.8.8']);
  const rawClientDns = jsonArray(client.dns, defaultDns);
  // Filter out IPv6 DNS addresses until node IPv6 egress is explicitly routed
  const clientDns = rawClientDns.filter(d => !d.includes(':'));

  const defaultAllowedIps = jsonArray(
    userConfig.default_allowed_ips,
    ['0.0.0.0/0']
  );

  const rawAllowedIps = jsonArray(
    client.allowed_ips,
    defaultAllowedIps
  );
  // Filter out ::/0 until node IPv6 egress is explicitly routed
  const allowedIps = rawAllowedIps.filter(a => a !== '::/0');

  const interfaceLines = [
    '[Interface]',
    'PrivateKey = ' + String(client.private_key),
    'Address = ' + addresses.join(', '),
  ];

  const mtuValue = client.mtu || userConfig.default_mtu || 1380;
  interfaceLines.push('MTU = ' + String(mtuValue));

  if (clientDns.length) {
    interfaceLines.push('DNS = ' + clientDns.join(', '));
  } else {
    interfaceLines.push('DNS = 1.1.1.1, 8.8.8.8');
  }

  if (client.pre_up) {
    interfaceLines.push('PreUp = ' + String(client.pre_up).replace(/[\r\n]+/g, ' '));
  }

  if (client.post_up) {
    interfaceLines.push('PostUp = ' + String(client.post_up).replace(/[\r\n]+/g, ' '));
  }

  if (client.pre_down) {
    interfaceLines.push('PreDown = ' + String(client.pre_down).replace(/[\r\n]+/g, ' '));
  }

  if (client.post_down) {
    interfaceLines.push('PostDown = ' + String(client.post_down).replace(/[\r\n]+/g, ' '));
  }

  const peerLines = [
    '[Peer]',
    'PublicKey = ' + String(wgInterface.public_key),
  ];

  if (client.pre_shared_key) {
    peerLines.push(
      'PresharedKey = ' + String(client.pre_shared_key)
    );
  }

  peerLines.push(
    'AllowedIPs = ' + allowedIps.join(', ')
  );

  const keepalive = (client.persistent_keepalive !== null && client.persistent_keepalive !== undefined && client.persistent_keepalive > 0)
    ? client.persistent_keepalive
    : (userConfig.default_persistent_keepalive || 25);

  peerLines.push('PersistentKeepalive = ' + String(keepalive));

  const endpointHost =
    publicHostOverride ||
    String(userConfig.host || '').trim();

  const endpointPort =
    Number.isInteger(publicPortOverride) &&
    publicPortOverride >= 1 &&
    publicPortOverride <= 65535
      ? publicPortOverride
      : Number(userConfig.port);

  if (
    !endpointHost ||
    !Number.isInteger(endpointPort) ||
    endpointPort < 1 ||
    endpointPort > 65535
  ) {
    throw new Error('WireGuard endpoint unavailable');
  }

  peerLines.push(
    'Endpoint = ' +
    endpointHost +
    ':' +
    String(endpointPort)
  );

  const config =
    interfaceLines.join('\n') +
    '\n\n' +
    peerLines.join('\n') +
    '\n';

  if (mode === 'qr') {
    const svg = encodeQR(config, 'svg', {
      ecc: 'medium',
      border: 2,
      scale: 4,
    });

    process.stdout.write(
      typeof svg === 'string'
        ? svg
        : String(svg)
    );
  } else {
    process.stdout.write(config);
  }
} finally {
  try {
    sql.close();
  } catch (_) {}
}
`;

    let output;

    try {
      const result = await execFileAsync(
        'docker',
        [
          'exec',
          '-w',
          '/app/server',
          'wg-easy',
          'node',
          '--input-type=module',
          '-e',
          script,
          String(numericPeerId),
          mode,
          String(this.publicHost || ''),
          this.publicPort ? String(this.publicPort) : '',
        ],
        {
          encoding: 'utf8',
          maxBuffer: 2 * 1024 * 1024,
          timeout: 15000,
        }
      );

      output = String(result.stdout || '');
    } catch (err) {
      const safeError = new Error(
        `wg-easy local credential generation failed for peer ${numericPeerId}`
      );

      safeError.code = 'WG_EASY_CREDENTIAL_GENERATION_FAILED';
      throw safeError;
    }

    if (!output.trim()) {
      throw new Error('wg-easy returned an empty credential');
    }

    return output;
  }

  /**
   * Retrieve the WireGuard config text for a peer.
   * Returns a SENSITIVE object — caller must not log / persist / audit-log content.
   */
  async getConfig(peerId) {
    const config = await this._readCredentialViaContainer(
      peerId,
      'config'
    );

    if (
      !config.includes('[Interface]') ||
      !config.includes('[Peer]') ||
      !/PrivateKey\s*=/.test(config)
    ) {
      throw new Error('Generated WireGuard configuration is invalid');
    }

    return {
      sensitive: true,
      peerId: String(peerId),
      config,
    };
  }

  async getQrCodeSvg(peerId) {
    const qr = await this._readCredentialViaContainer(
      peerId,
      'qr'
    );

    if (!/<svg[\s>]/i.test(qr)) {
      throw new Error('Generated WireGuard QR code is invalid');
    }

    return {
      sensitive: true,
      peerId: String(peerId),
      format: 'svg',
      qr,
    };
  }

  /**
   * Get aggregated + per-peer traffic usage from Prometheus endpoint.
   * Prometheus text is cheap and contains no secrets.
   */
  async getUsage() {
    const text = await this._request('/metrics/prometheus', { expectText: true });
    const lines = text.split(/\r?\n/);
    const sent = new Map();
    const received = new Map();
    let configured = 0;
    let enabled = 0;
    let connected = 0;
    for (const line of lines) {
      if (!line || line.startsWith('#')) continue;
      const match = line.match(/^([^{]+)(\{[^}]*\})?\s+([+-]?\d+(?:\.\d+)?)\s*$/);
      if (!match) continue;
      const [, metric, labelsStr, valStr] = match;
      const value = Number(valStr);
      if (Number.isNaN(value)) continue;
      const labels = {};
      if (labelsStr) {
        for (const m of labelsStr.slice(1, -1).matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)="([^"]*)"/g)) {
          labels[m[1]] = m[2];
        }
      }
      const name = metric.trim();
      if (name === 'wireguard_configured_peers') configured = Math.round(value);
      else if (name === 'wireguard_enabled_peers') enabled = Math.round(value);
      else if (name === 'wireguard_connected_peers') connected = Math.round(value);
      else if (name === 'wireguard_sent_bytes' && labels.public_key) sent.set(labels.public_key, value);
      else if (name === 'wireguard_received_bytes' && labels.public_key) received.set(labels.public_key, value);
    }
    const peers = new Map();
    const bump = (pk, field, bytes) => {
      let p = peers.get(pk);
      if (!p) { p = { publicKey: pk, txBytes: 0, rxBytes: 0 }; peers.set(pk, p); }
      p[field] = bytes;
    };
    for (const [pk, v] of sent) bump(pk, 'txBytes', v);
    for (const [pk, v] of received) bump(pk, 'rxBytes', v);

    let totalTx = 0;
    let totalRx = 0;
    for (const p of peers.values()) {
      totalTx += p.txBytes;
      totalRx += p.rxBytes;
    }

    return {
      configured,
      enabled,
      connected,
      totalTxBytes: totalTx,
      totalRxBytes: totalRx,
      perPeer: Array.from(peers.values()),
      // NOTE: "sent_bytes" in wg-easy prometheus = server → peer (download
      // from customer's perspective). We normalize for Master later via
      // direction labels. Here we just pass raw counters.
    };
  }

  // --------------------------------------------------------------
  // Helpers
  // --------------------------------------------------------------
  _normalizeClient(c) {
    if (!c) return c;
    // Always drop any accidental private-key field from objects we pass
    // upward — defense in depth against upstream wg-easy changes.
    const { privateKey, private_key, preSharedKey, psk, ...rest } = c;
    void privateKey; void private_key; void preSharedKey; void psk;
    return {
      id: rest.id ?? rest.clientId ?? null,
      name: rest.name ?? null,
      publicKey: rest.publicKey ?? rest.public_key ?? null,
      enabled: typeof rest.enabled === 'boolean' ? rest.enabled : (rest.enabled ? !!rest.enabled : null),
      ipv4Address: rest.ipv4Address ?? rest.ipv4_address ?? null,
      ipv6Address: rest.ipv6Address ?? rest.ipv6_address ?? null,
      createdAt: rest.createdAt ?? rest.created_at ?? null,
      updatedAt: rest.updatedAt ?? rest.updated_at ?? null,
      expiresAt: rest.expiresAt ?? rest.expires_at ?? null,
      endpoint: rest.endpoint ?? null,
      latestHandshakeSeconds: rest.latestHandshakeSeconds ?? rest.latest_handshake_seconds ?? null,
      transferRx: rest.transferRx ?? rest.received_bytes ?? rest.rxBytes ?? null,
      transferTx: rest.transferTx ?? rest.sent_bytes ?? rest.txBytes ?? null,
    };
  }
}

module.exports = { WgEasyV15Adapter };
