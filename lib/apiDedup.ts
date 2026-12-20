/**
 * lib/apiDedup.ts — Lightweight request deduplication layer.
 *
 * PART 21 — API REQUEST DEDUPLICATION
 * ==================================
 *
 * Problem: The same endpoint (e.g. /api/auth/me, /api/dashboard) can be
 * fetched by multiple components during a single mount / navigation tick.
 * Without coordination, N components produce N parallel identical network
 * requests, degrading slow-network UX and wasting backend capacity.
 *
 * Solution (two complementary caches, module-level):
 *
 *   1. IN-FLIGHT cache (`inFlightResponses`)
 *      - While a fetch is in-flight, concurrent callers with the same URL
 *        share ONE underlying promise (each caller gets a Response.clone()).
 *      - Deleted immediately on settlement (success or failure).
 *      - Safe for any URL, works for private + public endpoints.
 *
 *   2. SHORT-TTL value cache (`ttlCache`)
 *      - For public / rarely-changing data, callers may set ttlMs > 0.
 *      - Stores PARSED JSON payloads, not Response objects (since Response
 *        bodies are streams that can only be read once).
 *      - ttlMs CAP is 60s; any longer value is clipped. This keeps the
 *        "fresh enough" UX guarantee while avoiding multi-minute staleness.
 *      - Callers MUST NOT set ttlMs > 0 for checkout-authoritative data
 *        (plan amounts, payment details). Backend = authority.
 *
 * PRIVATE-DATA RULE (cache: 'no-store'):
 *   For authenticated / user-scoped endpoints, callers must pass
 *   `private: true`. This option:
 *     - Forces browser `cache: 'no-store'` on the fetch
 *     - NEVER persists parsed JSON into ttlCache (only in-flight sharing)
 *
 * Example usage:
 *   // Private auth check — in-flight dedup only, never cached long-term
 *   const res = await dedupedFetch('/api/auth/me', { private: true });
 *   const ok = res.ok;
 *
 *   // Public pricing — share in-flight + 10s parsed-value cache
 *   const plans = await dedupedJson<PricingPlan[]>(
 *     '/api/pricing/localized?currency=CNY',
 *     { ttlMs: 10_000 }
 *   );
 */

import { masterApiFetch } from './masterApi';

// -------------------- module-level caches --------------------

/**
 * In-flight promise sharing keyed by the raw URL/path.
 * Concurrent callers of the same path all await the same underlying fetch.
 */
const inFlightResponses = new Map<string, Promise<Response>>();

/**
 * Short-TTL parsed-value cache keyed by raw URL/path.
 * Only populated when a caller explicitly sets ttlMs > 0.
 */
const ttlCache = new Map<string, { value: unknown; expiresAt: number }>();

/** Upper bound on any single TTL entry to avoid multi-minute staleness. */
const MAX_TTL_MS = 60_000;

// -------------------- public types --------------------

export type DedupOpts = RequestInit & {
  /**
   * If true, marks this call as user-private (cookie-scoped).
   * Forces `cache: 'no-store'` on the fetch and prevents the response from
   * entering ttlCache (only in-flight sharing is enabled).
   */
  private?: boolean;
  /**
   * If > 0, parsed JSON response is kept for ttlMs milliseconds (capped at
   * 60s). ONLY valid for GET / public data; do NOT combine with
   * `private: true` on authoritative checkout calls.
   */
  ttlMs?: number;
};

// -------------------- internal helpers --------------------

function normalizeCacheKey(path: string): string {
  return path;
}

// -------------------- public API --------------------

/**
 * Deduped fetch that returns a Response object (like native fetch()).
 *
 * Guarantees:
 *   - Every concurrent caller with the same URL shares ONE network request
 *     (in-flight promise sharing). Each caller gets an independent
 *     Response.clone() so they can safely .json() / .text() separately.
 *   - Private calls always force browser `cache: 'no-store'`.
 *   - No TTL-based value retention here; use dedupedJson() for that.
 */
export function dedupedFetch(
  path: string,
  init: DedupOpts = {},
): Promise<Response> {
  const { private: isPrivate, ttlMs: _ttlMs, ...rest } = init;
  const key = normalizeCacheKey(path);

  const existing = inFlightResponses.get(key);
  if (existing) {
    // Each caller gets an independent clone so .json() body is not consumed
    // by the first consumer.
    return existing.then((r) => r.clone());
  }

  const finalInit: RequestInit = isPrivate
    ? { ...rest, cache: 'no-store' }
    : rest;

  const promise = masterApiFetch(path, finalInit)
    .then((resp) => {
      inFlightResponses.delete(key);
      return resp;
    })
    .catch((err) => {
      inFlightResponses.delete(key);
      throw err;
    });

  inFlightResponses.set(key, promise);

  // Original callers also need a clone so the in-flight response body isn't
  // consumed before any subsequent concurrent caller picks up the promise.
  return promise.then((r) => r.clone());
}

/**
 * Deduped JSON fetch with optional short-TTL value caching.
 *
 * Rules:
 *   - ttlMs = 0 / undefined -> only in-flight promise dedup.
 *   - ttlMs > 0            -> in-flight dedup + parsed-JSON TTL cache.
 *
 * SECURITY / FRESHNESS NOTE:
 *   NEVER set ttlMs > 0 for backend-authoritative pricing data that will
 *   be used as the basis of a payment. The checkout flow MUST call the
 *   master API directly (ttlMs=0) so the server remains the payment
 *   authority. TTL caching is only for marketing / informational UX
 *   (e.g. pricing cards on the homepage where "slightly stale but fast"
 *   is the correct trade-off).
 */
export async function dedupedJson<T = unknown>(
  path: string,
  init: DedupOpts = {},
): Promise<T> {
  const { ttlMs, ...rest } = init;
  const key = normalizeCacheKey(path);

  // Short-TTL value cache hit (public data only — private callers keep
  // ttlMs=0 so this branch never runs for them).
  if (ttlMs && ttlMs > 0 && !rest.private) {
    const cached = ttlCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value as T;
    }
    ttlCache.delete(key);
  }

  const res = await dedupedFetch(path, rest);
  const body = (await res.json()) as T;

  // Populate TTL cache on valid, successful, explicitly-TTL'd public calls.
  if (ttlMs && ttlMs > 0 && res.ok && !rest.private) {
    const safeTtl = Math.min(ttlMs, MAX_TTL_MS);
    ttlCache.set(key, { value: body, expiresAt: Date.now() + safeTtl });
    // GC entry after TTL to cap memory in long-lived sessions.
    setTimeout(() => ttlCache.delete(key), safeTtl + 100);
  }

  return body;
}

/**
 * Explicitly evict a URL from both caches. Use after mutating operations
 * (e.g. creating a device -> evict dashboard cache so next read is fresh).
 */
export function bustCache(path: string): void {
  const key = normalizeCacheKey(path);
  inFlightResponses.delete(key);
  ttlCache.delete(key);
}

/**
 * Clear all client-side request caches. Use on logout so private dashboard
 * pages cannot reuse stale in-memory data after the backend session is gone.
 */
export function bustAllCaches(): void {
  inFlightResponses.clear();
  ttlCache.clear();
}
