'use strict';
/**
 * Phase 2 Gap Code — single-file patcher for repositories.js, app.js, node-agent/index.js
 * Safe + idempotent: each patch checks if already applied before applying.
 * Run: node scripts/patch-phase2-gaps.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REPOS   = path.join(ROOT, 'services/master-api/repositories.js');
const APP     = path.join(ROOT, 'services/master-api/app.js');
const AGENT   = path.join(ROOT, 'services/node-agent/index.js');

function read(p) { return fs.readFileSync(p, 'utf8'); }
function write(p, s) { fs.writeFileSync(p, s, 'utf8'); }

let patches = 0;
function applied(n) { patches += n; console.log(`  applied ${n} patch(es) [total ${patches}]`); }

// ==========================================================================
// 1. repositories.js
// ==========================================================================
console.log('Patching repositories.js...');
{
  let src = read(REPOS);
  const before = src;

  // 1A — subscriptions helpers insert AFTER listByUser final return, BEFORE closing "};\n\n  const devices"
  const subHelpersMarker = `      return rows;
    },
  };

  const devices = {`;
  if (!src.includes('addBandwidthUsedGb(id, gbDelta)')) {
    const subHelpers = `      return rows;
    },
    async setStatus(id, status) {
      return pool.execute(
        \`UPDATE subscriptions SET status = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?\`,
        [status, id],
      );
    },
    async extendExpiry(id, newExpiresAt) {
      return pool.execute(
        \`UPDATE subscriptions SET expires_at = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?\`,
        [newExpiresAt, id],
      );
    },
    async resetBandwidth(id) {
      return pool.execute(
        \`UPDATE subscriptions SET bandwidth_used_gb = 0, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?\`,
        [id],
      );
    },
    async addBandwidthUsedGb(id, gbDelta) {
      const gb = Math.max(0, Number(gbDelta) || 0);
      if (!gb) return;
      await pool.execute(
        \`UPDATE subscriptions
            SET bandwidth_used_gb = bandwidth_used_gb + ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?\`,
        [gb, id],
      );
    },
    async listExpiredCandidates() {
      const [rows] = await pool.execute(
        \`SELECT s.*, p.name AS plan_name, p.code AS plan_code
           FROM subscriptions s
           JOIN plans p ON p.id = s.plan_id
          WHERE s.status IN ('active','exhausted')
            AND s.expires_at <= CURRENT_TIMESTAMP(6)
          ORDER BY s.id ASC LIMIT 200\`,
      );
      return rows;
    },
    async listExhaustedCandidates() {
      const [rows] = await pool.execute(
        \`SELECT s.*, p.name AS plan_name, p.code AS plan_code
           FROM subscriptions s
           JOIN plans p ON p.id = s.plan_id
          WHERE s.status = 'active'
            AND s.bandwidth_limit_gb > 0
            AND s.bandwidth_used_gb >= s.bandwidth_limit_gb
          ORDER BY s.id ASC LIMIT 200\`,
      );
      return rows;
    },
    async findLatestByUserAndPlan(userId, planId) {
      const [rows] = await pool.execute(
        \`SELECT s.*, p.name AS plan_name, p.code AS plan_code
           FROM subscriptions s
           JOIN plans p ON p.id = s.plan_id
          WHERE s.user_id = ? AND s.plan_id = ?
          ORDER BY s.id DESC LIMIT 1\`,
        [userId, planId],
      );
      return rows[0] || null;
    },
  };

  const devices = {`;
    if (!src.includes('setStatus(id, status) {')) {
      src = src.replace(subHelpersMarker, subHelpers);
      applied(1);
    }
  }

  // 1B — vpnWgPeers: insert recordMetricsWithDelta + list helpers AFTER recordMetrics, BEFORE closing "};"
  if (!src.includes('recordMetricsWithDelta(nodeId')) {
    const peerMarker = `    async recordMetrics(nodeId, wgPeerId, { rxBytes, txBytes, at = new Date() } = {}) {
      return pool.execute(
        \`UPDATE vpn_wg_peers
            SET latest_rx_bytes = ?, latest_tx_bytes = ?, latest_metrics_at = ?, updated_at = CURRENT_TIMESTAMP(6)
          WHERE node_id = ? AND wg_peer_id = ? LIMIT 1\`,
        [rxBytes || 0, txBytes || 0, at, nodeId, wgPeerId],
      );
    },
  };

  // ------------------------------------------------------------------
  // provisioningJobs extended`;
    const peerHelpers = `    async recordMetrics(nodeId, wgPeerId, { rxBytes, txBytes, at = new Date() } = {}) {
      return pool.execute(
        \`UPDATE vpn_wg_peers
            SET latest_rx_bytes = ?, latest_tx_bytes = ?, latest_metrics_at = ?, updated_at = CURRENT_TIMESTAMP(6)
          WHERE node_id = ? AND wg_peer_id = ? LIMIT 1\`,
        [rxBytes || 0, txBytes || 0, at, nodeId, wgPeerId],
      );
    },
    async recordMetricsWithDelta(nodeId, wgPeerId, { rxBytes, txBytes, at = new Date() } = {}) {
      const rxN = Math.max(0, Number(rxBytes) || 0);
      const txN = Math.max(0, Number(txBytes) || 0);
      const [prevRows] = await pool.execute(
        \`SELECT id, latest_rx_bytes, latest_tx_bytes, subscription_id
           FROM vpn_wg_peers
          WHERE node_id = ? AND wg_peer_id = ? LIMIT 1\`,
        [nodeId, wgPeerId],
      );
      const prev = prevRows[0];
      if (!prev) return { deltaRxBytes: 0, deltaTxBytes: 0, applied: false };
      const prevRx = Number(prev.latest_rx_bytes || 0);
      const prevTx = Number(prev.latest_tx_bytes || 0);
      let deltaRx = rxN - prevRx;
      let deltaTx = txN - prevTx;
      if (deltaRx < 0) deltaRx = rxN; // counter reset
      if (deltaTx < 0) deltaTx = txN;
      deltaRx = Math.max(0, deltaRx);
      deltaTx = Math.max(0, deltaTx);
      await pool.execute(
        \`UPDATE vpn_wg_peers
            SET latest_rx_bytes = ?, latest_tx_bytes = ?, latest_metrics_at = ?, updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?\`,
        [rxN, txN, at, prev.id],
      );
      if (prev.subscription_id && (deltaRx || deltaTx)) {
        const gbDelta = (deltaRx + deltaTx) / 1_000_000_000;
        await pool.execute(
          \`UPDATE subscriptions
              SET bandwidth_used_gb = bandwidth_used_gb + ?,
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE id = ?\`,
          [gbDelta, prev.subscription_id],
        );
      }
      return { id: prev.id, deltaRxBytes: deltaRx, deltaTxBytes: deltaTx, applied: true };
    },
    async listBySubscriptionId(subscriptionId) {
      const [rows] = await pool.execute(
        \`SELECT * FROM vpn_wg_peers WHERE subscription_id = ? ORDER BY id ASC\`,
        [subscriptionId],
      );
      return rows;
    },
    async listByStatusesAndSubscription(subscriptionId, statuses) {
      const placeholders = statuses.map(() => '?').join(',');
      const [rows] = await pool.execute(
        \`SELECT * FROM vpn_wg_peers
          WHERE subscription_id = ? AND status IN (\${placeholders})
          ORDER BY id ASC\`,
        [subscriptionId, ...statuses],
      );
      return rows;
    },
    async findByIdWithOwner(id) {
      const [rows] = await pool.execute(
        \`SELECT p.*, d.user_id AS device_user_id
           FROM vpn_wg_peers p
           LEFT JOIN vpn_devices d ON d.id = p.device_id
          WHERE p.id = ? LIMIT 1\`,
        [id],
      );
      return rows[0] || null;
    },
    async findByPublicKeyAndNode(publicKey, nodeId) {
      const [rows] = await pool.execute(
        \`SELECT * FROM vpn_wg_peers WHERE wg_public_key = ? AND node_id = ? LIMIT 1\`,
        [publicKey, nodeId],
      );
      return rows[0] || null;
    },
  };

  // ------------------------------------------------------------------
  // provisioningJobs extended`;
    if (src.includes(peerMarker)) {
      src = src.replace(peerMarker, peerHelpers);
      applied(1);
    } else {
      console.log('  WARN: peer marker not found, skipping peer helpers');
    }
  }

  // 1C — enqueue helpers attached to provisioningJobsExtended, BEFORE final return line
  if (!src.includes('enqueueTransientPeerJob')) {
    const returnMarker = `  return { users, plans, orders, payments, subscriptions, devices, provisioningJobs: provisioningJobsExtended, orderStatusHistory, audit, vpnNodes, nodeSecrets, vpnWgPeers };`;
    const extra = `  provisioningJobsExtended.enqueueJobsForSubPeersByStatus = async ({ subscriptionId, statuses, jobType }) => {
    const peers = await vpnWgPeers.listByStatusesAndSubscription(subscriptionId, statuses);
    const out = [];
    for (const p of peers) {
      const idem = \`\${jobType}_peer_\${p.id}_\${Date.now()}_\${Math.floor(Math.random()*1e6)}\`;
      const [res] = await pool.execute(
        \`INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, wg_peer_id_snapshot)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)\`,
        [p.user_id, subscriptionId, p.device_id, p.node_id, jobType, idem, p.wg_peer_id],
      );
      out.push(Number(res.insertId));
    }
    return out;
  };
  provisioningJobsExtended.enqueueJobForPeer = async ({ peer, jobType }) => {
    const idem = \`\${jobType}_peer_\${peer.id}_\${Date.now()}_\${Math.floor(Math.random()*1e6)}\`;
    const [res] = await pool.execute(
      \`INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, wg_peer_id_snapshot)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)\`,
      [peer.user_id, peer.subscription_id, peer.device_id, peer.node_id, jobType, idem, peer.wg_peer_id],
    );
    return { id: Number(res.insertId) };
  };
  provisioningJobsExtended.enqueueTransientPeerJob = async ({ jobType, peer, userId }) => {
    if (!['fetch_config','fetch_qrcode'].includes(jobType)) throw new Error('bad transient job type');
    const idem = \`\${jobType}_peer_\${peer.id}_\${Date.now()}_\${Math.floor(Math.random()*1e6)}\`;
    const [res] = await pool.execute(
      \`INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, wg_peer_id_snapshot)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)\`,
      [userId, peer.subscription_id, peer.device_id, peer.node_id, jobType, idem, peer.wg_peer_id],
    );
    return { id: Number(res.insertId) };
  };
  provisioningJobsExtended.waitForJobResult = async (jobId, { timeoutMs = 90000, intervalMs = 500 } = {}) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const [rows] = await pool.execute(
        \`SELECT j.id, j.status, j.completed_at, j.last_error_code, j.last_error_message,
                r.result_status, r.safe_summary, r.result_json, r.created_at AS result_created_at
           FROM provisioning_jobs j
           LEFT JOIN provisioning_job_results r ON r.job_id = j.id
             AND r.result_status IN ('succeeded','failed','dry-run')
          WHERE j.id = ?
          ORDER BY r.id DESC LIMIT 1\`,
        [jobId],
      );
      const r = rows[0];
      if (r && (r.status === 'completed' || r.status === 'failed')) return r;
      await new Promise(res => setTimeout(res, intervalMs));
    }
    throw new Error('Transient job timed out.');
  };

  ${returnMarker}`;
    if (src.includes(returnMarker)) {
      src = src.replace(returnMarker, extra);
      applied(1);
    } else {
      console.log('  WARN: return marker not found, skipping enqueue helpers');
    }
  }

  if (src !== before) write(REPOS, src);
}

// ==========================================================================
// 2. app.js
// ==========================================================================
console.log('Patching app.js...');
{
  let src = read(APP);
  const before = src;

  // 2A — Startup job_type enum widen + usage schema in heartbeat. Also widen hbSchema with perPeerUsage.
  if (!src.includes('job_type ENUM startup-widener')) {
    // Insert startup ALTER after app.set('repos', repos) line.
    const setReposMarker = `  app.set('repos', repos);
  const requireNode = createNodeAuthMiddleware({ repos, pool });`;
    const startupEnum = `  app.set('repos', repos);
  // --- job_type ENUM startup-widener (additive, idempotent-safe) ---
  // If Phase 2 production DB has 0003 applied from before fetch_config/fetch_qrcode were
  // added to the DDL, ensure this master can still enqueue those transient job types.
  (async () => {
    try {
      await pool.execute(\`ALTER TABLE provisioning_jobs
         MODIFY COLUMN job_type ENUM(
           'provision_subscription',
           'create_peer',
           'disable_peer',
           'enable_peer',
           'revoke_peer',
           'report_usage',
           'fetch_config',
           'fetch_qrcode'
         ) NOT NULL DEFAULT 'provision_subscription'\`);
    } catch (e) { /* ignore — DBA may restrict ALTER; worst-case the 2 transient types fail */ }
  })().catch(() => {});
  // --- end startup-widener ---
  const requireNode = createNodeAuthMiddleware({ repos, pool });`;
    if (src.includes(setReposMarker)) {
      src = src.replace(setReposMarker, startupEnum);
      applied(1);
    } else {
      console.log('  WARN: setRepos marker missing');
    }
  }

  // 2B — widen heartbeat schema to accept perPeerUsage (array of {publicKey, rxBytes, txBytes})
  if (!src.includes('perPeerUsage')) {
    const hbSchemaEnd = `    trafficRxBytes: z.number().int().min(0).optional().nullable(),
    trafficTxBytes: z.number().int().min(0).optional().nullable(),
  });`;
    const hbNew = `    trafficRxBytes: z.number().int().min(0).optional().nullable(),
    trafficTxBytes: z.number().int().min(0).optional().nullable(),
    perPeerUsage: z.array(z.object({
      publicKey: z.string().max(128),
      rxBytes: z.number().int().min(0),
      txBytes: z.number().int().min(0),
    })).max(5000).optional().nullable(),
  });`;
    if (src.includes(hbSchemaEnd)) {
      src = src.replace(hbSchemaEnd, hbNew);
      applied(1);
    }
  }

  // 2C — Heartbeat endpoint: after vpnNodes.updateHeartbeat, apply perPeerUsage deltas
  if (!src.includes('patch.perPeerUsage')) {
    const updHb = `      const updated = await repos.vpnNodes.updateHeartbeat(req.node.id, parsed.data);
      // Optional: let master steer lease duration per node`;
    const updHbNew = `      const updated = await repos.vpnNodes.updateHeartbeat(req.node.id, parsed.data);
      // Apply per-peer usage deltas (counter-reset safe). Best-effort, never block heartbeat.
      if (Array.isArray(parsed.data.perPeerUsage) && parsed.data.perPeerUsage.length) {
        (async () => {
          for (const entry of parsed.data.perPeerUsage.slice(0, 5000)) {
            try {
              if (!entry || !entry.publicKey) continue;
              const peer = await repos.vpnWgPeers.findByPublicKeyAndNode(entry.publicKey, req.node.id);
              if (peer) {
                await repos.vpnWgPeers.recordMetricsWithDelta(req.node.id, peer.wg_peer_id, {
                  rxBytes: entry.rxBytes,
                  txBytes: entry.txBytes,
                });
              }
            } catch (_) { /* swallow per-row errors */ }
          }
        })().catch(() => {});
      }
      // Optional: let master steer lease duration per node`;
    if (src.includes(updHb)) {
      src = src.replace(updHb, updHbNew);
      applied(1);
    }
  }

  // 2D — PUT /api/devices/:id (rename) + POST /api/devices/:id/revoke + GET /api/customer/usage
  //      + GET /api/customer/config/:peerId + GET /api/customer/qrcode/:peerId
  //      + sweep endpoints + approve renewal branch
  if (!src.includes('PUT /api/devices/:id — rename')) {
    // Insert BEFORE line "// --- Admin API ---"
    const marker = `  // --- Admin API ---`;
    const newRoutes = `  // --- Customer: device rename + revoke + VPN config delivery + usage ---
  app.put('/api/devices/:id', requireAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid device id.' });
      const newName = req.body?.deviceName;
      const renamed = await repos.devices.rename(id, req.user.id, newName);
      if (!renamed) return res.status(404).json({ error: 'Device not found.' });
      await repos.audit.record('DEVICE_RENAMED', { actorUserId: req.user.id, metadata: { deviceId: id, newName: String(newName||'').slice(0,128) } });
      res.json(renamed);
    } catch (err) {
      res.status(500).json({ error: 'Failed to rename device.' });
    }
  });

  app.post('/api/devices/:id/revoke', requireAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid device id.' });
      const dev = await repos.devices.findById(id);
      if (!dev || String(dev.user_id) !== String(req.user.id)) return res.status(404).json({ error: 'Device not found.' });
      const revoked = await repos.devices.revoke(id, req.user.id);
      // If peer row exists, enqueue a revoke_peer job so node agent actually deletes the peer on wg-easy.
      try {
        const [peerRows] = await pool.execute(\`SELECT * FROM vpn_wg_peers WHERE device_id = ? LIMIT 1\`, [id]);
        const peer = peerRows[0];
        if (peer && peer.status !== 'revoked' && peer.wg_peer_id) {
          await repos.vpnWgPeers.setStatus(peer.id, 'revoked');
          await repos.provisioningJobs.enqueueJobForPeer({ peer, jobType: 'revoke_peer' });
        }
      } catch (_) { /* best effort */ }
      await repos.audit.record('DEVICE_REVOKED', { actorUserId: req.user.id, metadata: { deviceId: id } });
      res.json(revoked);
    } catch (err) {
      res.status(500).json({ error: 'Failed to revoke device.' });
    }
  });

  // Authenticated owner-only usage breakdown: per-device + subscription total.
  app.get('/api/customer/usage', requireAuth, async (req, res) => {
    try {
      const sub = await repos.subscriptions.findActiveByUserId(req.user.id);
      if (!sub) return res.json({ subscription: null, devices: [], totalUsedGb: 0, totalLimitGb: 0 });
      const peers = await repos.vpnWgPeers.listBySubscriptionId(sub.id);
      // Sum per subscription (master authoritative)
      const subUsed = Number(sub.bandwidth_used_gb || 0);
      const subLimit = Number(sub.bandwidth_limit_gb || 0);
      // Device-level breakdown
      const deviceMap = new Map();
      for (const p of peers) {
        if (!p.device_id) continue;
        const prior = deviceMap.get(p.device_id) || { deviceId: p.device_id, rxBytes: 0, txBytes: 0, peers: 0 };
        prior.rxBytes += Number(p.latest_rx_bytes || 0);
        prior.txBytes += Number(p.latest_tx_bytes || 0);
        prior.peers += 1;
        deviceMap.set(p.device_id, prior);
      }
      const devices = await repos.devices.listByUser(req.user.id);
      const deviceUsage = devices.map((d) => {
        const u = deviceMap.get(d.id) || { rxBytes: 0, txBytes: 0, peers: 0 };
        const usedGb = (u.rxBytes + u.txBytes) / 1_000_000_000;
        return {
          deviceId: d.id,
          deviceName: d.device_name,
          platform: d.platform,
          status: d.status,
          peerStatus: d.peerStatus || d.peer_status || null,
          nodeCode: d.nodeCode || d.node_code || null,
          nodeCountry: d.nodeCountry || d.node_country || null,
          usedGb: Math.round(usedGb * 1000) / 1000,
          latestMetricsAt: d.latestMetricsAt || d.latest_metrics_at || null,
        };
      });
      res.set('Cache-Control', 'no-store');
      res.json({
        subscription: {
          id: sub.id,
          status: sub.status,
          planName: sub.plan_name,
          planCode: sub.plan_code,
          expiresAt: sub.expires_at,
          totalUsedGb: Math.round(subUsed * 1000) / 1000,
          totalLimitGb: subLimit,
          remainingGb: Math.max(0, Math.round((subLimit - subUsed) * 1000) / 1000),
        },
        devices: deviceUsage,
      });
    } catch (err) {
      res.status(500).json({ error: 'Failed to load usage.' });
    }
  });

  // Owner-only VPN config delivery. Creates a transient fetch_config job
  // pinned to the node that owns this peer, waits for the node agent to
  // claim + respond, returns the config text. Scrubs stored result after
  // delivery.
  async function deliverTransientPayload(req, res, jobType, extractor) {
    try {
      const peerId = Number(req.params.peerId);
      if (!Number.isFinite(peerId) || peerId <= 0) return res.status(400).json({ error: 'Invalid peer id.' });
      const peer = await repos.vpnWgPeers.findByIdWithOwner(peerId);
      if (!peer) return res.status(404).json({ error: 'Peer not found.' });
      // IDOR: owner only
      if (String(peer.device_user_id ?? peer.user_id) !== String(req.user.id)) return res.status(404).json({ error: 'Peer not found.' });
      if (!peer.wg_peer_id || !peer.node_id) return res.status(400).json({ error: 'Peer not provisioned yet.' });
      if (peer.status === 'revoked') return res.status(410).json({ error: 'Peer revoked.' });
      const transient = await repos.provisioningJobs.enqueueTransientPeerJob({ jobType, peer, userId: req.user.id });
      // Poll up to ~90s
      const deadline = Date.now() + 90000;
      let finalRow = null;
      while (Date.now() < deadline) {
        const [rows] = await pool.execute(
          \`SELECT j.id, j.status, j.completed_at, j.last_error_code, j.last_error_message,
                  r.id AS r_id, r.result_status, r.safe_summary, r.result_json, r.created_at AS rc_at
             FROM provisioning_jobs j
             LEFT JOIN provisioning_job_results r ON r.job_id = j.id
               AND r.result_status IN ('succeeded','failed','dry-run')
            WHERE j.id = ?
            ORDER BY r.id DESC LIMIT 1\`,
          [transient.id],
        );
        const row = rows[0];
        if (row && (row.status === 'completed' || row.status === 'failed')) { finalRow = row; break; }
        await new Promise(r => setTimeout(r, 500));
      }
      if (!finalRow) return res.status(504).json({ error: 'Node not responding. Try again later.' });
      if (finalRow.status === 'failed') return res.status(502).json({ error: 'Node failed to retrieve config.', code: finalRow.last_error_code });
      let payload = null;
      try { payload = finalRow.result_json ? (typeof finalRow.result_json === 'string' ? JSON.parse(finalRow.result_json) : finalRow.result_json) : null; } catch (_) { payload = null; }
      const out = extractor(payload || {});
      // Scrub stored result_json so plaintext config is never retained beyond delivery
      try { if (finalRow.r_id) await pool.execute(\`UPDATE provisioning_job_results SET result_json = NULL WHERE id = ?\`, [finalRow.r_id]); } catch (_) {}
      return out;
    } catch (err) {
      console.error('transient payload error', err && err.message);
      if (!res.headersSent) res.status(500).json({ error: 'Delivery failed.' });
    }
  }

  app.get('/api/customer/config/:peerId', requireAuth, async (req, res) => {
    await deliverTransientPayload(req, res, 'fetch_config', (payload) => {
      const configText = payload?.config || payload?.configText || '';
      if (!configText || !/\\[Interface\\]/i.test(String(configText))) {
        if (!res.headersSent) return res.status(502).json({ error: 'Config unavailable from node.' });
        return;
      }
      res.set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': 'attachment; filename="stea-vpn.conf"',
        'Cache-Control': 'no-store, no-cache',
      });
      if (!res.headersSent) res.send(String(configText));
    });
  });

  app.get('/api/customer/qrcode/:peerId', requireAuth, async (req, res) => {
    await deliverTransientPayload(req, res, 'fetch_qrcode', (payload) => {
      const qr = payload?.qr || payload?.qrSvg || '';
      if (!qr || String(qr).trim().length < 20) {
        if (!res.headersSent) return res.status(502).json({ error: 'QR unavailable from node.' });
        return;
      }
      res.set({
        'Content-Type': 'image/svg+xml',
        'Cache-Control': 'no-store, no-cache',
      });
      if (!res.headersSent) res.send(String(qr));
    });
  });

  // --- Admin API ---`;
    if (src.includes(marker)) {
      src = src.replace(marker, newRoutes);
      applied(1);
    } else {
      console.log('  WARN: admin-api marker not found');
    }
  }

  // 2E — Sweep endpoints + renewal in order approve
  if (!src.includes('sweep-bandwidth')) {
    // Insert sweep endpoints after admin/provisioning route, before app.use error handler
    const sweepMarker = `  app.use((err, _req, res, _next) => {
    console.error('Master API request failed', { name: err.name, code: err.code || undefined });
    res.status(500).json({ error: 'Request failed.' });
  });`;
    const sweep = `  // --- Internal admin sweep endpoints (bandwidth + expiry) ---
  app.post('/api/internal/sweep-bandwidth', requireAdmin, async (_req, res) => {
    try {
      const candidates = await repos.subscriptions.listExhaustedCandidates();
      const actions = [];
      for (const s of candidates) {
        try {
          await repos.subscriptions.setStatus(s.id, 'exhausted');
          const jobIds = await repos.provisioningJobs.enqueueJobsForSubPeersByStatus({
            subscriptionId: s.id, statuses: ['active'], jobType: 'disable_peer',
          });
          // Flip peer rows to disabled as well (node agent will do actual wg-easy disable)
          await pool.execute(
            \`UPDATE vpn_wg_peers SET status = 'disabled', disabled_at = CURRENT_TIMESTAMP(6), updated_at = CURRENT_TIMESTAMP(6)
              WHERE subscription_id = ? AND status = 'active'\`,
            [s.id],
          );
          actions.push({ subscriptionId: s.id, userId: s.user_id, jobs: jobIds.length });
        } catch (e) { actions.push({ subscriptionId: s.id, error: e.message }); }
      }
      res.json({ ok: true, scanned: candidates.length, actions });
    } catch (err) {
      res.status(500).json({ error: 'Sweep failed.' });
    }
  });

  app.post('/api/internal/sweep-expiry', requireAdmin, async (_req, res) => {
    try {
      const candidates = await repos.subscriptions.listExpiredCandidates();
      const actions = [];
      for (const s of candidates) {
        try {
          await repos.subscriptions.setStatus(s.id, 'expired');
          const jobIds = await repos.provisioningJobs.enqueueJobsForSubPeersByStatus({
            subscriptionId: s.id, statuses: ['active','disabled','exhausted'], jobType: 'disable_peer',
          });
          await pool.execute(
            \`UPDATE vpn_wg_peers SET status = 'disabled', disabled_at = CURRENT_TIMESTAMP(6), updated_at = CURRENT_TIMESTAMP(6)
              WHERE subscription_id = ? AND status IN ('active','disabled','exhausted')\`,
            [s.id],
          );
          actions.push({ subscriptionId: s.id, userId: s.user_id, jobs: jobIds.length });
        } catch (e) { actions.push({ subscriptionId: s.id, error: e.message }); }
      }
      res.json({ ok: true, scanned: candidates.length, actions });
    } catch (err) {
      res.status(500).json({ error: 'Expiry sweep failed.' });
    }
  });

  app.use((err, _req, res, _next) => {
    console.error('Master API request failed', { name: err.name, code: err.code || undefined });
    res.status(500).json({ error: 'Request failed.' });
  });`;
    if (src.includes(sweepMarker)) {
      src = src.replace(sweepMarker, sweep);
      applied(1);
    } else {
      console.log('  WARN: sweep marker not found');
    }
  }

  // 2F — Renewal support in order approve
  if (!src.includes('// Renewal path: extend existing subscription if user has one for same plan')) {
    // Replace subscription INSERT block in approve handler with branch: existing sub => renewal path
    const createSubBlock = `      // Create subscription
      const [subRes] = await conn.execute(
        \`INSERT INTO subscriptions (user_id, plan_id, order_id, status, bandwidth_limit_gb, bandwidth_used_gb, billing_period, starts_at, expires_at, activated_at)
         VALUES (?, ?, ?, 'active', ?, 0, ?, ?, ?, CURRENT_TIMESTAMP(6))\`,
        [order.user_id, order.plan_id, order.id, plan.bandwidth_limit_gb, order.billing_period, now, expiresAt]
      );
      const subscriptionId = subRes.insertId;`;
    const renewalBlock = `      // Renewal path: extend existing subscription if user has one for same plan
      const [[existingSub]] = await conn.execute(
        \`SELECT * FROM subscriptions WHERE user_id = ? AND plan_id = ? ORDER BY id DESC LIMIT 1\`,
        [order.user_id, order.plan_id],
      );
      let subscriptionId;
      let renewal = false;
      if (existingSub && (existingSub.status === 'expired' || existingSub.status === 'exhausted' || existingSub.status === 'active')) {
        renewal = true;
        subscriptionId = existingSub.id;
        await conn.execute(
          \`UPDATE subscriptions
              SET status = 'active',
                  order_id = ?,
                  bandwidth_limit_gb = ?,
                  bandwidth_used_gb = 0,
                  billing_period = ?,
                  expires_at = ?,
                  activated_at = COALESCE(activated_at, CURRENT_TIMESTAMP(6)),
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE id = ?\`,
          [order.id, plan.bandwidth_limit_gb, order.billing_period, expiresAt, existingSub.id],
        );
        // Re-enable disabled peers on this subscription
        const [peerRows] = await conn.execute(
          \`SELECT * FROM vpn_wg_peers WHERE subscription_id = ? AND status IN ('disabled','exhausted','expired')\`,
          [existingSub.id],
        );
        for (const peer of peerRows) {
          await conn.execute(
            \`UPDATE vpn_wg_peers SET status = 'active', disabled_at = NULL, revoked_at = NULL, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?\`,
            [peer.id],
          );
          const idemE = \`enable_peer_\${peer.id}_\${Date.now()}_\${Math.floor(Math.random()*1e6)}\`;
          await conn.execute(
            \`INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, wg_peer_id_snapshot)
             VALUES (?, ?, ?, ?, 'enable_peer', 'pending', ?, ?)\`,
            [peer.user_id, existingSub.id, peer.device_id, peer.node_id, idemE, peer.wg_peer_id],
          );
        }
      } else {
        // Create subscription (new customer or new distinct subscription)
        const [subRes] = await conn.execute(
          \`INSERT INTO subscriptions (user_id, plan_id, order_id, status, bandwidth_limit_gb, bandwidth_used_gb, billing_period, starts_at, expires_at, activated_at)
           VALUES (?, ?, ?, 'active', ?, 0, ?, ?, ?, CURRENT_TIMESTAMP(6))\`,
          [order.user_id, order.plan_id, order.id, plan.bandwidth_limit_gb, order.billing_period, now, expiresAt]
        );
        subscriptionId = subRes.insertId;
      }`;
    if (src.includes(createSubBlock)) {
      src = src.replace(createSubBlock, renewalBlock);
      applied(1);
    } else {
      console.log('  WARN: create-sub-in-approve marker missing');
    }
  }

  if (src !== before) write(APP, src);
}

