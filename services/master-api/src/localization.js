'use strict';

/**
 * Centralized country → currency resolution for STEA multi-currency v1.
 *
 * Single source of truth for:
 *   - country code normalization
 *   - country → currency map
 *   - supported-currency allowlist
 *   - country detection from an incoming Express/Node request
 *   - final currency resolution with allowed overrides + Stripe fallback
 */

const SUPPORTED_CURRENCIES = new Set([
  'CNY', 'USD', 'EUR', 'GBP', 'AED', 'KES', 'TZS', 'UGX', 'RWF',
]);

// Eurozone member states (ISO 3166-1 alpha-2).  All map to EUR.
const EUROZONE = new Set([
  'AT','BE','CY','EE','FI','FR','DE','GR','HR','IE','IT',
  'LV','LT','LU','MT','NL','PT','SK','SI','ES',
]);

const COUNTRY_CURRENCY = {
  TZ: 'TZS',
  CN: 'CNY',
  US: 'USD',
  GB: 'GBP',
  AE: 'AED',
  KE: 'KES',
  UG: 'UGX',
  RW: 'RWF',
};

const SAFE_FALLBACK_CURRENCY = 'USD';
const SAFE_FALLBACK_COUNTRY = 'US';

const GEOIP_HEADER_CANDIDATES = [
  'cf-ipcountry',
  'x-appengine-country',
  'x-google-client-region',
  'x-forwarded-country',
  'fastly-client-geo-country',
];

function normalizeCountryCode(raw) {
  if (!raw) return null;
  const s = String(raw).trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(s)) return null;
  return s;
}

function currencyForCountry(countryCode) {
  const code = normalizeCountryCode(countryCode);
  if (!code) return SAFE_FALLBACK_CURRENCY;
  if (COUNTRY_CURRENCY[code]) return COUNTRY_CURRENCY[code];
  if (EUROZONE.has(code)) return 'EUR';
  return SAFE_FALLBACK_CURRENCY;
}

function isSupportedCurrency(currency) {
  if (currency == null) return false;
  const raw = String(currency);
  // Explicitly reject whitespace-wrapped codes like 'cny ' — callers should
  // send trimmed, clean values.  Accepts case-insensitive codes.
  if (raw !== raw.trim()) return false;
  const s = raw.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(s)) return false;
  return SUPPORTED_CURRENCIES.has(s);
}

const STRIPE_SUPPORTED_CURRENCIES_DEFAULT = new Set([
  'CNY', 'USD', 'EUR', 'GBP', 'AED',
]);

function stripeSupportedCurrencyList() {
  const envRaw = process.env.STEA_STRIPE_SUPPORTED_CURRENCIES;
  if (typeof envRaw === 'string' && envRaw.trim()) {
    const list = envRaw
      .split(',')
      .map((x) => String(x).trim().toUpperCase())
      .filter((x) => SUPPORTED_CURRENCIES.has(x));
    if (list.length > 0) return new Set(list);
  }
  return STRIPE_SUPPORTED_CURRENCIES_DEFAULT;
}

function isStripeSupported(currency) {
  return stripeSupportedCurrencyList().has(String(currency || '').trim().toUpperCase());
}

function resolveCountryFromRequest(req) {
  const headers = req && req.headers ? req.headers : {};
  for (const name of GEOIP_HEADER_CANDIDATES) {
    const value = headers[name];
    if (!value) continue;
    const norm = normalizeCountryCode(value);
    if (!norm) continue;
    // Cloudflare and other proxies send 'XX' for unknown.
    if (norm === 'XX') continue;
    return norm;
  }
  // Next: saved customer preference — read from req.user.preferredCountry if present.
  const userPref =
    req &&
    req.user &&
    req.user.preferredCountry &&
    normalizeCountryCode(req.user.preferredCountry);
  if (userPref) return userPref;
  return SAFE_FALLBACK_COUNTRY;
}

/**
 * Resolve final charge currency for a customer.
 *
 * Inputs:
 *   - country: detected / pre-resolved alpha-2
 *   - preferredCurrency?: optional user-override from session storage or body
 *   - user?: user record (for future user.preferredCurrency preference)
 *   - stripeSupported?: custom allowlist for testing; otherwise uses env/default
 *
 * Guarantees:
 *   - Returned value is a 3-letter code from SUPPORTED_CURRENCIES.
 *   - If the computed currency is NOT stripe-supported, fallback to USD.
 *   - Never returns user-provided junk like 'BTC'.
 */
function resolveCustomerCurrency(opts = {}) {
  const {
    country,
    preferredCurrency,
    user,
    stripeSupported,
  } = opts;

  const allowed = typeof stripeSupported === 'function'
    ? stripeSupported
    : (cur) => stripeSupportedCurrencyList().has(cur);

  let currency = null;

  // 1. user override (explicit, if in supported list)
  if (preferredCurrency) {
    const cur = String(preferredCurrency).trim().toUpperCase();
    if (SUPPORTED_CURRENCIES.has(cur)) currency = cur;
  }
  // 2. saved user profile preference (if any)
  if (!currency && user && user.preferredCurrency) {
    const cur = String(user.preferredCurrency).trim().toUpperCase();
    if (SUPPORTED_CURRENCIES.has(cur)) currency = cur;
  }
  // 3. country resolution
  if (!currency) {
    currency = currencyForCountry(country);
  }

  // Stripe support guard: if merchant account cannot charge in this
  // currency, fall back to safe defaults (USD, or CNY when it was the
  // original plan currency).
  if (!allowed(currency)) {
    // Prefer USD; but if user is in CN (Chinese customers historically CNY)
    // keep CNY since that already works.
    const cn = normalizeCountryCode(country);
    if (cn === 'CN' && allowed('CNY')) return 'CNY';
    if (allowed('USD')) return 'USD';
    // Last-ditch — every set MUST include at least CNY or USD per spec.
    return SAFE_FALLBACK_CURRENCY;
  }
  return currency;
}

module.exports = {
  SUPPORTED_CURRENCIES: Array.from(SUPPORTED_CURRENCIES),
  EUROZONE_COUNTRIES: Array.from(EUROZONE),
  COUNTRY_CURRENCY: { ...COUNTRY_CURRENCY },
  SAFE_FALLBACK_CURRENCY,
  SAFE_FALLBACK_COUNTRY,
  normalizeCountryCode,
  currencyForCountry,
  isSupportedCurrency,
  stripeSupportedCurrencyList,
  isStripeSupported,
  resolveCountryFromRequest,
  resolveCustomerCurrency,
};
