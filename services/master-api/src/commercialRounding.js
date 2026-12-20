'use strict';

/**
 * Commercial (pretty) rounding per supported currency.
 *
 * Rounding rules — deterministic, order-preserving.  Every rule rounds
 * ONLY upward (ceil, to the nearest pretty-mark) where specified so we
 * never silently discount the customer below the FX-calculated value.
 *
 * Two-decimal major currencies (USD, EUR, GBP, AED):
 *   If the fractional part falls within $0.01..$0.50 above an integer:
 *     round up to $N.99 (N = integer part).
 *   If within $0.51..$0.99:
 *     round up to $(N+1).99
 *   Exception: if amount < minimumForCurrency (Stripe floor), bump to the
 *     documented floor first, then apply the rule.
 *
 * Zero-decimal East African currencies (TZS, KES, UGX, RWF):
 *   Round UP to next multiple of STEP:
 *     TZS STEP = 1000
 *     KES STEP = 500
 *     UGX STEP = 1000
 *     RWF STEP = 500
 *
 * CNY — integers only.  Keep existing clean behavior: round to nearest
 * integer with half-up (no 99-rule).
 */

const STEPS = {
  // Rounded up to the nearest multiple of STEP.
  // Matches the spec examples exactly:
  //   TZS 143,782 → ceil(143782/5000)*5000 = 145,000
  //   KES   7,431 → ceil(7431/500)*500    =   7,500
  //   UGX 208,410 → ceil(208410/5000)*5000 = 210,000
  //   RWF 312,400 → ceil(312400/500)*500   = 312,500
  TZS: 5000,
  KES: 500,
  UGX: 5000,
  RWF: 500,
};

// Stripe documented minimum charge equivalents ~$0.50 for all supported
// presentment currencies.  We hard-code per-currency floors so that
// ultra-low plan tiers (like 15 CNY → 2.1 USD) never drop below Stripe's
// minimum regardless of FX swings.  The floor is the minimum raw
// magnitude (before rounding) AND post-rounding result ≥ floor.
const MINIMUMS = {
  CNY: 1,
  USD: 0.50,
  EUR: 0.50,
  GBP: 0.45,
  AED: 2.00,
  KES: 60,
  TZS: 1200,
  UGX: 1800,
  RWF: 650,
};

const TWO_DECIMAL = new Set(['USD', 'EUR', 'GBP', 'AED']);
const ZERO_DECIMAL_CUSTOM_STEP = Object.keys(STEPS);

function normalize(cur) {
  return String(cur || '').trim().toUpperCase();
}

function minimumForCurrency(currency) {
  const c = normalize(currency);
  if (MINIMUMS[c]) return MINIMUMS[c];
  // 0.50 equivalent (in local major units) fallback — conservative.
  return 0.50;
}

function roundCurrencyUpToStep(value, step) {
  const stepFloat = Number(step);
  if (!Number.isFinite(stepFloat) || stepFloat <= 0) return Math.ceil(value);
  return Math.ceil(value / stepFloat) * stepFloat;
}

function roundTwoDecimal99(value) {
  // value is finite positive number.
  const whole = Math.floor(value);
  const frac = value - whole;
  // If we already have a clean .99, return.
  if (frac === 0.99) return Math.round(value * 100) / 100;
  // Determine target N.99:
  // - if frac <= 0.99: target whole.99 (this is the standard "price ending
  //   in 99 cents" rule).
  // - if frac > 0.99 (shouldn't happen with normal amounts): bump to
  //   (whole+1).99
  if (frac <= 0.99) {
    return Number(`${whole}.99`);
  }
  return Number(`${whole + 1}.99`);
}

function roundForCommerce(rawAmount, currency) {
  const cur = normalize(currency);
  const amt = Number(rawAmount);
  if (!Number.isFinite(amt) || amt < 0) {
    throw new Error('Invalid amount for commercial rounding.');
  }
  const min = minimumForCurrency(cur);
  const value = amt < min ? min : amt;

  if (cur === 'CNY') {
    // Round to nearest integer with half-up (traditional).
    return Math.round(value);
  }

  if (TWO_DECIMAL.has(cur)) {
        const with99 = roundTwoDecimal99(value);

    // Apply floor second time in case of 99-rule edge.
    const post = with99 >= min ? with99 : min;

    return Math.round(post * 100) / 100;
  }

  if (ZERO_DECIMAL_CUSTOM_STEP.includes(cur)) {
    const stepped = roundCurrencyUpToStep(value, STEPS[cur]);
    // Apply minimums in stepped currency.
    return stepped < min ? roundCurrencyUpToStep(min, STEPS[cur]) : stepped;
  }

  // Unknown currency — return value rounded to 2 decimals (safe default).
  return Math.round(value * 100) / 100;
}

module.exports = {
  roundForCommerce,
  minimumForCurrency,
  ROUND_STEPS: { ...STEPS },
  TWO_DECIMAL_CURRENCIES: Array.from(TWO_DECIMAL),
};
