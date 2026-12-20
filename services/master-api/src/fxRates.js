'use strict';

/**
 * FX rate abstraction for STEA multi-currency pricing.
 *
 * Architecture (v1):
 *   - In-process memory cache per (base, quote) with 30-second TTL so we
 *     never hit the database on every single request.
 *   - DB-backed table `fx_rates` stores (base_currency, quote_currency,
 *     rate, updated_at).  This survives Cloud Run instance restarts.
 *   - Provider layer: configurable through process.env.STEA_FX_PROVIDER.
 *     If empty, we use a SEED of approximate rates so development and
 *     production start-ups work without external credentials.  The seed
 *     values are intentionally approximate — they should be refreshed via
 *     the provider by ops.
 *   - Stale-but-safe behaviour: if provider fails for a currency pair and
 *     we do NOT have any row in fx_rates or seed, the call throws a
 *     descriptive PricingTemporarilyUnavailableError so non-CNY customers
 *     are served a retry-message page (CNY→CNY always works).
 *
 * The base currency for the STEA catalog is CNY.  All prices are converted
 * FROM CNY TO the local quote currency.  We also support CNY↔CNY which is
 * always exactly 1 (synchronous, no I/O).
 */

const { SUPPORTED_CURRENCIES } = require('./localization.js');

const RATE_SANITY_CEILING = 1e9;
const MEMORY_TTL_MS = 30 * 1000;

// Approximate bootstrap rates as of August 2026.  Base: CNY.
// These are used when (a) no DB row exists and (b) no provider is configured.
// They are intentionally approximate.  Ops can refresh values via provider.
const APPROX_SEED_RATES = {
  'CNY→CNY': 1,
  'CNY→USD': 0.141,
  'CNY→EUR': 0.128,
  'CNY→GBP': 0.1095,
  'CNY→AED': 0.517,
  'CNY→KES': 18.2,
  'CNY→TZS': 355,
  'CNY→UGX': 515,
  'CNY→RWF': 170,
};

const memoryCache = new Map(); // key: { rate, updatedAtMs }

function pairKey(base, quote) {
  const b = String(base || '').trim().toUpperCase();
  const q = String(quote || '').trim().toUpperCase();
  return `${b}→${q}`;
}

function validateRate(value) {
  if (!Number.isFinite(value)) {
    throw new Error('FX rate must be a finite number.');
  }
  if (value <= 0) {
    throw new Error('FX rate must be positive.');
  }
  if (value >= RATE_SANITY_CEILING) {
    throw new Error('FX rate exceeds sanity ceiling.');
  }
  return value;
}

function getFxRateSync(base, quote) {
  const b = String(base || '').trim().toUpperCase();
  const q = String(quote || '').trim().toUpperCase();
  if (b === q) return 1;
  // Otherwise we only guarantee CNY→CNY synchronously.  Other pairs must
  // use async getFxRate which consults memory / DB / provider.
  throw new Error('Synchronous FX rate only supported for identical base/quote.');
}

function memoryLookup(key) {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.updatedAtMs > MEMORY_TTL_MS) {
    memoryCache.delete(key);
    return null;
  }
  return entry.rate;
}

function memoryStore(key, rate) {
  memoryCache.set(key, { rate, updatedAtMs: Date.now() });
}

// In tests we don't have a real DB pool.  The fxRates module accepts a
// pluggable storage via `configureStorage({ db })`.  Default storage is a
// tiny in-memory stand-in that mirrors the minimum required contract
// (getPair / upsertPair).  Production `app.js` calls configureStorage with
// the MySQL-backed implementation.
let storageProvider = buildDefaultMemoryStorage();

