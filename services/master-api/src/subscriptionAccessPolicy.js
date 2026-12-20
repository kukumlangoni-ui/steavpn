'use strict';

/**
 * STEA VPN — Subscription access policy (pure helpers).
 *
 * These functions encode the security rules every tokenized profile
 * endpoint (/api/subscription/:token/*) must enforce. They are pure:
 * no DB, no I/O, no side effects, fully unit-testable in isolation.
 *
 * The express layer in app.js calls validateTokenShape / evaluateAccess
 * / selectPrimaryPeer / peerBelongsToSubscription and translates the
 * returned { ok, status, message } into HTTP responses. Keeping the
 * rules here means every endpoint applies identical logic and the
 * behaviour is provable from the unit tests in
 * tests/subscription-access-policy.test.js.
 */

/** Min/max length for a raw subscription profile token. */
const TOKEN_MIN_LENGTH = 32;
const TOKEN_MAX_LENGTH = 128;
/** URL-safe charset (base64url-ish, no padding) for subscription tokens. */
const TOKEN_CHARSET = /^[A-Za-z0-9_-]+$/;

/** Subscription statuses that may still consume profile URLs. */
const ACTIVE_STATUSES = new Set(['active']);

/**
 * Validate the SHA-256 pre-image token shape BEFORE hitting the DB.
 * Returns { ok: true } on success or { ok: false, status: 404, message }.
 */
function validateTokenShape(rawToken) {
  if (
    !rawToken ||
    typeof rawToken !== 'string' ||
    rawToken.length < TOKEN_MIN_LENGTH ||
    rawToken.length > TOKEN_MAX_LENGTH ||
    !TOKEN_CHARSET.test(rawToken)
  ) {
    return { ok: false, status: 404, message: 'Subscription profile not found.' };
  }
  return { ok: true };
}

/**
 * Evaluate whether a resolved (access, subscription) pair may serve
 * profile requests. 404 for missing/mismatched (no leak), 410 for
 * expired/inactive.
 */
function evaluateAccess(access, subscription) {
  if (!access || !subscription) {
    return { ok: false, status: 404, message: 'Subscription profile not found.' };
  }
  if (String(access.user_id) !== String(subscription.user_id)) {
    return { ok: false, status: 404, message: 'Subscription profile not found.' };
  }
  const status = String(subscription.status || '').toLowerCase();
  if (!ACTIVE_STATUSES.has(status)) {
    return { ok: false, status: 410, message: 'This VPN subscription is no longer active.' };
  }
  if (subscription.expires_at) {
    const expiresAt = new Date(subscription.expires_at).getTime();
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
      return { ok: false, status: 410, message: 'This VPN subscription is no longer active.' };
    }
  }
  return { ok: true, subscription };
}

/**
 * Deterministically pick the primary WireGuard peer from a list.
 * Prefers peers that are actually provisioned (have wg_peer_id and
 * node_id), then falls back to the first row. Returns null when the
 * list is empty. Used by the generic
 * /api/subscription/:token/wireguard endpoint so one subscription
 * safely resolves to one device.
 */
function selectPrimaryPeer(peers) {
  if (!Array.isArray(peers) || peers.length === 0) return null;
  return (
    peers.find((p) => p && p.wg_peer_id && p.node_id) ||
    peers[0] ||
    null
  );
}

/**
 * Multi-device ownership gate. A user holding token A (for
 * subscription 10) MUST NOT be able to ask for /wireguard/:peerId
 * where peerId belongs to subscription 11. Returns true only when
 * the peer's subscription_id matches the access token's
 * subscription_id (string compare — tolerant of numeric vs string
 * IDs across DB drivers).
 */
function peerBelongsToSubscription(peer, access) {
  if (!peer || !access) return false;
  return (
    peer.subscription_id !== undefined &&
    access.subscription_id !== undefined &&
    String(peer.subscription_id) === String(access.subscription_id)
  );
}

module.exports = {
  TOKEN_MIN_LENGTH,
  TOKEN_MAX_LENGTH,
  TOKEN_CHARSET,
  ACTIVE_STATUSES,
  validateTokenShape,
  evaluateAccess,
  selectPrimaryPeer,
  peerBelongsToSubscription,
};
