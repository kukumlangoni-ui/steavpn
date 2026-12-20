/**
 * Multi-Server WireGuard — canonical server eligibility, recommendation,
 * and profile-naming helpers.
 *
 * PURE MODULE: no database, no closures, no network. Every function takes
 * already-resolved inputs (node rows, runtime state map, settings object)
 * so the logic is fully unit-testable without a running stack.
 *
 * This is the SINGLE source of truth for "is this node eligible to receive
 * customer profiles" and "which server should we recommend". It mirrors the
 * hardening already present in selectProvisioningNode() but exposes it as a
 * reusable, customer-facing predicate so server-health logic is never
 * duplicated again.
 *
 * Safety rules enforced here (Phase 2):
 *   - node.status === 'active'            (not maintenance/offline/disabled)
 *   - heartbeat fresh => online           (not degraded/offline)
 *   - wireguardHealthy === true           (VPN engine actually works)
 *   - executionMode === 'live'            (not SAFE/dry-run)
 *   - provisioningEnabled === true        (admin hasn't paused new profiles)
 *   - capacity available                  (current < effective capacity)
 *
 * Recommendation (Phase 3) uses REAL signals only — health, capacity,
 * utilization, heartbeat freshness — plus an OPTIONAL soft geographic
 * preference. It NEVER fabricates latency. "Recommended now" is the truthful
 * label; "Fastest server" is never used unless real latency is measured.
 */

'use strict';

// Default geographic preference is intentionally EMPTY.
//
// Geographic preference is OPTIONAL. The recommendation engine must NOT
// silently favor SG / KR / JP / US for every global customer.
//
// A caller (admin tool, future China-oriented helper, custom customer
// override) may pass regionPreference explicitly if a trusted source
// exists. We keep a well-known optional constant below that can be
// imported and passed by callers who actually want the China-oriented
// preference. Public catalog routes pass `{}` / omit the field → zero
// geographic bias is the default.
const DEFAULT_REGION_PREFERENCE = Object.freeze([]);

// Optional geographic preference for future China-oriented flows. Exporters
// or API wrappers that want a soft bias toward SG/KR/JP/US may import and
// explicitly pass this as options.regionPreference. It is NEVER applied
// automatically by this module's own scoring functions.
const CHINA_REGION_PREFERENCE = Object.freeze([
  'SG', 'SG-01',
  'KR', 'KR-01', 'KOREA',
  'JP', 'JP-01', 'TOKYO', 'TOKYO-01',
  'US', 'US-01', 'USA', 'USA-01',
]);

/**
 * Resolve a node's online state from heartbeat age.
 * Mirrors app.js nodeHealth() but pure / testable.
 */
function computeOnlineState(node, settings) {
  if (!node) return 'offline';
  const status = node.status ?? node.status_enum;
  if (status && status !== 'active') return 'offline';
  const lastRaw = node.last_heartbeat_at ?? node.lastHeartbeatAt;
  if (!lastRaw) return 'offline';
  const last = new Date(lastRaw).getTime();
  if (!Number.isFinite(last)) return 'offline';
  const ageSeconds = Math.max(0, (Date.now() - last) / 1000);
  const onlineSec = Number(settings?.heartbeat_online_seconds) || 0;
  const offlineSec = Number(settings?.heartbeat_offline_seconds) || 0;
  if (onlineSec && ageSeconds <= onlineSec) return 'online';
  if (offlineSec && ageSeconds <= offlineSec) return 'degraded';
  return offlineSec ? 'offline' : (ageSeconds <= 60 ? 'online' : 'offline');
}

/**
 * Compute the full, resolved health state for a node from its DB row + the
 * in-memory runtime state (heartbeat payload) + VPN settings.
 *
 * Returns a plain object with primitive fields only — safe to log and to
 * project into API responses (no secrets, no private keys).
 */
