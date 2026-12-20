'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const {
  VERSION_1,
  validateAndDecodeKey,
  buildAad,
} = require('../src/profileCrypto.js');

// ============================================================
// Each test gets its own dedicated 32-byte base64 key string.
// Tests that deliberately need wrong-length / wrong-key scenarios
// use dedicated env override + module reload inside a spawned
// child-process-style isolation OR simply use validateAndDecodeKey
// (pure, no env dep) and then test encrypt/decrypt only inside
// child subprocess. To avoid heavyweight subprocesses, we instead
// call encryptProfileMaterial / decryptProfileMaterial through a
// small helper that temporarily sets process.env then clears the
// module cache.
// ============================================================

function withEnv(envOverrides, fn) {
  const saved = {};
  for (const k of Object.keys(envOverrides)) {
    saved[k] = process.env[k];
    process.env[k] = envOverrides[k];
  }
  delete require.cache[require.resolve('../src/profileCrypto.js')];
  try {
    const mod = require('../src/profileCrypto.js');
    return fn(mod);
  } finally {
    delete require.cache[require.resolve('../src/profileCrypto.js')];
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

const B32 = crypto.randomBytes(32);
const B32_B64 = B32.toString('base64');
const B32_DIFFERENT = crypto.randomBytes(32).toString('base64');
const B31_B64 = B32.slice(0, 31).toString('base64');
const B33_B64 = Buffer.concat([B32, Buffer.from([0x42])]).toString('base64');

describe('validateAndDecodeKey', () => {
  test('ENV_MISSING when empty string', () => {
    const r = validateAndDecodeKey('');
    assert.equal(r.ok, false);
    assert.equal(r.code, 'ENV_MISSING');
  });
  test('ENV_MISSING when undefined', () => {
    const r = validateAndDecodeKey(undefined);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'ENV_MISSING');
  });
  test('ENV_MISSING when null', () => {
    const r = validateAndDecodeKey(null);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'ENV_MISSING');
  });
  test('rejects a canonical 31-byte base64 value', () => {
    const r = validateAndDecodeKey(B31_B64);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'INVALID_BASE64');
  });
  test('rejects a canonical 33-byte base64 value', () => {
    const r = validateAndDecodeKey(B33_B64);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'INVALID_BASE64');
  });
  test('accepts exactly 32 bytes base64-encoded', () => {
    const r = validateAndDecodeKey(B32_B64);
    assert.equal(r.ok, true);
    assert.equal(r.key.length, 32);
    assert.deepEqual(r.key, B32);
  });
  test('trims surrounding whitespace', () => {
    const r = validateAndDecodeKey('  ' + B32_B64 + ' \n\t');
    assert.equal(r.ok, true);
    assert.equal(r.key.length, 32);
  });
  test('plain short key encoded as base64 is rejected', () => {
    // base64 of 10-byte short "not a key!" is valid base64 but only decodes
    // to 10 bytes.  WRONG_LENGTH will be returned (not INVALID_BASE64)
    // because modern Node base64 decoding is loose — any printable ASCII
    // roughly works as base64 input.  The real signal of a broken key is
    // the decoded length.
    const short = Buffer.from('not a key!').toString('base64');
    const r = validateAndDecodeKey(short);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'INVALID_BASE64');
  });
  test('rejects non-base64 characters even when loose decoding could produce 32 bytes', () => {
    const r = validateAndDecodeKey(B32_B64.slice(0, 20) + '!' + B32_B64.slice(21));
    assert.equal(r.ok, false);
    assert.equal(r.code, 'INVALID_BASE64');
  });
});

describe('buildAad', () => {
  test('canonical format with dashed NULLs for foreign-key tuple', () => {
    const a = buildAad({ peer_id: 1, device_id: 10, user_id: 100, subscription_id: 1000, node_id: 5 });
    assert.equal(a, 'peer_id=1,device_id=10,user_id=100,subscription_id=1000,node_id=5');
  });
  test('NULL / undefined / empty string → dash placeholder so AAD is deterministic', () => {
    const a = buildAad({ peer_id: null, device_id: undefined, user_id: '', subscription_id: 1, node_id: null });
    assert.equal(a, 'peer_id=-,device_id=-,user_id=-,subscription_id=1,node_id=-');
  });
  test('coerces numbers / bigint / numeric strings to same string form', () => {
    const a = buildAad({ peer_id: '1', device_id: 2, user_id: BigInt(3), subscription_id: '4', node_id: 5 });
    assert.equal(a, 'peer_id=1,device_id=2,user_id=3,subscription_id=4,node_id=5');
  });
});

