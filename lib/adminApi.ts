import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useCallback, useEffect, useRef, useState } from 'react';

export type AdminFetchResult = 'ok' | 'unauthorized' | 'not-implemented' | 'not-found' | 'error';

export async function handleAdminResponse(
  res: Response,
  router: AppRouterInstance,
): Promise<AdminFetchResult> {
  if (res.status === 401) {
    router.push('/admin/login');
    return 'unauthorized';
  }
  if (res.status === 404) return 'not-found';
  if (res.status === 501) return 'not-implemented';
  if (!res.ok) return 'error';
  return 'ok';
}

// Typed admin cleanup API helpers. All credentials:include + JSON bodies.
export interface JsonOptions extends Omit<RequestInit, 'body'> { body?: unknown }

export function adminFetchJson(path: string, init: JsonOptions = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(path.startsWith('/') ? path : path, {
    credentials: 'include',
    ...init,
    headers,
    body: init.body === undefined
      ? undefined
      : typeof init.body === 'string' ? init.body : JSON.stringify(init.body),
  });
}

// Users
export function userDeletePreview(userId: number | string) {
  return adminFetchJson(`/api/admin/users/${userId}/delete-preview`);
}
export function userDelete(userId: number | string, options: { confirmationText?: string } = {}) {
  return adminFetchJson(`/api/admin/users/${userId}`, {
    method: 'DELETE',
    body: { confirmationText: options.confirmationText || '' },
  });
}

// VPN peers
export function vpnPeerDeletePreview(peerId: number | string) {
  return adminFetchJson(`/api/admin/vpn/clients/${peerId}/delete-preview`);
}
export function vpnPeerHardDelete(peerId: number | string, options: { confirmationText?: string } = {}) {
  return adminFetchJson(`/api/admin/vpn/clients/${peerId}`, {
    method: 'DELETE',
    body: { confirmationText: options.confirmationText || '' },
  });
}

// Orders
export function orderDeletePreview(orderId: number | string) {
  return adminFetchJson(`/api/admin/orders/${orderId}/delete-preview`);
}
export function orderHardDelete(orderId: number | string, options: { confirmationText?: string; forceGuarded?: boolean } = {}) {
  return adminFetchJson(`/api/admin/orders/${orderId}`, {
    method: 'DELETE',
    body: {
      confirmationText: options.confirmationText || '',
      forceGuarded: options.forceGuarded === true,
    },
  });
}

// Provisioning jobs
export function provisioningCleanupPreview(query: { statuses?: string[] | string; ids?: (number | string)[] | string } = {}) {
  const params = new URLSearchParams();
  if (query.statuses) {
    const s = Array.isArray(query.statuses) ? query.statuses.join(',') : String(query.statuses);
    if (s) params.set('statuses', s);
  }
  if (query.ids) {
    const i = Array.isArray(query.ids) ? query.ids.join(',') : String(query.ids);
    if (i) params.set('ids', i);
  }
  const qs = params.toString();
  return adminFetchJson(`/api/admin/provisioning/cleanup-preview${qs ? `?${qs}` : ''}`);
}
export function provisioningCleanup(body: {
  scope: 'one' | 'completed' | 'failed' | 'cancelled' | 'list';
  jobId?: number;
  ids?: number[];
  acknowledged?: boolean;
  confirmText?: string;
}) {
  return adminFetchJson('/api/admin/provisioning/cleanup', { method: 'POST', body });
}

// Data-cleanup candidates
export function potentialTestUsers() { return adminFetchJson('/api/admin/data-cleanup/potential-test-users'); }
export function potentialTestVpnClients() { return adminFetchJson('/api/admin/data-cleanup/potential-test-vpn-clients'); }
export function rejectedTestOrders() { return adminFetchJson('/api/admin/data-cleanup/rejected-test-orders'); }
export function possibleDuplicateOrders() { return adminFetchJson('/api/admin/data-cleanup/possible-duplicate-orders'); }
export function bulkDataCleanup(body: {
  operation: 'deleteUsers' | 'deleteVpnPeers' | 'deleteOrders' | 'cleanupJobs';
  ids: number[];
  acknowledged?: boolean;
  confirmText?: string;
}) {
  return adminFetchJson('/api/admin/data-cleanup/bulk', { method: 'POST', body });
}

// =============================================================================
// useAdminToast: module-scoped transient toast bus, no global React store.
// =============================================================================
export interface AdminToast {
  id: number;
  variant: 'success' | 'error' | 'info' | 'warning';
  message: string;
  ttlMs: number;
}

const G = {
  subscribers: new Set<(items: AdminToast[]) => void>(),
  items: [] as AdminToast[],
  nextId: 1,
};
function bc() { for (const s of G.subscribers) s([...G.items]); }

export function pushAdminToast(
  message: string,
  variant: AdminToast['variant'] = 'success',
  { ttlMs = 3800 }: { ttlMs?: number } = {},
) {
  const id = G.nextId++;
  G.items.push({ id, variant, message, ttlMs });
  bc();
  if (ttlMs > 0) {
    setTimeout(() => {
      const i = G.items.findIndex((t) => t.id === id);
      if (i >= 0) { G.items.splice(i, 1); bc(); }
    }, ttlMs);
  }
  return id;
}