function computeNodeHealthState(node, runtimeState, settings) {
  const runtime = runtimeState || {};
  const onlineState = computeOnlineState(node, settings);

  const wireguardHealthy =
    runtime.wireguardHealthy ??
    node.wireguardHealthy ??
    node.wireguard_healthy ??
    null;

  const executionMode =
    runtime.executionMode ??
    node.executionMode ??
    node.execution_mode ??
    null;

  const provisioningEnabledRaw =
    node.provisioningEnabled ??
    node.provisioning_enabled ??
    true;
  const provisioningEnabled =
    provisioningEnabledRaw !== false &&
    provisioningEnabledRaw !== 0 &&
    provisioningEnabledRaw !== '0';

  const nodeStatus = node.status ?? node.status_enum;
  const maintenance = !!(nodeStatus && nodeStatus !== 'active');

  const reportedCapacity = Number(node.peerCapacity ?? node.peer_capacity ?? 0);
  const adminCapacity = Number(node.peerCapacityAdmin ?? node.peer_capacity_admin ?? 0);
  const effectiveCapacity = adminCapacity > 0
    ? (reportedCapacity > 0 ? Math.min(reportedCapacity, adminCapacity) : adminCapacity)
    : reportedCapacity;

  // CAPACITY SEMANTICS (Phase D — hardened):
  //   - capacityConfigured: true iff either peer_capacity OR peer_capacity_admin
  //     is set to a positive finite number. When false, the node is running
  //     with UNKNOWN / unconfigured capacity — we MUST NOT fabricate a
  //     utilization percentage.
  //   - effectiveCapacity: numeric upper bound (min of reported + admin when
  //     both are present). Equals 0 when capacity is unknown.
  //   - utilizationPct: only computed when capacityConfigured === true, else
  //     null (never 0, never a "fallback 50%") — so frontend never shows a
  //     fake usage bar for nodes the operator hasn't sized.
  //   - capacityAvailable:
  //       * CONFIGURED → current < effectiveCapacity (strictly less; full = full)
  //       * UNKNOWN    → true (do not block provisioning on nodes the admin
  //                      hasn't explicitly sized yet — preserves the current
  //                      production permissive behavior).
  //     Unknown capacity is therefore "permissive no-data", NOT "measured
  //     100% free". Consumers should check capacityConfigured before showing
  //     headroom/numbers to users.
  const capacityConfigured = Number.isFinite(effectiveCapacity) && effectiveCapacity > 0;

  const current = Number(
    runtime.peerCountCurrent ??
    node.peerCountCurrent ??
    node.peer_count_current ?? 0
  );

  const utilizationPct = capacityConfigured
    ? Math.min(100, Math.round((current / effectiveCapacity) * 100))
    : null;

  const capacityAvailable = capacityConfigured
    ? current < effectiveCapacity
    : true; // no capacity configured => never block on capacity (permissive)

  const lastRaw = node.last_heartbeat_at ?? node.lastHeartbeatAt;
  const lastMs = lastRaw ? new Date(lastRaw).getTime() : 0;
  const heartbeatAgeSeconds = lastMs && Number.isFinite(lastMs)
    ? Math.max(0, (Date.now() - lastMs) / 1000)
    : null;

  return {
    onlineState,
    wireguardHealthy,
    executionMode,
    provisioningEnabled,
    maintenance,
    peerCountCurrent: current,
    effectiveCapacity,
    capacityConfigured,
    utilizationPct,
    capacityAvailable,
    heartbeatAgeSeconds,
  };
}

/**
 * THE canonical Phase 2 predicate.
 *
 * A node may receive NEW customer profiles only when every hardening gate
 * passes. This is the single function that customer-facing and admin
 * provisioning paths must consult before creating a peer.
 */
function isNodeEligibleForCustomers(health) {
  if (!health) return false;
  if (health.onlineState !== 'online') return false;
  if (health.wireguardHealthy !== true) return false;
  if (health.executionMode !== 'live') return false;
  if (health.provisioningEnabled !== true) return false;
  if (health.maintenance) return false;
  if (health.capacityAvailable !== true) return false;
  return true;
}

/**
 * Evaluate one node: produce the health state, eligibility flag, and the
 * list of human-readable reasons why it is (or isn't) eligible.
 */
function evaluateVpnNode(node, runtimeState, settings) {
  const runtime = runtimeState || {};
  const health = computeNodeHealthState(node, runtime, settings);
  const reasons = [];

  if (health.onlineState !== 'online') {
    reasons.push(`heartbeat_${health.onlineState}`);
  }
  if (health.wireguardHealthy !== true) {
    reasons.push(health.wireguardHealthy === false ? 'wireguard_unhealthy' : 'wireguard_unknown');
  }
  if (health.executionMode !== 'live') {
    reasons.push(health.executionMode ? `execution_${health.executionMode}` : 'execution_unknown');
  }
  if (health.provisioningEnabled !== true) {
    reasons.push('provisioning_disabled');
  }
  if (health.maintenance) {
    reasons.push('maintenance');
  }
  if (health.capacityAvailable !== true) {
    reasons.push('capacity_full');
  }

  return {
    node,
    health,
    eligible: isNodeEligibleForCustomers(health),
    reasons,
  };
}