describe('encryptProfileMaterial / decryptProfileMaterial round-trip and failure modes', () => {
  const TUPLE = { peer_id: 1, device_id: 10, user_id: 100, subscription_id: 1000, node_id: 5 };
  const PLAIN = {
    wireguardConfig: '[Interface]\nPrivateKey = aBcDeFgH1234567890ijklmnopqrstuvwxyz==\nListenPort = 51820\nAddress = 10.0.0.2/32\n[Peer]\nPublicKey = xyzABC\nEndpoint = vpn.example.com:51820\nAllowedIPs = 0.0.0.0/0, ::/0\n',
    profileGeneratedAt: new Date().toISOString(),
    configSha256: crypto.createHash('sha256').update('x').digest('hex'),
  };

  test('encrypt + decrypt round trip returns byte-identical plaintext', () => {
    withEnv({ CONFIG_ENCRYPTION_KEY: B32_B64 }, (mod) => {
      const enc = mod.encryptProfileMaterial({ plaintextObj: PLAIN, ownershipTuple: TUPLE });
      assert.ok(enc, 'encrypt must return non-null when key set');
      assert.equal(enc.version, VERSION_1);
      assert.ok(Buffer.isBuffer(enc.blob));
      assert.ok(enc.blob.length >= 12 + 16, 'nonce(12) + ct + tag(16) minimum');

      const dec = mod.decryptProfileMaterial({ blob: enc.blob, ownershipTuple: TUPLE });
      assert.ok(dec, 'decrypt must return non-null for matching tuple+key');
      assert.equal(dec.wireguardConfig, PLAIN.wireguardConfig);
      assert.equal(dec.profileGeneratedAt, PLAIN.profileGeneratedAt);
      assert.equal(dec.configSha256, PLAIN.configSha256);
    });
  });

  test('encryptProfileMaterial returns null when CONFIG_ENCRYPTION_KEY env missing', () => {
    withEnv({}, (mod) => {
      const enc = mod.encryptProfileMaterial({ plaintextObj: PLAIN, ownershipTuple: TUPLE });
      assert.equal(enc, null);
    });
  });

  test('decryptProfileMaterial returns null when CONFIG_ENCRYPTION_KEY env missing', () => {
    // First get a real ciphertext, then try to decrypt with no key set
    let cipherBlob;
    withEnv({ CONFIG_ENCRYPTION_KEY: B32_B64 }, (mod) => {
      cipherBlob = mod.encryptProfileMaterial({ plaintextObj: PLAIN, ownershipTuple: TUPLE }).blob;
    });
    withEnv({}, (mod) => {
      const d = mod.decryptProfileMaterial({ blob: cipherBlob, ownershipTuple: TUPLE });
      assert.equal(d, null);
    });
  });

  test('wrong key → decrypt returns null (never plaintext, never throw)', () => {
    let cipherBlob;
    withEnv({ CONFIG_ENCRYPTION_KEY: B32_B64 }, (mod) => {
      cipherBlob = mod.encryptProfileMaterial({ plaintextObj: PLAIN, ownershipTuple: TUPLE }).blob;
    });
    withEnv({ CONFIG_ENCRYPTION_KEY: B32_DIFFERENT }, (mod) => {
      const d = mod.decryptProfileMaterial({ blob: cipherBlob, ownershipTuple: TUPLE });
      assert.equal(d, null);
    });
  });

  test('tampered byte in ciphertext → decrypt returns null (GCM auth fails)', () => {
    withEnv({ CONFIG_ENCRYPTION_KEY: B32_B64 }, (mod) => {
      const enc = mod.encryptProfileMaterial({ plaintextObj: PLAIN, ownershipTuple: TUPLE });
      const tampered = Buffer.from(enc.blob);
      tampered[20] ^= 0x01;
      const d = mod.decryptProfileMaterial({ blob: tampered, ownershipTuple: TUPLE });
      assert.equal(d, null);
    });
  });

  test('tampered last byte of auth tag → decrypt returns null', () => {
    withEnv({ CONFIG_ENCRYPTION_KEY: B32_B64 }, (mod) => {
      const enc = mod.encryptProfileMaterial({ plaintextObj: PLAIN, ownershipTuple: TUPLE });
      const tampered = Buffer.from(enc.blob);
      tampered[tampered.length - 1] ^= 0x01;
      const d = mod.decryptProfileMaterial({ blob: tampered, ownershipTuple: TUPLE });
      assert.equal(d, null);
    });
  });

  test('wrong AAD tuple (cross-user) → decrypt returns null', () => {
    withEnv({ CONFIG_ENCRYPTION_KEY: B32_B64 }, (mod) => {
      const enc = mod.encryptProfileMaterial({ plaintextObj: PLAIN, ownershipTuple: TUPLE });
      // correct tuple returns ok
      assert.ok(mod.decryptProfileMaterial({ blob: enc.blob, ownershipTuple: TUPLE }));
      // different peer_id / subscription_id tuple returns null (stolen ciphertext can't be re-bound)
      const otherTuple = { peer_id: 99, device_id: 99, user_id: 99, subscription_id: 99, node_id: 99 };
      const bad = mod.decryptProfileMaterial({ blob: enc.blob, ownershipTuple: otherTuple });
      assert.equal(bad, null);
    });
  });

  test('truncated blob (less than nonce+tag minimum) → decrypt returns null', () => {
    withEnv({ CONFIG_ENCRYPTION_KEY: B32_B64 }, (mod) => {
      const enc = mod.encryptProfileMaterial({ plaintextObj: PLAIN, ownershipTuple: TUPLE });
      const d = mod.decryptProfileMaterial({ blob: enc.blob.slice(0, 20), ownershipTuple: TUPLE });
      assert.equal(d, null);
    });
  });

  test('two encryptions of identical plaintext → different blobs (unique random nonce per call)', () => {
    withEnv({ CONFIG_ENCRYPTION_KEY: B32_B64 }, (mod) => {
      const e1 = mod.encryptProfileMaterial({ plaintextObj: PLAIN, ownershipTuple: TUPLE });
      const e2 = mod.encryptProfileMaterial({ plaintextObj: PLAIN, ownershipTuple: TUPLE });
      assert.ok(!e1.blob.equals(e2.blob), 'two ciphertexts of same plaintext MUST differ due to unique nonces');
      // both still decrypt to same content
      const d1 = mod.decryptProfileMaterial({ blob: e1.blob, ownershipTuple: TUPLE });
      const d2 = mod.decryptProfileMaterial({ blob: e2.blob, ownershipTuple: TUPLE });
      assert.equal(d1.wireguardConfig, PLAIN.wireguardConfig);
      assert.equal(d2.wireguardConfig, PLAIN.wireguardConfig);
    });
  });
});
