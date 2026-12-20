const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const SCRYPT_KEY_LENGTH = 64;

function customerPasswordPolicy(password) {
  return (
    typeof password === 'string' &&
    password.length >= 6 &&
    password.length <= 128
  );
}

function passwordPolicy(password) {
  return (
    typeof password === 'string' &&
    password.length >= 12 &&
    password.length <= 128 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(password, salt, SCRYPT_KEY_LENGTH);
  return `scrypt$${salt.toString('base64url')}$${Buffer.from(derived).toString('base64url')}`;
}

async function verifyPassword(password, hash) {
  try {
    const [algorithm, saltEncoded, expectedEncoded] = String(hash).split('$');
    if (algorithm !== 'scrypt' || !saltEncoded || !expectedEncoded) return false;
    const expected = Buffer.from(expectedEncoded, 'base64url');
    const actual = Buffer.from(await scrypt(password, Buffer.from(saltEncoded, 'base64url'), expected.length));
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

module.exports = { customerPasswordPolicy, passwordPolicy, hashPassword, verifyPassword };