/**
 * Evaluate a list of nodes and return only the eligible ones.
 */
function getEligibleVpnNodes(nodes, runtimeStateMap, settings) {
  const map = runtimeStateMap || new Map();
  return (nodes || [])
    .map((node) => evaluateVpnNode(node, map.get(Number(node.id)) || {}, settings))
    .filter((e) => e.eligible);
}

/**
 * Deterministic recommendation score using REAL signals only.
 *
 * Higher = more recommended. Returns -Infinity for ineligible nodes so they
 * can never outrank an eligible one.
 *
 * Signals (all real, no fabricated latency, no global geographic bias):
 *   1. eligibility            — hard floor (ineligible = -Infinity)
 *   2. available capacity     — more headroom is better (capped)
 *   3. utilization            — lower is better
 *   4. heartbeat freshness    — fresher is better
 *   5. region preference      — soft tie-breaker bump ONLY when the caller
 *                               explicitly provides options.regionPreference
 *                               (array). If omitted, no geographic signal is
 *                               applied. The bump is intentionally small
 *                               (+5) so capacity/health still dominate —
 *                               and +5 can never make an INELIGIBLE node
 *                               win because ineligible nodes score -Infinity
 *                               at the top of this function.
 */
function recommendationScore(evaluated, options) {
  const opts = options || {};
  if (!evaluated || !evaluated.eligible) return -Infinity;
  const h = evaluated.health;

  // Geographic preference: OPTIONAL.
  // Only applied if the caller explicitly passes opts.regionPreference as a
  // non-empty array. DEFAULT_REGION_PREFERENCE is an empty frozen array and
  // therefore produces ZERO bias when no explicit preference is supplied.
  // This matches spec Phase C: "With no explicit preference passed,
  // recommendation uses eligibility + capacity + utilization + heartbeat
  // freshness ONLY."
  const regionPreferenceExplicit = Array.isArray(opts.regionPreference)
    ? opts.regionPreference
    : null;

  let score = 0;

  if (h.capacityConfigured && h.effectiveCapacity > 0) {
    // Operator has sized this node — use real headroom + utilization.
    const headroom = Math.max(0, h.effectiveCapacity - h.peerCountCurrent);
    // Headroom contributes 0..100.
    score += Math.min(100, headroom);
    // Utilization complement contributes 0..50 (subtle, so headroom dominates).
    if (h.utilizationPct != null) {
      score += (100 - h.utilizationPct) / 2;
    }
  } else {
    // Unknown/unconfigured capacity — neutral midpoint (instead of fabricating
    // measurements). Enough to not severely punish unconfigured nodes vs the
    // real-signal ones, but not an advantage either.
    score += 50;
  }

  // Heartbeat freshness: 0..10 contribution (fresher = higher).
  if (h.heartbeatAgeSeconds != null) {
    const freshness = Math.max(0, 60 - h.heartbeatAgeSeconds);
    score += freshness / 6;
  }

  // Soft +5 geographic tie-breaker bump. Applied only when the caller
  // explicitly supplied options.regionPreference. DEFAULT_REGION_PREFERENCE
  // (empty frozen array) is never consulted, so public catalog calls with
  // empty opts get zero regional bias.
  if (regionPreferenceExplicit && regionPreferenceExplicit.length > 0) {
    const code = String(evaluated.node.code || '').toUpperCase();
    if (regionPreferenceExplicit.some((p) => String(p).toUpperCase() === code)) {
      score += 5;
    }
  }

  return score;
}

/**
 * Pick the single recommended node from a list of evaluations.
 *
 * Returns { node, evaluated, reason } or null if none eligible.
 * Deterministic: ties broken by node code then id so ordering is stable.
 */
