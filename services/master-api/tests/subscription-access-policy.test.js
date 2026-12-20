'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  TOKEN_MIN_LENGTH,
  TOKEN_MAX_LENGTH,
  validateTokenShape,
  evaluateAccess,
  selectPrimaryPeer,
  peerBelongsToSubscription,
} = require('../src/subscriptionAccessPolicy');

// ---------------------------------------------------------------------------
// validateTokenShape
// ---------------------------------------------------------------------------

function makeToken(len) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[i % alphabet.length];
  return out;
}

test('validateTokenShape accepts a well-formed base64url-ish token', () => {
  const t = makeToken(TOKEN_MIN_LENGTH);
  const r = validateTokenShape(t);
  assert.equal(r.ok, true);
});

test('validateTokenShape rejects tokens shorter than the minimum length (404)', () => {
  const r = validateTokenShape('short');
  assert.equal(r.ok, false);
  assert.equal(r.status, 404);
});

test('validateTokenShape rejects tokens longer than the maximum length (404)', () => {
  const r = validateTokenShape(makeToken(TOKEN_MAX_LENGTH + 1));
  assert.equal(r.ok, false);
  assert.equal(r.status, 404);
});

test('validateTokenShape rejects tokens with disallowed characters (404)', () => {
  // Has a space and a slash — must be rejected before any DB lookup.
  const r = validateTokenShape('a'.repeat(TOKEN_MIN_LENGTH) + ' /;');
  assert.equal(r.ok, false);
  assert.equal(r.status, 404);
});

test('validateTokenShape rejects empty / null / undefined / non-string (404)', () => {
  for (const v of ['', null, undefined, 0, {}, [], true]) {
    const r = validateTokenShape(v);
    assert.equal(r.ok, false, 'expected ' + JSON.stringify(v) + ' to be rejected');
    assert.equal(r.status, 404);
  }
});

test('validateTokenShape never returns 410 for a shape failure (no information leak)', () => {
  for (const v of ['', null, 'short', 'has spaces', makeToken(TOKEN_MAX_LENGTH + 5)]) {
    const r = validateTokenShape(v);
    assert.equal(r.status, 404);
  }
});

// ---------------------------------------------------------------------------
// evaluateAccess
// ---------------------------------------------------------------------------

const NOW = Date.now();
const FUTURE = new Date(NOW + 30 * 24 * 60 * 60 * 1000).toISOString();
const PAST = new Date(NOW - 24 * 60 * 60 * 1000).toISOString();

function mkAccess(overrides = {}) {
  return Object.assign({ user_id: 10, subscription_id: 100 }, overrides);
}

function mkSubscription(overrides = {}) {
  return Object.assign(
    { user_id: 10, status: 'active', expires_at: FUTURE },
    overrides,
  );
}

test('evaluateAccess allows an active subscription that has not expired', () => {
  const r = evaluateAccess(mkAccess(), mkSubscription());
  assert.equal(r.ok, true);
  assert.equal(r.subscription.status, 'active');
});

test('evaluateAccess blocks an exhausted subscription from credential delivery', () => {
  const r = evaluateAccess(mkAccess(), mkSubscription({ status: 'exhausted' }));
  assert.equal(r.ok, false);
  assert.equal(r.status, 410);
});

test('evaluateAccess returns 410 for an expired subscription', () => {
  const r = evaluateAccess(mkAccess(), mkSubscription({ expires_at: PAST }));
  assert.equal(r.ok, false);
  assert.equal(r.status, 410);
});

test('evaluateAccess returns 410 for a cancelled / suspended subscription', () => {
  for (const status of ['cancelled', 'suspended', 'pending', 'revoked', '']) {
    const r = evaluateAccess(mkAccess(), mkSubscription({ status }));
    assert.equal(r.ok, false, 'expected ' + status + ' to be rejected');
    assert.equal(r.status, 410);
  }
});

test('evaluateAccess returns 404 when the access token user does not own the subscription', () => {
  const r = evaluateAccess(mkAccess({ user_id: 10 }), mkSubscription({ user_id: 999 }));
  assert.equal(r.ok, false);
  assert.equal(r.status, 404, 'ownership mismatch must be 404 not 410 (no leak)');
});

test('evaluateAccess returns 404 for missing access or subscription', () => {
  assert.equal(evaluateAccess(null, mkSubscription()).status, 404);
  assert.equal(evaluateAccess(mkAccess(), null).status, 404);
  assert.equal(evaluateAccess(null, null).status, 404);
});

test('evaluateAccess treats numeric and string user_ids as equal (DB driver tolerance)', () => {
  const r = evaluateAccess(
    mkAccess({ user_id: '10' }),
    mkSubscription({ user_id: 10 }),
  );
  assert.equal(r.ok, true);
});

