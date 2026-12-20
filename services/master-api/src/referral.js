'use strict';

/**
 * STEA VPN — Referral system pure helpers (V1).
 *
 * No DB access, no side effects, no floats for money.
 * Everything here is unit-testable in isolation.
 */

const crypto = require('node:crypto');

// ---- Configuration (V1 constants) ----------------------------------------

/** V1 commission rate as a string label (snapshotted into DB rows). */
const REFERRAL_COMMISSION_RATE = '0.3000';

/** V1 commission rate in basis points (30% = 3000 bps). Used for exact
 *  integer math so no float ever touches a monetary calculation. */
const REFERRAL_COMMISSION_BPS = 3000;

/** Length of generated referral codes. 8 chars from a 31-char alphabet
 *  gives 31^8 ~= 8.5e11 space — collision-resistant with bounded retries. */
const REFERRAL_CODE_LENGTH = 8;

/** Alphabet excludes ambiguous chars: no 0/O, 1/I, L to avoid human error. */
const REFERRAL_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Max generation retries before giving up (caller decides fallback). */
const REFERRAL_CODE_MAX_RETRIES = 12;

// ---- Code generation -------------------------------------------------------

/**
 * Generate a single random referral code.
 * Uses crypto.randomBytes for CSPRNG-grade randomness.
 * Returns an UPPERCASE string of REFERRAL_CODE_LENGTH chars.
 */
function generateReferralCode() {
  const alphabetLen = REFERRAL_CODE_ALPHABET.length;
  // Rejection sampling to avoid modulo bias.
  const maxByte = 256 - (256 % alphabetLen);
  let out = '';
  let i = 0;
  while (out.length < REFERRAL_CODE_LENGTH) {
    if (i >= 64) break; // hard safety valve; realistically never hit
    const buf = crypto.randomBytes(REFERRAL_CODE_LENGTH * 2);
    for (let j = 0; j < buf.length && out.length < REFERRAL_CODE_LENGTH; j++) {
      const b = buf[j];
      if (b < maxByte) {
        out += REFERRAL_CODE_ALPHABET[b % alphabetLen];
      }
    }
    i++;
  }
  // Fallback (should not happen) — fill with crypto-random picks.
  while (out.length < REFERRAL_CODE_LENGTH) {
    out += REFERRAL_CODE_ALPHABET[crypto.randomInt(0, alphabetLen)];
  }
  return out;
}

/**
 * Validate the SHAPE of a referral code submitted by a client.
 * This is only a format check; DB lookup is the authority.
 * Accepts any case; callers should uppercase before lookup.
 */
function isValidReferralCodeShape(code) {
  if (typeof code !== 'string') return false;
  const trimmed = code.trim();
  if (trimmed.length < 4 || trimmed.length > 16) return false;
  return /^[A-Z0-9]{4,16}$/.test(trimmed.toUpperCase());
}

/**
 * Normalise a referral code for storage/lookup: uppercase, trimmed.
 */
function normalizeReferralCode(code) {
  return String(code || '').trim().toUpperCase();
}

// ---- Money math (no floats) -----------------------------------------------

/**
 * Convert a DECIMAL(10,2) value (which mysql2 returns as a string by default,
 * or a number) into an integer count of the smallest currency unit (cents).
 *
 * Uses string parsing to avoid float drift for the multiplication step.
 * Returns null for invalid input.
 */
function decimalToCents(value) {
  if (value === null || value === undefined || value === '') return null;
  const s = String(value).trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
  const neg = s.startsWith('-');
  const unsigned = neg ? s.slice(1) : s;
  const dot = unsigned.indexOf('.');
  let whole, frac;
  if (dot === -1) {
    whole = unsigned;
    frac = '';
  } else {
    whole = unsigned.slice(0, dot);
    frac = unsigned.slice(dot + 1);
  }
  const fracPadded = (frac + '00').slice(0, 2);
  const cents = Number(whole) * 100 + Number(fracPadded);
  return neg ? -cents : cents;
}

/**
 * Format an integer cents value back into a DECIMAL(10,2) string "XX.XX".
 */
function centsToDecimal(cents) {
  const n = Math.trunc(Number(cents));
  const neg = n < 0;
  const abs = Math.abs(n);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return (neg ? '-' : '') + String(whole) + '.' + String(frac).padStart(2, '0');
}

/**
 * Compute the commission amount for a given order amount and rate (in bps).
 *
 * Uses pure integer math:
 *   commission_cents = round_half_up(order_cents * rate_bps / 10000)
 *
 * Rounding mode is half-up (matches MySQL ROUND() for positive DECIMAL values,
 * which is what the schema uses). No float is ever produced for the amount.
 *
 * Examples (rate 3000 bps = 30%):
 *   order 75.00 -> 22.50
 *   order 28.00 ->  8.40
 *   order  0.10 ->  0.03
 *   order  0.05 ->  0.02   (1.5 cents -> rounds up to 2)
 */
function computeCommissionAmount(orderAmount, rateBps) {
  const orderCents = decimalToCents(orderAmount);
  if (orderCents === null) return null;
  const bps = Math.trunc(Number(rateBps));
  if (!Number.isFinite(bps) || bps < 0) return null;
  // Integer multiply is safe: order_cents max ~= 99999999 * 100 = ~1e10,
  // * 10000 bps = ~1e14, well within Number.MAX_SAFE_INTEGER (9.007e15).
  const raw = orderCents * bps;
  // Round half-up: add 5000 before floor-dividing by 10000.
  const rounded = Math.floor((raw + 5000) / 10000);
  return centsToDecimal(rounded);
}

// ---- Masking ---------------------------------------------------------------

/**
 * Mask an email for safe display in customer-facing referral lists.
 * "isaya@stea.africa" -> "i***a@stea.africa"
 * Short local parts get minimal masking.
 */
function maskEmail(email) {
  if (!email || typeof email !== 'string') return '';
  const at = email.indexOf('@');
  if (at < 1) return '***';
  const local = email.slice(0, at);
  const domain = email.slice(at);
  if (local.length === 1) return local[0] + '***' + local[0] + domain;
  return local[0] + '***' + local[local.length - 1] + domain;
}

module.exports = {
  REFERRAL_COMMISSION_RATE,
  REFERRAL_COMMISSION_BPS,
  REFERRAL_CODE_LENGTH,
  REFERRAL_CODE_ALPHABET,
  REFERRAL_CODE_MAX_RETRIES,
  generateReferralCode,
  isValidReferralCodeShape,
  normalizeReferralCode,
  decimalToCents,
  centsToDecimal,
  computeCommissionAmount,
  maskEmail,
};