function recommendNode(eligibleEvaluations, options) {
  const opts = options || {};
  const ranked = (eligibleEvaluations || [])
    .filter((e) => e && e.eligible)
    .map((e) => ({ e, score: recommendationScore(e, opts) }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const ca = String(a.e.node.code || '');
      const cb = String(b.e.node.code || '');
      if (ca !== cb) return ca < cb ? -1 : 1;
      return Number(a.e.node.id || 0) - Number(b.e.node.id || 0);
    });

  if (!ranked.length) return null;
  const top = ranked[0];
  return {
    node: top.e.node,
    evaluated: top.e,
    reason: 'recommended_now',
  };
}

// ── Profile naming (Phase 7) ──────────────────────────────────────────────

/**
 * Human-friendly display name shown in the dashboard UI.
 * Example: "Singapore 01", "Japan 01", "USA 01".
 */
function formatProfileDisplayName(node) {
  if (!node) return 'STEA VPN';
  const rawName = String(node.name || '').trim();
  let display = rawName.replace(/^STEA\s+/i, '').trim();
  if (!display) {
    const country = String(node.country || 'STEA').trim();
    const code = String(node.code || '').trim();
    const suffix = code.split('-').filter(Boolean).pop() || '';
    display = suffix ? `${country} ${suffix}` : country;
  }
  return display;
}

/** WireGuard tunnel name (no spaces). Example: "STEA-Singapore-01" */
function formatProfileTunnelName(node) {
  const display = formatProfileDisplayName(node);
  return `STEA-${display.replace(/\s+/g, '-')}`;
}

/** Config download filename. Example: "STEA-VPN-Singapore-01.conf" */
function formatConfigFilename(node) {
  const display = formatProfileDisplayName(node);
  return `STEA-VPN-${display.replace(/\s+/g, '-')}.conf`;
}

/** UI tunnel name with brand em-dash. Example: "STEA — Singapore 01" */
function formatProfileUiName(node) {
  const display = formatProfileDisplayName(node);
  return `STEA — ${display}`;
}

// ── Safe field projection (Phase 2/4) ─────────────────────────────────────

const NODE_SECRET_FIELDS = new Set([
  'secret_version', 'token_hash', 'token_prefix', 'node_secret',
  'wg_password', 'wgPassword', 'private_key', 'privateKey',
  'metadata_json', 'metadataJson', 'internal_credentials',
]);

/**
 * Project only SAFE customer-facing fields from a node + its health state.
 * NEVER exposes secrets, tokens, private keys, hostnames, or credentials.
 */
function safeNodeFields(node, health) {
  if (!node) return null;
  return {
    id: node.id,
    code: node.code,
    name: formatProfileDisplayName(node),
    country: node.country || null,
    city: node.city || null,
    region: node.region || null,
    onlineState: health ? health.onlineState : 'offline',
    wireguardHealthy: health && health.wireguardHealthy === true,
    provisioningEnabled: health && health.provisioningEnabled === true,
    executionMode: health ? (health.executionMode || null) : null,
    maintenance: !!(health && health.maintenance),
    utilizationPct: health ? (health.utilizationPct == null ? null : health.utilizationPct) : null,
    capacityAvailable: !!(health && health.capacityAvailable),
  };
}

/**
 * Classify a peer's status into a customer-facing profileStatus label.
 */
function classifyProfileStatus(peer) {
  if (!peer) return 'not_created';
  const s = String(peer.status || '');
  if (s === 'active' || s === 'disabled') return 'ready';
  if (s === 'pending') return 'pending';
  if (s === 'failed') return 'failed';
  if (s === 'revoked') return 'revoked';
  return 'not_created';
}

/**
 * Customer-facing catalog status label for a server.
 */
function classifyServerStatus(opts) {
  const eligible = opts && opts.eligible;
  const profileStatus = opts && opts.profileStatus;
  if (eligible) return 'available';
  if (profileStatus === 'ready' || profileStatus === 'pending') return 'degraded';
  return 'unavailable';
}

module.exports = {
  DEFAULT_REGION_PREFERENCE,
  CHINA_REGION_PREFERENCE,
  computeOnlineState,
  computeNodeHealthState,
  isNodeEligibleForCustomers,
  evaluateVpnNode,
  getEligibleVpnNodes,
  recommendationScore,
  recommendNode,
  formatProfileDisplayName,
  formatProfileTunnelName,
  formatConfigFilename,
  formatProfileUiName,
  safeNodeFields,
  classifyProfileStatus,
  classifyServerStatus,
  NODE_SECRET_FIELDS,
};
