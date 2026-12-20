/**
 * lib/useDashboard.ts — PART 21 shared dashboard data.
 *
 * Problem: dashboard/page.tsx, dashboard/devices/page.tsx and
 * dashboard/orders/page.tsx each independently issued `GET /api/dashboard`
 * on their own mount, producing N duplicate network calls per customer
 * session during navigation between dashboard subpages. Each fresh subpage
 * mount was re-discovering data the previous page already loaded 5-10
 * seconds before.
 *
 * Solution: module-level shared store + single useDashboard() hook.
 *
 * Store contract:
 *   • One in-flight promise for ALL concurrent consumers.
 *   • Parsed JSON value cached for DASHBOARD_STALE_MS (30s) so rapid subpage
 *     navigation reuses the most recent successful fetch without touching
 *     the network.
 *   • cache: 'no-store' is ALWAYS applied (private endpoint) via dedupedFetch.
 *   • Listeners pattern so an interval poll on the main dashboard page
 *     automatically pushes fresh state to all mounted sibling pages
 *     (/devices, /orders, /referrals, /settings).
 *
 * Backwards compatible — `refetchDashboard({ force: true })` lets callers
 * bypass the stale-window cache (used after mutations like device-create).
 */

'use client';

import { useEffect, useState, useCallback, useSyncExternalStore } from 'react';
import { dedupedFetch, bustCache } from './apiDedup';

export interface DashboardUser {
  id?: number;
  email?: string;
  role?: string;
  name?: string | null;
  [k: string]: unknown;
}

export interface DashboardDevice {
  id?: number;
  name?: string;
  platform?: string;
  status?: string;
  peerStatus?: string;
  provisioningStatus?: string;
  peerId?: string | null;
  [k: string]: unknown;
}

export interface DashboardOrder {
  id?: number;
  order_number?: string;
  plan_code?: string;
  status?: string;
  payment_status?: string;
  billing_period?: string;
  amount?: number;
  currency?: string;
  [k: string]: unknown;
}

export interface DashboardSubscription {
  id?: number;
  plan_code?: string;
  status?: string;
  max_devices?: number;
  [k: string]: unknown;
}

export interface DashboardAssignedUpstream {
  id: number;
  name: string;
  subscriptionUrl: string;
  status: string;
  expiryDate?: string | null;
  assignedAt?: string | null;
}

export interface DashboardData {
  user: DashboardUser;
  devices: DashboardDevice[];
  orders: DashboardOrder[];
  subscription: DashboardSubscription | null;
  assignedUpstream?: DashboardAssignedUpstream | null;
  [k: string]: unknown;
}

export type DashboardStoreState = {
  data: DashboardData | null;
  loading: boolean;
  error: string | null;
  /** Epoch ms of the last successful server fetch. 0 when never. */
  fetchedAt: number;
};

// -------------------- module-level store --------------------

const DASHBOARD_STALE_MS = 30_000;
const API_URL = '/api/dashboard';

let state: DashboardStoreState = {
  data: null,
  loading: false,
  error: null,
  fetchedAt: 0,
};

let inFlight: Promise<DashboardData | null> | null = null;

const listeners = new Set<(s: DashboardStoreState) => void>();

function notify(): void {
  listeners.forEach((l) => l(state));
}

function setState(next: Partial<DashboardStoreState>): void {
  state = { ...state, ...next };
  notify();
}

// -------------------- refetch (the actual network trigger) --------------------

export interface RefetchOpts {
  /** If true, ignore the stale-window cache and force a network round-trip. */
  force?: boolean;
  /** Optional abort signal for callers (e.g. unmount cleanup). */
  signal?: AbortSignal;
}

/**
 * Initiate (or share in-flight) /api/dashboard fetch.
 *
 * Returns the resulting DashboardData or null on non-OK / error.
 * Updates the shared store and pushes updates to all useDashboard() consumers.
 */