test('evaluateAccess accepts a subscription with no expires_at', () => {
  const r = evaluateAccess(mkAccess(), mkSubscription({ expires_at: null }));
  assert.equal(r.ok, true);
});

// ---------------------------------------------------------------------------
// selectPrimaryPeer
// ---------------------------------------------------------------------------

test('selectPrimaryPeer returns null for an empty list', () => {
  assert.equal(selectPrimaryPeer([]), null);
  assert.equal(selectPrimaryPeer(null), null);
  assert.equal(selectPrimaryPeer(undefined), null);
});

test('selectPrimaryPeer prefers a peer that is actually provisioned (has wg_peer_id + node_id)', () => {
  const peers = [
    { id: 1, wg_peer_id: null, node_id: null }, // unprovisioned
    { id: 2, wg_peer_id: 55, node_id: 7 }, // provisioned
    { id: 3, wg_peer_id: 56, node_id: 8 }, // also provisioned
  ];
  const primary = selectPrimaryPeer(peers);
  assert.equal(primary.id, 2, 'must pick the FIRST provisioned peer deterministically');
});

test('selectPrimaryPeer falls back to the first row when no peer is fully provisioned', () => {
  const peers = [
    { id: 7, wg_peer_id: null, node_id: null },
    { id: 8, wg_peer_id: null, node_id: null },
  ];
  const primary = selectPrimaryPeer(peers);
  assert.equal(primary.id, 7);
});

test('selectPrimaryPeer is stable — same input always returns the same peer', () => {
  const peers = [
    { id: 5, wg_peer_id: 100, node_id: 1 },
    { id: 6, wg_peer_id: 101, node_id: 2 },
  ];
  const a = selectPrimaryPeer(peers);
  const b = selectPrimaryPeer(peers);
  assert.equal(a.id, b.id);
});

// ---------------------------------------------------------------------------
// peerBelongsToSubscription
// ---------------------------------------------------------------------------

test('peerBelongsToSubscription returns true when the peer belongs to the access token subscription', () => {
  assert.equal(
    peerBelongsToSubscription(
      { subscription_id: 100 },
      mkAccess({ subscription_id: 100 }),
    ),
    true,
  );
});

test('peerBelongsToSubscription returns false when the peer belongs to another subscription', () => {
  assert.equal(
    peerBelongsToSubscription(
      { subscription_id: 999 },
      mkAccess({ subscription_id: 100 }),
    ),
    false,
  );
});

test('peerBelongsToSubscription handles numeric vs string subscription_id', () => {
  assert.equal(
    peerBelongsToSubscription(
      { subscription_id: '100' },
      mkAccess({ subscription_id: 100 }),
    ),
    true,
  );
});

test('peerBelongsToSubscription returns false for missing ids or null inputs', () => {
  assert.equal(peerBelongsToSubscription(null, mkAccess()), false);
  assert.equal(peerBelongsToSubscription({ subscription_id: 100 }, null), false);
  assert.equal(
    peerBelongsToSubscription({ subscription_id: undefined }, mkAccess({ subscription_id: 100 })),
    false,
  );
  assert.equal(
    peerBelongsToSubscription({ subscription_id: 100 }, mkAccess({ subscription_id: undefined })),
    false,
  );
});

// ---------------------------------------------------------------------------
// Multi-device ownership scenario end-to-end (pure logic only)
// ---------------------------------------------------------------------------

test('end-to-end: token from subscription A may NOT fetch peer from subscription B', () => {
  // Token resolves to access for user 10, subscription 100.
  const access = mkAccess({ user_id: 10, subscription_id: 100 });
  // Attacker supplies a peerId that (when looked up) returns a peer
  // belonging to subscription 200.
  const foreignPeer = { id: 42, subscription_id: 200, user_id: 10 };
  assert.equal(peerBelongsToSubscription(foreignPeer, access), false);
  // And evaluateAccess would also reject if the foreign peer's
  // subscription were loaded: the access.user_id matches but the
  // subscription.user_id would not necessarily match. The first
  // gate (peerBelongsToSubscription) is the one that matters for
  // the per-device endpoint.
});

test('end-to-end: an active, non-expired subscription with a provisioned peer may be served', () => {
  const access = mkAccess({ user_id: 10, subscription_id: 100 });
  const subscription = mkSubscription({ user_id: 10, status: 'active', expires_at: FUTURE });
  const peers = [
    { id: 1, subscription_id: 100, wg_peer_id: 5, node_id: 1 },
    { id: 2, subscription_id: 100, wg_peer_id: 6, node_id: 2 },
  ];
  const accessEval = evaluateAccess(access, subscription);
  assert.equal(accessEval.ok, true);
  const primary = selectPrimaryPeer(peers);
  assert.equal(primary.id, 1);
  assert.equal(peerBelongsToSubscription(primary, access), true);
});
