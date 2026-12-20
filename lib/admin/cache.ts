/**
 * Tiny in-memory cache for admin list data.
 *
 * The admin dataset is small and the panel is a single-user tool, so showing
 * the last known payload immediately (then refreshing in the background) makes
 * navigation between sections feel instant instead of flashing a loader.
 *
 * This is intentionally module-level and never persisted: a full reload or a
 * logout clears it.
 */

type CacheEntry = { value: unknown; at: number };

const store = new Map<string, CacheEntry>();

/** Read a cached payload, or null when nothing has been stored yet. */
export function readAdminCache<T>(key: string): T | null {
  const entry = store.get(key);
  return entry ? (entry.value as T) : null;
}

/** Store the latest payload for a key. */
export function writeAdminCache(key: string, value: unknown): void {
  store.set(key, { value, at: Date.now() });
}

/** Drop everything — call on logout so one session cannot leak into another. */
export function clearAdminCache(): void {
  store.clear();
}

export const ADMIN_CACHE_KEYS = {
  customers: 'admin:customers',
  orders: 'admin:orders',
} as const;
