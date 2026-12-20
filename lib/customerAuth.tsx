'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { dedupedFetch } from '@/lib/apiDedup';

/**
 * Bounded verification timeout (ms). If /api/auth/me does not resolve within
 * this window, the provider surfaces a recoverable `error: 'network'` state
 * instead of leaving `checking: true` forever (Phase 15 — infinite loader fix).
 *
 * Chosen at 10s: long enough to tolerate slow mobile networks, short enough
 * that a hung master API never traps the customer on "Opening your secure
 * account" indefinitely.
 */
const AUTH_VERIFY_TIMEOUT_MS = 10_000;

type AuthError = 'network' | null;

/**
 * Minimal user payload surfaced to all consumers of the customer auth
 * context. Header, checkout and dashboard use this instead of issuing
 * independent /api/auth/me calls — PART 21 dedup enforcement.
 *
 * The actual /api/auth/me endpoint may return more fields (full DB row,
 * timestamps, etc.); we deliberately only mirror stable identity fields so
 * downstream components cannot rely on undocumented internal shape.
 */
export type CustomerAuthUser = {
  id?: number;
  email: string;
  role: 'customer' | 'admin' | 'superAdmin' | string;
  name?: string | null;
  mustChangePassword?: boolean;
};

type AuthState = {
  /**
   * Current customer authentication status.
   *
   * `true`  = recent /api/auth/me returned 200.
   * `false` = recent /api/auth/me returned 401.
   * `null`  = state not yet resolved (check in progress, or first-load, or
   *           a recoverable network error where we deliberately do NOT assume
   *           logged-out to avoid redirect loops).
   */
  authenticated: boolean | null;
  /**
   * Parsed user payload from the latest successful /api/auth/me call.
   * `null` when checking / unauthenticated / network error.
   *
   * NOTE: because /api/auth/me returns ANY authenticated user (including
   * admins who also have a cookie), `user.role` may be 'admin' or
   * 'superAdmin'. Callers that need strict customer-scoped UI should check
   * `authenticated === true && user.role === 'customer'`.
   */
  user: CustomerAuthUser | null;
  /** True while the first fetch or an explicit refetch() is in flight. */
  checking: boolean;
  /**
   * Recoverable error state. `'network'` means verification could not
   * complete within the bounded timeout (or the fetch rejected). Consumers
   * should render a recovery UI with "Try Again" / "Go to Login" — NOT an
   * infinite loader, and NOT an automatic redirect that could loop.
   */
  error: AuthError;
  /** Explicitly re-fetch /api/auth/me; returns the resulting boolean. */
  refetch: () => Promise<boolean>;
};

const defaultState: AuthState = {
  authenticated: null,
  user: null,
  checking: true,
  error: null,
  refetch: async () => false,
};

const CustomerAuthContext = createContext<AuthState>(defaultState);

/**
 * Lightweight persistent customer authentication provider.
 *
 * Issues exactly ONE lazy `GET /api/auth/me` call per provider mount and
 * shares the `{ authenticated, user, checking, error }` result across all
 * consumers via the `useCustomerAuth()` hook.
 *
 * PART 21 — The underlying network call uses `dedupedFetch` so even if some
 * legacy code path still fires a raw /api/auth/me during the same tick, the
 * two callers share ONE in-flight promise instead of issuing duplicates.
 *
 * BOUNDED RECOVERY (Phase 15):
 *   The verification request is wrapped in an AbortController with a 10s
 *   timeout. On timeout/network failure the provider sets `checking: false`
 *   and `error: 'network'` while keeping `authenticated: null` and
 *   `user: null` — so the shell can render a recovery UI.
 *
 * PRIVACY: /api/auth/me always runs with `private: true` (cache: 'no-store',
 * no long-term ttlCache retention) because it is cookie-scoped user data.
 */
export function CustomerAuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [user, setUser] = useState<CustomerAuthUser | null>(null);
  const [checking, setChecking] = useState<boolean>(true);
  const [error, setError] = useState<AuthError>(null);
  // Track the in-flight controller so a later refetch() can abort it.
  const controllerRef = useRef<AbortController | null>(null);

  const verify = useCallback(async (): Promise<boolean> => {
    // Abort any previous in-flight verification.
    if (controllerRef.current) {
      controllerRef.current.abort();
    }
    const controller = new AbortController();
    controllerRef.current = controller;

    setChecking(true);
    setError(null);
    // Reset user until next successful response.
    setUser(null);

    // Bounded timeout: never leave `checking: true` forever.
    const timer = setTimeout(() => {
      controller.abort();
    }, AUTH_VERIFY_TIMEOUT_MS);

    try {
      // PART 21: dedupedFetch + private:true guarantees a single shared
      // in-flight request plus mandatory cache: 'no-store'.
      const res = await dedupedFetch('/api/auth/me', {
        private: true,
        signal: controller.signal,
      });
      const ok = res.ok;

      let nextUser: CustomerAuthUser | null = null;
      if (ok) {
        const json = await res.json().catch(() => null);
        const rawUser = json?.user ?? null;
        if (rawUser && typeof rawUser === 'object') {
          nextUser = {
            id: rawUser.id != null ? Number(rawUser.id) : undefined,
            email: String(rawUser.email || ''),
            role: String(rawUser.role || ''),
            name: rawUser.name ?? rawUser.fullName ?? null,
            mustChangePassword: rawUser.mustChangePassword === true,
          };
        }
      }

      setAuthenticated(ok);
      setUser(nextUser);
      setError(null);
      return ok;
    } catch (_e) {
      // AbortError => our timeout fired, OR a refetch() aborted us. In either
      // case, if this controller is still the active one, surface a network
      // error so the shell can render recovery UI.
      if (controller.signal.aborted && controllerRef.current === controller) {
        setAuthenticated(null);
        setUser(null);
        setError('network');
      } else if (controllerRef.current === controller) {
        // Genuine network/fetch failure.
        setAuthenticated(null);
        setUser(null);
        setError('network');
      }
      return false;
    } finally {
      if (controllerRef.current === controller) {
        setChecking(false);
      }
      clearTimeout(timer);
    }
  }, []);

  const refetch = useCallback(async (): Promise<boolean> => {
    return verify();
  }, [verify]);

  useEffect(() => {
    verify();
    return () => {
      if (controllerRef.current) {
        controllerRef.current.abort();
        controllerRef.current = null;
      }
    };
  }, [verify]);

  const value = useMemo<AuthState>(
    () => ({
      authenticated,
      user,
      checking,
      error,
      refetch,
    }),
    [
      authenticated,
      user,
      checking,
      error,
      refetch,
    ],
  );

  return (
    <CustomerAuthContext.Provider value={value}>
      {children}
    </CustomerAuthContext.Provider>
  );
}

/**
 * Consume the shared customer auth state.
 *
 * ```tsx
 * const { authenticated, user, checking, error, refetch } = useCustomerAuth();
 *
 * if (checking) return <Spinner />;
 * if (error)   return <Recovery onRetry={refetch} />;
 * if (authenticated && user?.role === 'customer') {
 *   console.log('Customer email:', user.email);
 * }
 * ```
 */
export function useCustomerAuth(): AuthState {
  return useContext(CustomerAuthContext);
}