export function useAdminToasts() {
  const [items, setItems] = useState<AdminToast[]>(G.items);
  const sub = useRef<(v: AdminToast[]) => void>();
  useEffect(() => {
    sub.current = (v) => setItems(v);
    G.subscribers.add(sub.current!);
    return () => { if (sub.current) G.subscribers.delete(sub.current); };
  }, []);
  return items;
}

export interface AdminToastApi {
  success: (msg: string, opts?: { ttlMs?: number }) => number;
  error: (msg: string, opts?: { ttlMs?: number }) => number;
  info: (msg: string, opts?: { ttlMs?: number }) => number;
  warning: (msg: string, opts?: { ttlMs?: number }) => number;
}

export function useAdminToast(): AdminToastApi {
  return {
    success: useCallback((m, o) => pushAdminToast(m, 'success', o), []),
    error: useCallback((m, o) => pushAdminToast(m, 'error', o), []),
    info: useCallback((m, o) => pushAdminToast(m, 'info', o), []),
    warning: useCallback((m, o) => pushAdminToast(m, 'warning', o), []),
  };
}

// =============================================================================
// Reseller & Upstream Subscriptions Admin API
// =============================================================================

export interface UpstreamSubscription {
  id: number;
  name: string;
  provider: string;
  subscription_url?: string | null;
  cost?: number;
  currency?: string;
  purchase_date?: string | null;
  expiry_date?: string | null;
  status: 'active' | 'suspended' | 'expired';
  capacity_notes?: string | null;
  internal_notes?: string | null;
  active_subscribers?: number;
  created_at?: string;
  updated_at?: string;
}

export interface ResellerSummary {
  totalCustomers: number;
  activeCustomers: number;
  expiredCustomers: number;
  pendingPayments: number;
  unassignedPaidCustomers: number;
  activeUpstreamLinks: number;
  expiringUpstreamLinks: number;
  totalRevenue: number;
  totalCost: number;
  grossMargin: number;
  currency: string;
}

export interface ResellerCustomerRow {
  user_id: number;
  email: string;
  full_name?: string | null;
  customer_status: string;
  subscription_id?: number | null;
  plan_code?: string | null;
  plan_name?: string | null;
  subscription_status?: string | null;
  starts_at?: string | null;
  expires_at?: string | null;
  assigned_at?: string | null;
  upstream_subscription_id?: number | null;
  upstream_name?: string | null;
  upstream_provider?: string | null;
  upstream_status?: string | null;
  upstream_subscription_url?: string | null;
  latest_order_status?: string | null;
  latest_payment_status?: string | null;
  order_amount?: number | null;
  order_currency?: string | null;
}

export function adminGetResellerSummary() {
  return adminFetchJson('/api/admin/reseller/summary');
}

export function adminListResellerCustomers(params: {
  search?: string;
  status?: string;
  limit?: number;
  offset?: number;
} = {}) {
  const q = new URLSearchParams();
  if (params.search) q.set('search', params.search);
  if (params.status) q.set('status', params.status);
  if (params.limit) q.set('limit', String(params.limit));
  if (params.offset) q.set('offset', String(params.offset));
  const qs = q.toString();
  return adminFetchJson(`/api/admin/reseller/customers${qs ? `?${qs}` : ''}`);
}

export function adminListUpstreamSubscriptions(activeOnly = false) {
  return adminFetchJson(`/api/admin/upstream-subscriptions${activeOnly ? '?activeOnly=true' : ''}`);
}

export function adminGetUpstreamSubscription(id: number | string) {
  return adminFetchJson(`/api/admin/upstream-subscriptions/${id}`);
}

export function adminCreateUpstreamSubscription(data: Partial<UpstreamSubscription>) {
  return adminFetchJson('/api/admin/upstream-subscriptions', {
    method: 'POST',
    body: data,
  });
}

export function adminUpdateUpstreamSubscription(id: number | string, data: Partial<UpstreamSubscription>) {
  return adminFetchJson(`/api/admin/upstream-subscriptions/${id}`, {
    method: 'PUT',
    body: data,
  });
}

export function adminDeleteUpstreamSubscription(id: number | string) {
  return adminFetchJson(`/api/admin/upstream-subscriptions/${id}`, {
    method: 'DELETE',
  });
}

export function adminAssignUpstreamSubscription(subscriptionId: number | string, upstreamSubscriptionId: number | string) {
  return adminFetchJson(`/api/admin/subscriptions/${subscriptionId}/assign-upstream`, {
    method: 'POST',
    body: { upstreamSubscriptionId },
  });
}

export function adminUnassignUpstreamSubscription(subscriptionId: number | string) {
  return adminFetchJson(`/api/admin/subscriptions/${subscriptionId}/unassign-upstream`, {
    method: 'POST',
  });
}

export function adminUpdateCustomerStatus(userId: number | string, status: 'active' | 'suspended') {
  return adminFetchJson(`/api/admin/reseller/customers/${userId}/status`, {
    method: 'POST',
    body: { status },
  });
}

export function adminExtendCustomerSubscription(subscriptionId: number | string, expiresAt: string) {
  return adminFetchJson(`/api/admin/reseller/customers/${subscriptionId}/extend`, {
    method: 'POST',
    body: { expiresAt },
  });
}