export async function refetchDashboard(
  opts: RefetchOpts = {},
): Promise<DashboardData | null> {
  const { force = false, signal } = opts;

  // Fast-path without network: recent successful fetch.
  if (
    !force &&
    state.data &&
    state.fetchedAt > 0 &&
    Date.now() - state.fetchedAt < DASHBOARD_STALE_MS
  ) {
    return state.data;
  }

  // In-flight sharing (even if caller asks force, we still share an
  // in-progress force-refresh so no duplicates run in parallel).
  if (inFlight) {
    return inFlight;
  }

  setState({ loading: true, error: null });

  const work = (async (): Promise<DashboardData | null> => {
    try {
      // Clear the API-level dedup cache for /api/dashboard so a
      // force-refresh never hits stale in-flight promise there.
      if (force) bustCache(API_URL);

      const res = await dedupedFetch(API_URL, {
        private: true, // cache: 'no-store' mandatory for private endpoint
        signal,
      });

      if (signal?.aborted) return state.data;

      if (res.status === 401) {
        // Caller-side router handles this (they check status themselves,
        // or rely on the 401 to trigger a redirect). Leave error message
        // generic; avoid swallowing auth state.
        setState({
          data: null,
          loading: false,
          error: 'Session expired. Please sign in again.',
          fetchedAt: 0,
        });
        return null;
      }

      if (!res.ok) {
        setState({
          loading: false,
          error: `Dashboard unavailable (HTTP ${res.status}). Please retry.`,
        });
        return state.data;
      }

      const json = (await res.json()) as DashboardData | null;

      if (signal?.aborted) return state.data;

      // Validate minimum shape so a corrupt server payload never crashes UI.
      const looksValid =
        json &&
        typeof json === 'object' &&
        json.user &&
        typeof json.user === 'object' &&
        Array.isArray(json.devices) &&
        Array.isArray(json.orders) &&
        Object.prototype.hasOwnProperty.call(json, 'subscription');

      if (!looksValid) {
        setState({
          loading: false,
          error: 'Dashboard data could not be parsed.',
        });
        return state.data;
      }

      setState({
        data: json,
        loading: false,
        error: null,
        fetchedAt: Date.now(),
      });
      return json;
    } catch (e) {
      if (signal?.aborted) return state.data;
      const message =
        e instanceof Error ? e.message : 'Network error loading dashboard.';
      setState({
        loading: false,
        error: message,
      });
      return state.data;
    } finally {
      inFlight = null;
    }
  })();

  inFlight = work;
  return work;
}

export function resetDashboardStore(): void {
  inFlight = null;
  setState({
    data: null,
    loading: false,
    error: null,
    fetchedAt: 0,
  });
}

// -------------------- useDashboard hook --------------------

function subscribe(l: (s: DashboardStoreState) => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function getSnapshot(): DashboardStoreState {
  return state;
}

function getServerSnapshot(): DashboardStoreState {
  // During SSR / static export, dashboard pages are client-gated so this
  // never renders. Return a safe neutral loading snapshot.
  return { data: null, loading: true, error: null, fetchedAt: 0 };
}

export interface UseDashboardResult extends DashboardStoreState {
  /** Trigger (or share) a dashboard fetch. */
  refetch: (opts?: RefetchOpts) => Promise<DashboardData | null>;
}

/**
 * Consume the shared dashboard store.
 *
 * Behaviour:
 *   • On first mount, if the store is empty, initiates a fetch.
 *   • Within 30s of a successful fetch, mounts re-use cached data without
 *     hitting the network (so /dashboard → /devices navigation is free).
 *   • All subscribers stay in sync when ANY caller runs refetch()
 *     (including the main dashboard interval loop).
 */
export function useDashboard(): UseDashboardResult {
  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const refetch = useCallback((opts?: RefetchOpts) => {
    return refetchDashboard(opts);
  }, []);

  // First-mount: initiate fetch if we have nothing and nothing is loading.
  useEffect(() => {
    if (
      !snapshot.data &&
      !snapshot.loading &&
      !snapshot.error &&
      snapshot.fetchedAt === 0
    ) {
      void refetchDashboard();
    }
  }, [snapshot.data, snapshot.loading, snapshot.error, snapshot.fetchedAt]);

  return { ...snapshot, refetch };
}