function buildDefaultMemoryStorage() {
  const rows = new Map();
  for (const [k, v] of Object.entries(APPROX_SEED_RATES)) {
    const [base, quote] = k.split('→');
    rows.set(k, {
      base_currency: base,
      quote_currency: quote,
      rate: v,
      updated_at: new Date(0),
    });
  }
  return {
    async getPair(base, quote) {
      return rows.get(pairKey(base, quote)) || null;
    },
    async upsertPair(base, quote, rate) {
      const key = pairKey(base, quote);
      rows.set(key, {
        base_currency: base,
        quote_currency: quote,
        rate,
        updated_at: new Date(),
      });
    },
  };
}

function configureStorage(cfg) {
  if (cfg && cfg.db) storageProvider = cfg.db;
  if (cfg && cfg.approxSeed) {
    // allow tests to inject custom seed
    Object.entries(cfg.approxSeed).forEach(([k, rate]) => {
      memoryCache.set(k, { rate, updatedAtMs: Date.now() });
    });
  }
}

async function fetchFromProvider(_base, _quote) {
  // Provider-extension hook.  For v1 bootstrap we return null if no
  // provider is configured, causing the caller to fall back to storage.
  const provider = process.env.STEA_FX_PROVIDER;
  if (!provider) return null;
  // Future: implement external provider calls behind this hook.
  // Never throw here; returning null triggers stale-safe fallback.
  return null;
}

async function getFxRate(base, quote) {
  const b = String(base || '').trim().toUpperCase();
  const q = String(quote || '').trim().toUpperCase();
  if (b === q) return 1;
  if (!SUPPORTED_CURRENCIES.includes(b) || !SUPPORTED_CURRENCIES.includes(q)) {
    throw new Error('Unsupported FX currency pair.');
  }
  const key = pairKey(b, q);

  // 1. Memory cache
  const mem = memoryLookup(key);
  if (mem) return validateRate(mem);

  // 2. Provider refresh (if configured)
  let providerRate = null;
  try {
    providerRate = await fetchFromProvider(b, q);
  } catch (err) {
    providerRate = null; // treat as unavailable, stale-safe path below
  }

  if (providerRate != null) {
    try {
      const r = validateRate(Number(providerRate));
      if (storageProvider.upsertPair) {
        await storageProvider.upsertPair(b, q, r).catch(() => {});
      }
      memoryStore(key, r);
      return r;
    } catch (err) {
      // ignore malformed provider rate, fall through to DB row / seed
    }
  }

  // 3. Persisted storage / seed
  try {
    const row = storageProvider.getPair
      ? await storageProvider.getPair(b, q)
      : null;
    if (row) {
      const r = validateRate(Number(row.rate));
      memoryStore(key, r);
      return r;
    }
  } catch (err) {
    // Storage failure → continue to seed fallback below
  }

  // 4. Hardcoded seed
  if (APPROX_SEED_RATES[key] != null) {
    const r = validateRate(APPROX_SEED_RATES[key]);
    memoryStore(key, r);
    return r;
  }

  // 5. Nothing available.
  const err = new Error(`Local pricing temporarily unavailable (FX ${key}).`);
  err.code = 'FX_UNAVAILABLE';
  throw err;
}

/**
 * Returns { rate, updatedAt } for a currency pair.  Used on the pricing
 * page to display when rates were last refreshed.  When no explicit
 * timestamp is available we fall back to the in-memory updatedAt or an
 * ISO zero date so clients know not to trust it.
 */
async function getFxRateInfo(base, quote) {
  const b = String(base || '').trim().toUpperCase();
  const q = String(quote || '').trim().toUpperCase();
  const key = pairKey(b, q);
  let updatedAt = null;
  const memEntry = memoryCache.get(key);
  if (memEntry && memEntry.updatedAtMs) {
    updatedAt = new Date(memEntry.updatedAtMs).toISOString();
  }
  const rate = await getFxRate(base, quote);
  return { rate, updatedAt: updatedAt || new Date(0).toISOString() };
}

module.exports = {
  validateRate,
  getFxRateSync,
  getFxRate,
  getFxRateInfo,
  configureStorage,
  MEMORY_TTL_MS,
  APPROX_SEED_RATES: { ...APPROX_SEED_RATES },
};