// ==========================================================================
// 3. node-agent/index.js: add fetch_config + fetch_qrcode job types + send
//    perPeer usage (public key, rx/tx bytes) in heartbeat so Master can
//    match against vpn_wg_peers.wg_public_key.
// ==========================================================================
console.log('Patching node-agent/index.js...');
{
  let src = read(AGENT);
  const before = src;

  // 3A — executeJob switch: add fetch_config + fetch_qrcode cases
  if (!src.includes('case \'fetch_config\':')) {
    const marker = `    case 'report_usage': {
      const usage = await adapter.getUsage();
      return {
        status: 'succeeded',
        safeSummary: \`usage configured=\${usage.configured} enabled=\${usage.enabled} rx=\${usage.totalRxBytes} tx=\${usage.totalTxBytes}\`,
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
    default:`;
    const replacement = `    case 'report_usage': {
      const usage = await adapter.getUsage();
      return {
        status: 'succeeded',
        safeSummary: \`usage configured=\${usage.configured} enabled=\${usage.enabled} rx=\${usage.totalRxBytes} tx=\${usage.totalTxBytes}\`,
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
        safeSummary: \`fetched config for peer \${pid} (content sealed)\`,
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
        safeSummary: \`fetched qrcode for peer \${pid} (content sealed)\`,
        qr: blob.qr,
        qrSha256: sha256Hex(blob.qr),
        qrBytes: Buffer.byteLength(blob.qr, 'utf8'),
      };
    }
    default:`;
    if (src.includes(marker)) {
      src = src.replace(marker, replacement);
      applied(1);
    } else {
      console.log('  WARN: agent switch report_usage marker missing');
    }
  }

  // 3B — Heartbeat payload: send perPeer (real publicKey not hash) from getUsage so Master can match.
  //      Also keep the perPeer sent over *usage* result type hashed as before.
  if (!src.includes('perPeerUsage')) {
    const marker = `  return {
    nodeCode: cfg.nodeCode,
    environment: process.env.STEA_ENV || (cfg.dryRun ? 'test' : 'production'),
    agentVersion: '0.1.0',
    wgEasyVersion: null,
    cpuPercent: h.cpuPct,
    ramPercent: h.ramPct,
    diskPercent: null,
    hostname: h.hostname,
    uptimeSec: h.uptimeSec,
    wireguardHealthy: !!wgOk,
    peerCountCurrent: usage ? usage.configured : null,
    peerEnabledCount: usage ? usage.enabled : null,
    peerConnectedCount: usage ? usage.connected : null,
    trafficRxBytes: usage ? usage.totalRxBytes : null,
    trafficTxBytes: usage ? usage.totalTxBytes : null,
  };
}`;
    const replacement = `  const perPeerUsage = usage
    ? usage.perPeer
        .filter((p) => p && p.publicKey)
        .slice(0, 5000)
        .map((p) => ({ publicKey: p.publicKey, rxBytes: p.rxBytes || 0, txBytes: p.txBytes || 0 }))
    : null;
  return {
    nodeCode: cfg.nodeCode,
    environment: process.env.STEA_ENV || (cfg.dryRun ? 'test' : 'production'),
    agentVersion: '0.1.0',
    wgEasyVersion: null,
    cpuPercent: h.cpuPct,
    ramPercent: h.ramPct,
    diskPercent: null,
    hostname: h.hostname,
    uptimeSec: h.uptimeSec,
    wireguardHealthy: !!wgOk,
    peerCountCurrent: usage ? usage.configured : null,
    peerEnabledCount: usage ? usage.enabled : null,
    peerConnectedCount: usage ? usage.connected : null,
    trafficRxBytes: usage ? usage.totalRxBytes : null,
    trafficTxBytes: usage ? usage.totalTxBytes : null,
    perPeerUsage,
  };
}`;
    if (src.includes(marker)) {
      src = src.replace(marker, replacement);
      applied(1);
    } else {
      console.log('  WARN: heartbeat payload marker missing');
    }
  }

  if (src !== before) write(AGENT, src);
}

console.log(`\\nDone. Total patches applied: ${patches}`);
process.exit(0);
