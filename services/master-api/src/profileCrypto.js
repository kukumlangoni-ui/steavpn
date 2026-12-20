/**
 * Profile material encryption helper.
 *
 * AES-256-GCM, 12-byte random nonce.
 * CONFIG_ENCRYPTION_KEY env = base64 encoding of exactly 32 random bytes.
 * AAD binds blob to peer ownership tuple (peer_id,device_id,user_id,subscription_id,node_id).
 * Blob layout: nonce(12) || ciphertext || auth_tag(16)
 *
 * Never log plaintext, private key, wireguardConfig, nonce+plaintext, or key.
 */
'use strict';

const crypto = require('crypto');

const VERSION_1 = 1;

function validateAndDecodeKey(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return { ok: false, code: 'ENV_MISSING' };
  }
  try {
    const s = String(rawValue).trim();
    // Buffer.from(..., 'base64') is intentionally permissive. Require the
    // canonical alphabet/padding so malformed configured secrets fail closed.
    if (!/^(?:[A-Za-z0-9+/]{4}){10}[A-Za-z0-9+/]{3}=$/.test(s)) {
      return { ok: false, code: 'INVALID_BASE64' };
    }
    const key = Buffer.from(s, 'base64');
    if (key.length !== 32) return { ok: false, code: 'WRONG_LENGTH', got: key.length };
    return { ok: true, key };
  } catch (_) {
    return { ok: false, code: 'INVALID_BASE64' };
  }
}

let _cachedKey = undefined;
function ensureEncryptionKey() {
  if (_cachedKey !== undefined) return _cachedKey;
  const v = validateAndDecodeKey(process.env.CONFIG_ENCRYPTION_KEY);
  if (v.ok) {
    _cachedKey = { available: true, key: v.key };
    return _cachedKey;
  }
  if (v.code === 'ENV_MISSING') {
    _cachedKey = { available: false };
    return _cachedKey;
  }
  if (v.code === 'WRONG_LENGTH') {
    console.error('[profileCrypto] FATAL: CONFIG_ENCRYPTION_KEY base64 value must decode to exactly 32 bytes (AES-256).');
  } else {
    console.error('[profileCrypto] FATAL: CONFIG_ENCRYPTION_KEY value is not valid base64.');
  }
  process.exit(1);
}

function buildAad({ peer_id, device_id, user_id, subscription_id, node_id }) {
  const v = (x) => (x === null || x === undefined || String(x) === '') ? '-' : String(x);
  return [
    'peer_id=' + v(peer_id),
    'device_id=' + v(device_id),
    'user_id=' + v(user_id),
    'subscription_id=' + v(subscription_id),
    'node_id=' + v(node_id),
  ].join(',');
}

function encryptProfileMaterial({ plaintextObj, ownershipTuple }) {
  const state = ensureEncryptionKey();
  if (!state.available) return null;
  if (!plaintextObj || typeof plaintextObj !== 'object') return null;
  try {
    const nonce = crypto.randomBytes(12);
    const aadBuf = Buffer.from(buildAad(ownershipTuple), 'utf8');
    const cipher = crypto.createCipheriv('aes-256-gcm', state.key, nonce);
    cipher.setAAD(aadBuf);
    const plain = JSON.stringify(plaintextObj);
    const ctPart = cipher.update(plain, 'utf8');
    const ctFinal = cipher.final();
    const tag = cipher.getAuthTag();
    const blob = Buffer.concat([nonce, ctPart, ctFinal, tag]);
    return { version: VERSION_1, blob };
  } catch (_) {
    return null;
  }
}

function decryptProfileMaterial({ blob, ownershipTuple }) {
  const state = ensureEncryptionKey();
  if (!state.available) return null;
  const blobBuf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  if (!blobBuf || blobBuf.length < 12 + 16) return null;
  try {
    const nonce = blobBuf.slice(0, 12);
    const remainder = blobBuf.slice(12);
    const tag = remainder.slice(remainder.length - 16);
    const ct = remainder.slice(0, remainder.length - 16);
    const aadBuf = Buffer.from(buildAad(ownershipTuple), 'utf8');
    const decipher = crypto.createDecipheriv('aes-256-gcm', state.key, nonce);
    decipher.setAAD(aadBuf);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    return JSON.parse(plain);
  } catch (_) {
    return null;
  }
}

function readCachedWireGuardConfig({ peerRow, userId, jobType }) {
  if (jobType !== 'fetch_config' || !peerRow) return null;
  const ownerId = peerRow.device_user_id ?? peerRow.user_id;
  if (String(ownerId) !== String(userId)) return null;
  if (peerRow.status === 'revoked' || !peerRow.wg_peer_id || !peerRow.node_id) return null;
  if (Number(peerRow.profile_material_version) !== VERSION_1 || !peerRow.encrypted_profile_material) return null;
  const decrypted = decryptProfileMaterial({
    blob: peerRow.encrypted_profile_material,
    ownershipTuple: {
      peer_id: peerRow.id,
      device_id: peerRow.device_id,
      user_id: peerRow.user_id,
      subscription_id: peerRow.subscription_id,
      node_id: peerRow.node_id,
    },
  });
  const configText = String(decrypted?.wireguardConfig || '');

  if (
    !configText.toLowerCase().includes('[interface]') ||
    !configText.toLowerCase().includes('[peer]')
  ) {
    return null;
  }

  const expectedHost = String(
    peerRow.node_public_hostname || ''
  ).trim().toLowerCase();

  const expectedPort = Number(
    peerRow.node_wireguard_port
  );

  if (
    expectedHost &&
    Number.isInteger(expectedPort) &&
    expectedPort >= 1 &&
    expectedPort <= 65535
  ) {
    const endpointLine = configText
      .split(/\r?\n/)
      .find((line) =>
        line.trim().toLowerCase().startsWith('endpoint')
      );

    if (!endpointLine) {
      return null;
    }

    const equalsAt = endpointLine.indexOf('=');

    if (equalsAt === -1) {
      return null;
    }

    const endpointValue =
      endpointLine.slice(equalsAt + 1).trim();

    const colonAt =
      endpointValue.lastIndexOf(':');

    if (colonAt <= 0) {
      return null;
    }

    let cachedHost =
      endpointValue.slice(0, colonAt).trim();

    const cachedPort = Number(
      endpointValue.slice(colonAt + 1).trim()
    );

    if (
      cachedHost.startsWith('[') &&
      cachedHost.endsWith(']')
    ) {
      cachedHost =
        cachedHost.slice(1, -1);
    }

    cachedHost = cachedHost.toLowerCase();

    let canonicalHost = expectedHost;

    if (
      canonicalHost.startsWith('[') &&
      canonicalHost.endsWith(']')
    ) {
      canonicalHost =
        canonicalHost.slice(1, -1);
    }

    if (
      cachedHost !== canonicalHost ||
      cachedPort !== expectedPort
    ) {
      return null;
    }
  }

  return configText;
}

module.exports = {
  VERSION_1,
  validateAndDecodeKey,
  ensureEncryptionKey,
  buildAad,
  encryptProfileMaterial,
  decryptProfileMaterial,
  readCachedWireGuardConfig,
};
