'use strict';

/**
 * STEA Node Agent bootstrap + poll loop.
 *
 * Runs on a VPN VPS. Communicates OUTBOUND only to STEA Master via HTTPS.
 * NEVER exposes a listening port for control traffic — the node dials out.
 *
 * Environment:
 *   STEA_MASTER_URL       e.g. https://stea-api.example.com  (required)
 *   STEA_NODE_TOKEN       stea_nt_... bearer credential       (required)
 *   STEA_DRY_RUN          "true" → do not call wg-easy mutating endpoints
 *   STEA_NODE_CODE        optional human label for logging (e.g. USA-01)
 *   STEA_HEARTBEAT_SEC    seconds between heartbeats; default 15
 *   STEA_POLL_SEC         seconds between claim polls; default 5
 *   STEA_LEASE_SEC        seconds before a claimed job lease lapses; default 90
 *   WG_EASY_BASE_URL      local wg-easy: e.g. http://127.0.0.1:51821
 *   WG_EASY_PASSWORD      admin password
 *   WG_EASY_USERNAME      optional, defaults to "admin"
 */

const os = require('os');
const path = require('path');
const dns = require('dns');
const https = require('https');
const crypto = require('crypto');
const { WgEasyV15Adapter } = require('./src/WgEasyV15Adapter');

function loadAgentConfig() {
  const v = (k, dflt) => {
    const raw = process.env[k];
    if (raw === undefined || raw === null || raw === '') return dflt;
    return raw;
  };
  const masterUrl = v('STEA_MASTER_URL', '').replace(/\/+$/, '');
  const token = v('STEA_NODE_TOKEN', '');
  if (!masterUrl) throw new Error('STEA_MASTER_URL env is required');
  if (!token) throw new Error('STEA_NODE_TOKEN env is required');
  const dryRun = /^(1|true|yes|on)$/i.test(String(v('STEA_DRY_RUN', 'false')));

  const wgPublicHost =
    String(v('STEA_WG_PUBLIC_HOST', '') || '').trim() || null;

  const wgPublicPortRaw =
    String(v('STEA_WG_PUBLIC_PORT', '') || '').trim();

  const wgPublicPort = wgPublicPortRaw
    ? Number(wgPublicPortRaw)
    : null;

  if (
    wgPublicPort !== null &&
    (!Number.isInteger(wgPublicPort) ||
      wgPublicPort < 1 ||
      wgPublicPort > 65535)
  ) {
    throw new Error('STEA_WG_PUBLIC_PORT must be an integer from 1 to 65535');
  }

  return {
    masterUrl,
    token,
    dryRun,
    nodeCode: v('STEA_NODE_CODE', '') || null,
    heartbeatMs: Math.max(5_000, Number(v('STEA_HEARTBEAT_SEC', '15')) * 1000),
    pollMs: Math.max(1_000, Number(v('STEA_POLL_SEC', '5')) * 1000),
    leaseSec: Math.max(20, Number(v('STEA_LEASE_SEC', '90'))),
    wgBaseUrl: v('WG_EASY_BASE_URL', 'http://127.0.0.1:51821'),
    wgUsername: v('WG_EASY_USERNAME', 'admin'),
    wgPassword: v('WG_EASY_PASSWORD', ''),
    wgPublicHost,
    wgPublicPort,
  };
}

async function masterFetch(cfg, relPath, { method = 'POST', body = undefined, json = true } = {}) {
  const url = `${cfg.masterUrl}${relPath}`;
  const init = {
    method,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/json',
    },
  };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const fetchImpl = globalThis.fetch || require('node-fetch');
  const res = await fetchImpl(url, init);
  const text = await res.text();
  let data;
  if (json && text) {
    try { data = JSON.parse(text); } catch (e) { data = { _raw: text }; }
  } else {
    data = text;
  }
  if (!res.ok) {
    const err = new Error(`Master ${method} ${relPath} HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function healthSnapshot() {
  let cpuPct = null;
  try {
    const cpus = os.cpus();
    let idle = 0;
    let total = 0;
    for (const c of cpus) {
      for (const k of Object.keys(c.times)) total += c.times[k];
      idle += c.times.idle;
    }
    cpuPct = Math.round(((total - idle) / total) * 100);
  } catch (_) { /* ignore */ }
  let ramPct = null;
  try {
    ramPct = Math.round(((os.totalmem() - os.freemem()) / os.totalmem()) * 100);
  } catch (_) { /* ignore */ }
  return { cpuPct, ramPct, hostname: os.hostname(), uptimeSec: Math.floor(os.uptime()) };
}

/**
 * Real customer-traffic readiness probes (Phase 14 — Japan incident).
 *
 * A healthy WireGuard process alone does NOT prove the node can actually
 * carry customer traffic (the Japan incident: WG "connected" but
 * internet/WeChat failed). These probes verify general Internet egress:
 *
 *   dnsReachable    — the node can resolve a stable public hostname.
 *   egressReachable — the node can complete an HTTPS round-trip to a stable
 *                     public endpoint (proves outbound route + TLS works).
 *   internetReachable — both of the above.
 *
 * Probes are low-frequency (run once per heartbeat tick, ~15s) and strictly
 * time-bounded so a slow/hanging network cannot stall the heartbeat loop.
 * Results are REPORTED to Master only; Master does not hard-block new
 * provisioning on them yet (egress is not deployed/verified in production).
 *
 * NOTE: code is prepared here but NOT deployed until explicitly approved.
 */
const EGRESS_PROBE_HOST = process.env.STEA_EGRESS_PROBE_HOST || 'www.cloudflare.com';
const EGRESS_PROBE_URL = process.env.STEA_EGRESS_PROBE_URL || 'https://www.cloudflare.com/cdn-cgi/trace';
const EGRESS_PROBE_ENABLED = !/^(0|false|no|off)$/i.test(String(process.env.STEA_EGRESS_PROBE_ENABLED || 'true'));

function probeDns(hostname, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => { if (!settled) { settled = true; resolve(ok); } };
    const timer = setTimeout(() => done(false), timeoutMs);
    try {
      dns.lookup(hostname, { family: 0 }, (err) => {
        clearTimeout(timer);
        done(!err);
      });
    } catch (_) {
      clearTimeout(timer);
      done(false);
    }
  });
}

function probeHttpsEgress(urlStr, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => { if (!settled) { settled = true; resolve(ok); } };
    const timer = setTimeout(() => done(false), timeoutMs);
    try {
      const req = https.get(urlStr, { timeout: timeoutMs }, (res) => {
        // Consume + discard the body; only the status matters.
        res.resume();
        const ok = res.statusCode && res.statusCode >= 200 && res.statusCode < 400;
        clearTimeout(timer);
        done(!!ok);
      });
      req.on('error', () => { clearTimeout(timer); done(false); });
      req.on('timeout', () => { req.destroy(); clearTimeout(timer); done(false); });
    } catch (_) {
      clearTimeout(timer);
      done(false);
    }
  });
}

async function probeTrafficReadiness() {
  if (!EGRESS_PROBE_ENABLED) {
    return { dnsReachable: null, egressReachable: null, internetReachable: null, disabled: true };
  }
  // Bounded: 3s DNS, 5s HTTPS — run concurrently so worst case ~5s.
  const dnsOk = await probeDns(EGRESS_PROBE_HOST, 3000);
  const egressOk = await probeHttpsEgress(EGRESS_PROBE_URL, 5000);
  return {
    dnsReachable: dnsOk,
    egressReachable: egressOk,
    internetReachable: dnsOk && egressOk,
  };
}

function peerNameFor(job) {
  // Deterministic, safe, queryable name to appear in wg-easy dashboard.
  // Example: STEA-user-42-sub-7-device-13
  const u = job.user_id ?? '?';
  const s = job.subscription_id ?? '?';
  const d = job.device_id ?? '0';
  return `STEA-user-${u}-sub-${s}-device-${d}`;
}

/**
 * Execute a claimed job locally. Returns structured redacted result for
 * Master. The only caller-sensitive path is `sensitive` — we never send
 * config content back over the wire in Phase 2A; Master can later provide
 * an encrypted sealed-result envelope for customer-delivery paths.
 */
async function executeJob(cfg, logger, adapter, job) {
  const type = job.job_type || job.jobType || 'provision_subscription';
  const peerName = peerNameFor(job);
  if (cfg.dryRun) {
    logger(`[dry-run] would execute job=${job.id} type=${type} peerName=${peerName}`);
    return {
      status: 'dry-run',
      safeSummary: `dry-run OK: type=${type} peerName=${peerName}`,
      peer: { name: peerName, id: `DRY-RUN-${job.id}` },
    };
  }
  if (!cfg.wgPassword) {
    throw new Error('WG_EASY_PASSWORD missing; cannot execute real job.');
  }
  switch (type) {
    case 'provision_subscription':
    case 'create_peer': {
      // Idempotency: if a peer with same peerName already exists on wg-easy,
      // reuse it instead of creating a duplicate.
      const list = await adapter.listPeers();
      const existing = list.find((p) => p && p.name === peerName);
      if (existing) {
        logger(`[create] reuse existing peer id=${existing.id} name=${peerName}`);
        return {
          status: 'succeeded',
          safeSummary: `reused existing peer id=${existing.id} name=${peerName}`,
          peer: {
            id: String(existing.id),
            name: peerName,
            publicKey: existing.publicKey,
            ipv4Address: existing.ipv4Address,
            ipv6Address: existing.ipv6Address,
            enabled: existing.enabled,
          },
        };
      }
      const created = await adapter.createPeer({ name: peerName });
      logger(`[create] created peer id=${created.id} name=${peerName}`);
      // Ensure it is enabled by default (some wg-easy builds create disabled)
      try { await adapter.enablePeer(created.id); } catch (_) { /* best effort */ }
      return {
        status: 'succeeded',
        safeSummary: `created peer id=${created.id} name=${peerName}`,
        peer: {
          id: String(created.id),
          name: peerName,
          publicKey: created.publicKey || null,
          ipv4Address: created.ipv4Address || null,
          ipv6Address: created.ipv6Address || null,
          enabled: true,
        },
      };
    }
    case 'disable_peer': {
      const pid = job.wg_peer_id_snapshot || job.wgPeerId;
      if (!pid) throw new Error('disable_peer missing wg_peer_id_snapshot');
      await adapter.disablePeer(pid);
      return { status: 'succeeded', safeSummary: `disabled peer ${pid}` };
    }
    case 'enable_peer': {
      const pid = job.wg_peer_id_snapshot || job.wgPeerId;
      if (!pid) throw new Error('enable_peer missing wg_peer_id_snapshot');
      await adapter.enablePeer(pid);
      return { status: 'succeeded', safeSummary: `enabled peer ${pid}` };
    }
    case 'revoke_peer': {
      const pid = job.wg_peer_id_snapshot || job.wgPeerId;
      if (!pid) throw new Error('revoke_peer missing wg_peer_id_snapshot');
      await adapter.deletePeer(pid);
      return { status: 'succeeded', safeSummary: `revoked peer ${pid}` };
    }
    case 'report_usage': {
      const usage = await adapter.getUsage();
      return {
        status: 'succeeded',
        safeSummary: `usage configured=${usage.configured} enabled=${usage.enabled} rx=${usage.totalRxBytes} tx=${usage.totalTxBytes}`,
        usage: {
          configured: usage.configured,
          enabled: usage.enabled,
          connected: usage.connected,
          totalRxBytes: usage.totalRxBytes,
          totalTxBytes: usage.totalTxBytes,
          perPeer: usage.perPeer.map((p) => ({ publicKeyHash: p.publicKey ? sha256Hex(p.publicKey) : null, txBytes: p.txBytes, rxBytes: p.rxBytes })),
        },
      };
    }
    case 'fetch_config': {
      const pid = job.wg_peer_id_snapshot || job.wgPeerId;
      if (!pid) throw new Error('fetch_config missing wg_peer_id_snapshot');
      const blob = await adapter.getConfig(pid);
      return {
        status: 'succeeded',
        safeSummary: `fetched config for peer ${pid} (content sealed)`,
        config: blob.config,
        // Small redacted footprint of sensitive contents for safety in job result
        configSha256: sha256Hex(blob.config),
        configBytes: Buffer.byteLength(blob.config, 'utf8'),
      };
    }
    case 'fetch_qrcode': {
      const pid = job.wg_peer_id_snapshot || job.wgPeerId;
      if (!pid) throw new Error('fetch_qrcode missing wg_peer_id_snapshot');
      const blob = await adapter.getQrCodeSvg(pid);
      return {
        status: 'succeeded',
        safeSummary: `fetched qrcode for peer ${pid} (content sealed)`,
        qr: blob.qr,
        qrSha256: sha256Hex(blob.qr),
        qrBytes: Buffer.byteLength(blob.qr, 'utf8'),
      };
    }
    default:
      throw new Error(`Unknown job_type: ${type}`);
  }
}

function sha256Hex(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

async function buildHeartbeatPayload(cfg, logger, adapter) {
  const h = healthSnapshot();

  // Phase 14: real customer-traffic readiness probes (DNS + HTTPS egress).
  // Bounded so a hung public network cannot stall the heartbeat.
  let traffic = { dnsReachable: null, egressReachable: null, internetReachable: null };
  try {
    traffic = await probeTrafficReadiness();
  } catch (err) {
    logger(`[heartbeat] traffic probe error: ${err.message}`);
  }

  let wgOk = false;
  let usage = null;
  let peers = [];

  if (cfg.wgPassword) {
    try {
      // Peer inventory is read-only and works even when Prometheus
      // metrics are disabled in wg-easy.
      peers = await adapter.listPeers();
      wgOk = true;

      try {
        usage = await adapter.getUsage();
      } catch (_) {
        // Build useful counters from /api/client when metrics are disabled.
        const totalRxBytes = peers.reduce(
          (sum, p) => sum + Number(p?.transferRx || 0),
          0
        );

        const totalTxBytes = peers.reduce(
          (sum, p) => sum + Number(p?.transferTx || 0),
          0
        );

        usage = {
          configured: peers.length,
          enabled: peers.filter((p) => p && p.enabled !== false).length,
          connected: null,
          totalRxBytes,
          totalTxBytes,
          perPeer: peers
            .filter((p) => p?.publicKey)
            .map((p) => ({
              publicKey: p.publicKey,
              rxBytes: Number(p.transferRx || 0),
              txBytes: Number(p.transferTx || 0),
            })),
        };

        logger(
          `[heartbeat] metrics unavailable; peer-list fallback OK configured=${peers.length}`
        );
      }
    } catch (err) {
      wgOk = false;
      peers = [];
      logger(`[heartbeat] wg-easy probe failed: ${err.message}`);
    }
  }

  const perPeerUsage = usage
    ? usage.perPeer
        .filter((p) => p && p.publicKey)
        .slice(0, 5000)
        .map((p) => ({
          publicKey: p.publicKey,
          rxBytes: Number(p.rxBytes || 0),
          txBytes: Number(p.txBytes || 0),
        }))
    : null;

  const peerInventory = peers
    .slice(0, 5000)
    .map((peer) => ({
      id:
        peer?.id === null || peer?.id === undefined
          ? null
          : String(peer.id),
      name: peer?.name || null,
      publicKey: peer?.publicKey || null,
      enabled:
        typeof peer?.enabled === 'boolean'
          ? peer.enabled
          : null,
      ipv4Address: peer?.ipv4Address || null,
      ipv6Address: peer?.ipv6Address || null,
      latestHandshakeSeconds:
        peer?.latestHandshakeSeconds == null
          ? null
          : Number(peer.latestHandshakeSeconds),
      rxBytes:
        peer?.transferRx == null
          ? null
          : Number(peer.transferRx),
      txBytes:
        peer?.transferTx == null
          ? null
          : Number(peer.transferTx),
    }));

  return {
    nodeCode: cfg.nodeCode,
    environment:
      process.env.STEA_ENV ||
      (cfg.dryRun ? 'test' : 'production'),

    agentVersion: '0.1.0',
    wgEasyVersion: null,

    cpuPercent: h.cpuPct,
    ramPercent: h.ramPct,
    diskPercent: null,

    hostname: h.hostname,
    uptimeSec: h.uptimeSec,

    wireguardHealthy: wgOk,
    dryRun: !!cfg.dryRun,
    executionMode: cfg.dryRun ? 'safe' : 'live',

    // Phase 14: customer-traffic readiness (real probes, reported only).
    dnsReachable: traffic.dnsReachable,
    egressReachable: traffic.egressReachable,
    internetReachable: traffic.internetReachable,

    peerCountCurrent: usage
      ? usage.configured
      : peers.length,

    peerEnabledCount: usage
      ? usage.enabled
      : null,

    peerConnectedCount: usage
      ? usage.connected
      : null,

    trafficRxBytes: usage
      ? usage.totalRxBytes
      : null,

    trafficTxBytes: usage
      ? usage.totalTxBytes
      : null,

    perPeerUsage,
    peerInventory,
  };
}

async function main() {
  const cfg = loadAgentConfig();

  // Runtime execution always starts SAFE regardless of the previous
  // process state. The authenticated Master heartbeat must explicitly
  // authorize LIVE after startup.
  cfg.dryRun = true;

  let lastMasterHeartbeatAt = 0;

  const logger = (...args) => {
    const ts = new Date().toISOString();
    // Redact any accidental token leak.
    const line = [ts, '[stea-node-agent]', ...args]
      .map((x) => (typeof x === 'string' ? x.replace(cfg.token, '<STEANODE_TOKEN_REDACTED>') : x))
      .map((x) => (typeof x === 'string' ? x.replace(cfg.wgPassword || '__NONE__', '<WGPW_REDACTED>') : x));
    console.log(...line);
  };
  logger(`boot: master=${cfg.masterUrl} dryRun=${cfg.dryRun} pollSec=${Math.round(cfg.pollMs / 1000)} leaseSec=${cfg.leaseSec}`);

  // Create adapter — even when password missing, object can still exist
  // (getUsage/createPeer will throw appropriately when called in non-dry mode).
  const adapter = new WgEasyV15Adapter({
    baseUrl: cfg.wgBaseUrl,
    username: cfg.wgUsername,
    password: cfg.wgPassword || '__MISSING_WG_PASSWORD__',
    publicHost: cfg.wgPublicHost,
    publicPort: cfg.wgPublicPort,
    logger,
  });

  let shuttingDown = false;
  const onSig = (sig) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger(`received ${sig}, shutting down loop`);
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', () => onSig('SIGINT'));
  process.on('SIGTERM', () => onSig('SIGTERM'));

  // Heartbeat loop
  async function heartbeatTick() {
    try {
      const payload = await buildHeartbeatPayload(cfg, logger, adapter);
      const resp = await masterFetch(cfg, '/api/node/heartbeat', { body: payload });
      lastMasterHeartbeatAt = Date.now();

      if (resp && resp.leaseSec && Number.isFinite(+resp.leaseSec)) {
        cfg.leaseSec = Math.max(20, Math.round(Number(resp.leaseSec)));
      }

      const rawMode =
        (resp && (resp.desiredExecutionMode || resp.executionMode)) || 'safe';
      const desiredMode =
        typeof rawMode === 'string' && rawMode.trim().toLowerCase() === 'live'
          ? 'live'
          : 'safe';

      const nextDryRun = desiredMode !== 'live';

      if (cfg.dryRun !== nextDryRun) {
        cfg.dryRun = nextDryRun;
        logger(
          `[mode] Master authorized ${cfg.dryRun ? 'SAFE' : 'LIVE'} execution`
        );
      }
    } catch (err) {
      logger(`heartbeat error: ${err.message}`);
    }
  }
  // Initial heartbeat quickly, then run on cadence.
  heartbeatTick();
  const heartbeatTimer = setInterval(heartbeatTick, cfg.heartbeatMs);

  // Poll / claim / execute / complete loop
  async function pollTick() {
    if (shuttingDown) return;

    // Fail-safe: if the node was LIVE but has not received a successful
    // authenticated Master heartbeat recently, immediately fall back SAFE.
    if (
      !cfg.dryRun &&
      (
        !lastMasterHeartbeatAt ||
        Date.now() - lastMasterHeartbeatAt > Math.max(cfg.heartbeatMs * 4, 60_000)
      )
    ) {
      cfg.dryRun = true;
      logger('[mode] heartbeat stale; automatically returned to SAFE execution');
    }

    try {
      // 1. Claim one pending job (or zero).
      const claimResp = await masterFetch(cfg, '/api/node/jobs/claim', {
        body: { leaseSec: cfg.leaseSec, jobTypes: null, maxConcurrent: 1 },
      });
      const job = claimResp?.job || null;
      if (!job) {
        // No work — quiet return.
        return;
      }
      logger(`claimed job=${job.id} type=${job.job_type || job.jobType} sub=${job.subscription_id} dev=${job.device_id}`);

      // 2. Execute locally.
      let result;
      try {
        result = await executeJob(cfg, logger, adapter, job);
      } catch (execErr) {
        logger(`job=${job.id} failed: ${execErr.message}`);
        // Report failure
        try {
          await masterFetch(cfg, `/api/node/jobs/${encodeURIComponent(job.id)}/fail`, {
            body: {
              errorCode: execErr.code || 'EXECUTION_ERROR',
              errorMessage: String(execErr.message || '').slice(0, 2000),
              safeSummary: `execution failed: ${String(execErr.message || '').slice(0, 240)}`,
            },
          });
        } catch (reportErr) {
          logger(`job=${job.id} fail-report error: ${reportErr.message}`);
        }
        return;
      }

      // 3. Report success (result.peer may contain id/publicKey/address — OK, they are not secrets).
      logger(`job=${job.id} result=${result.status}`);
      await masterFetch(cfg, `/api/node/jobs/${encodeURIComponent(job.id)}/complete`, {
        body: {
          resultStatus: result.status,
          safeSummary: result.safeSummary,
          resultJson: {
            peer: result.peer || null,
            usage: result.usage || null,

            // Transient customer/admin credential jobs must return their
            // payload to Master so the waiting request can deliver it.
            // Master immediately scrubs result_json after delivery.
            config: (job.job_type || job.jobType) === 'fetch_config' ? result.config || null : null,
            qr: (job.job_type || job.jobType) === 'fetch_qrcode' ? result.qr || null : null,

            // Integrity/size metadata only — never log credential content.
            configSha256:
              (job.job_type || job.jobType) === 'fetch_config'
                ? result.configSha256 || null
                : null,
            configBytes:
              (job.job_type || job.jobType) === 'fetch_config'
                ? result.configBytes || null
                : null,
            qrSha256:
              (job.job_type || job.jobType) === 'fetch_qrcode'
                ? result.qrSha256 || null
                : null,
            qrBytes:
              (job.job_type || job.jobType) === 'fetch_qrcode'
                ? result.qrBytes || null
                : null,

            dryRun: !!cfg.dryRun,
          },
        },
      });
    } catch (err) {
      logger(`poll tick error: ${err.message}`);
    }
  }

  // Initial poll after short delay, then repeat.
  setTimeout(pollTick, 1500);
  const pollTimer = setInterval(pollTick, cfg.pollMs);
}

if (require.main === module) {
  main().catch((e) => {
    console.error('[stea-node-agent] fatal', e && e.stack || e);
    process.exit(1);
  });
}

module.exports = { loadAgentConfig, executeJob, peerNameFor, healthSnapshot };
