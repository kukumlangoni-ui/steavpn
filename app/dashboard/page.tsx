'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supplierApp } from '@/lib/vpn-app-downloads';
import {
  AlertCircle,
  ArrowUpRight,
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  Gauge,
  Loader2,
  Package,
  Phone,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  UserCircle,
} from 'lucide-react';

interface SessionUser {
  id: string;
  email: string;
}

interface ApiOrder {
  id: string;
  plan_name: string;
  plan_code: string | null;
  vpn_link: string | null;
  supplier_id?: string | null;
  access_method?: 'link' | 'app';
  status: string;
  created_at: string;
  due_date: string | null;
  amount_cents: number | null;
  currency: string | null;
}

function parseDate(value: string): Date | null {
  if (!value) return null;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T00:00:00Z`
    : value.includes('T')
      ? value
      : value.replace(' ', 'T') + 'Z';
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(value: string): string {
  const date = parseDate(value);
  if (!date) return '—';
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

function formatAmount(order: ApiOrder): string {
  if (order.amount_cents == null) return '—';
  const value = order.amount_cents / 100;
  const currency = (order.currency || 'CNY').toUpperCase();
  if (currency === 'CNY') return `¥${value.toFixed(2)}`;
  if (currency === 'USD') return `$${value.toFixed(2)}`;
  return `${currency} ${value.toFixed(2)}`;
}

function statusStyle(status: string): { label: string; className: string } {
  const value = status.toLowerCase();
  if (value === 'delivered' || value === 'fulfilled' || value === 'active' || value === 'completed') {
    return {
      label: 'Delivered',
      className: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
    };
  }
  if (value === 'paid' || value === 'pending' || value === 'processing') {
    return {
      label: value === 'paid' ? 'Paid — processing' : 'Pending',
      className: 'border-amber-400/25 bg-amber-400/10 text-amber-300',
    };
  }
  if (value === 'failed' || value === 'cancelled' || value === 'refunded') {
    return { label: status, className: 'border-red-400/25 bg-red-400/10 text-red-300' };
  }
  return { label: status, className: 'border-white/15 bg-white/[0.05] text-white/60' };
}

interface PlanDetail {
  dataLimit: string;
  days: number | null;
}

/** Whole days until the admin-set due date (negative when already past). */
function daysUntilDue(order: ApiOrder): number | null {
  const due = order.due_date ? parseDate(order.due_date) : null;
  if (!due) return null;
  return Math.ceil((due.getTime() - Date.now()) / 86400000);
}

type PlanStatus = 'Active' | 'Expiring Soon' | 'Expired';

/** Admin reminder policy: within 3 days = expiring soon, past = expired. */
function planStatusOf(order: ApiOrder): PlanStatus {
  if (order.status.toLowerCase() === 'expired') return 'Expired';
  const days = daysUntilDue(order);
  if (days === null) return 'Active';
  if (days < 0) return 'Expired';
  if (days <= 3) return 'Expiring Soon';
  return 'Active';
}

function planDetails(order: ApiOrder): PlanDetail {
  const name = `${order.plan_name || ''} ${order.plan_code || ''}`.toLowerCase();
  if (name.includes('data saver')) return { dataLimit: '1TB One-Time', days: null };
  if (name.includes('enterprise')) return { dataLimit: '1000GB/month', days: 365 };
  if (name.includes('ultra')) return { dataLimit: '500GB/month', days: 365 };
  if (name.includes('pro')) return { dataLimit: '120GB/month', days: 365 };
  if (name.includes('3 months')) return { dataLimit: '120GB/month', days: 90 };
  if (name.includes('advanced')) return { dataLimit: '500GB/month', days: 30 };
  if (name.includes('basic')) return { dataLimit: '250GB/month', days: 30 };
  if (name.includes('lite')) return { dataLimit: '60GB/month', days: 30 };
  return { dataLimit: '—', days: 30 };
}

function expiryInfo(order: ApiOrder): { label: string; detail: string } {
  if (order.due_date) {
    const due = parseDate(order.due_date);
    if (due) {
      const daysLeft = Math.ceil((due.getTime() - Date.now()) / 86400000);
      return {
        label:
          daysLeft > 0
            ? `Expires on ${formatDate(order.due_date)}`
            : `Expired on ${formatDate(order.due_date)}`,
        detail:
          daysLeft > 0
            ? `${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining`
            : 'Renew to restore access',
      };
    }
  }
  const { days } = planDetails(order);
  if (days === null) return { label: 'Validity to confirm', detail: 'One-time data pack; check delivery terms' };
  const start = parseDate(order.created_at);
  if (!start) return { label: '—', detail: '' };
  const expiry = new Date(start.getTime() + days * 86400000);
  const daysLeft = Math.ceil((expiry.getTime() - Date.now()) / 86400000);
  return {
    label:
      daysLeft > 0
        ? `Expires on ${formatDate(expiry.toISOString())}`
        : 'Expired',
    detail:
      daysLeft > 0 ? `${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining` : 'Renew to restore access',
  };
}

export default function DashboardPage() {
  const router = useRouter();
  const [booted, setBooted] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  /** Plan provisioned by the admin panel (customers table). */
  const [customerPlan, setCustomerPlan] = useState<ApiOrder | null>(null);
  /** Optional phone on file — only rendered when the admin has set one. */
  const [customerPhone, setCustomerPhone] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const response = await fetch('/api/orders', { credentials: 'same-origin' });
      const data = (await response.json().catch(() => null)) as
        | { orders?: ApiOrder[]; error?: string }
        | null;
      if (response.status === 401) {
        setAuthRequired(true);
        return;
      }
      if (!response.ok || !data) throw new Error(data?.error || 'Unable to load your orders.');
      setOrders(data.orders ?? []);
    } catch (error) {
      setOrdersError(
        error instanceof Error && error.message ? error.message : 'Unable to load your orders.',
      );
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/auth/me', { credentials: 'same-origin' });
        if (cancelled) return;
        if (response.status === 401) {
          setAuthRequired(true);
          return;
        }
        const data = (await response.json().catch(() => null)) as
          | { user?: SessionUser }
          | null;
        if (!response.ok || !data?.user) {
          setAuthRequired(true);
          return;
        }
        setUser(data.user);
      } catch {
        if (!cancelled) setAuthRequired(true);
      } finally {
        if (!cancelled) setBooted(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Admin-provisioned customers have no order row, so their plan is read from
  // the customers table via the session email.
  const loadCustomerPlan = useCallback(async () => {
    try {
      const response = await fetch('/api/me/plan', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!response.ok) {
        setCustomerPlan(null);
        setCustomerPhone(null);
        return;
      }
      const data = (await response.json().catch(() => null)) as
        | {
            customer?: {
              id: string;
              phone: string | null;
              plan_name: string | null;
              status: string | null;
              start_date: string | null;
              due_date: string | null;
              vpn_link: string | null;
              supplier_id?: string | null;
              access_method?: 'link' | 'app';
            } | null;
          }
        | null;
      const c = data?.customer;
      setCustomerPhone(c?.phone || null);
      if (!c || !c.plan_name) {
        setCustomerPlan(null);
        return;
      }
      setCustomerPlan({
        id: `customer:${c.id}`,
        plan_name: c.plan_name,
        plan_code: null,
        vpn_link: c.vpn_link ?? null,
        supplier_id: c.supplier_id ?? null,
        access_method: c.access_method ?? 'link',
        status: c.status || 'Active',
        created_at: c.start_date || '',
        due_date: c.due_date ?? null,
        amount_cents: null,
        currency: null,
      });
    } catch {
      setCustomerPlan(null);
      setCustomerPhone(null);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadOrders();
    void loadCustomerPlan();
  }, [user, loadOrders, loadCustomerPlan]);

  // Refresh when the tab regains focus so a purchase completed in another
  // tab (or after returning from checkout) replaces the empty state with the
  // live plan automatically.
  useEffect(() => {
    if (!user) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadOrders();
        void loadCustomerPlan();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [user, loadOrders, loadCustomerPlan]);

  // Unauthenticated visitors go straight to the login page (with a return
  // path) instead of seeing the dashboard shell or an inline auth form.
  useEffect(() => {
    if (authRequired) {
      router.replace('/login?next=%2Fdashboard');
    }
  }, [authRequired, router]);

  async function copyVpnLink(order: ApiOrder) {
    if (!order.vpn_link) return;
    try {
      await navigator.clipboard.writeText(order.vpn_link);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = order.vpn_link;
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } finally {
        textarea.remove();
      }
    }
    setCopiedId(order.id);
    window.setTimeout(() => setCopiedId((id) => (id === order.id ? null : id)), 2000);
  }

  if (authRequired) {
    return (
      <main className="customer-portal-shell min-h-screen bg-[#0A0A0C] pt-14 text-white md:pt-16">
        <div className="flex min-h-[70vh] items-center justify-center">
          <Loader2 size={28} className="animate-spin text-[#E88A1E]" aria-hidden />
        </div>
      </main>
    );
  }

  if (!booted || !user) {
    return (
      <main className="customer-portal-shell min-h-screen bg-[#0A0A0C] pt-14 text-white md:pt-16">
        <div className="flex min-h-[70vh] items-center justify-center">
          <Loader2 size={28} className="animate-spin text-[#E88A1E]" aria-hidden />
        </div>
      </main>
    );
  }

  const hasDeliveredAccess = (order: ApiOrder) => Boolean(order.vpn_link) ||
    (order.access_method === 'app' && ['active', 'delivered', 'fulfilled'].includes(order.status.toLowerCase()));
  // The admin-managed plan is authoritative when it uses the new manual app flow.
  const activePlan = customerPlan?.supplier_id || customerPlan?.access_method === 'app' ? customerPlan :
    orders.find(hasDeliveredAccess) ?? customerPlan;
  const manualApp = activePlan?.access_method === 'app';
  const activeApp = manualApp ? supplierApp(activePlan?.supplier_id) : undefined;
  const activeDetails = activePlan ? planDetails(activePlan) : null;
  const activeStatus = activePlan ? planStatusOf(activePlan) : null;
  const pendingHandoff = Boolean(manualApp && activePlan && !hasDeliveredAccess(activePlan) && activeStatus !== 'Expired');
  const activeExpiry = activePlan ? expiryInfo(activePlan) : null;
  const activeAccess = customerPlan?.supplier_id || customerPlan?.access_method === 'app'
    ? (hasDeliveredAccess(customerPlan) && planStatusOf(customerPlan) !== 'Expired' ? 1 : 0)
    : orders.filter(o => hasDeliveredAccess(o) && planStatusOf(o) !== 'Expired').length;

  return (
    <main className="customer-portal-shell min-h-screen bg-[#0A0A0C] pt-14 text-white md:pt-16">
      <div className="relative mx-auto w-full max-w-7xl px-4 pb-20 pt-8 sm:px-6 lg:px-8">
        <div className="relative">
          <header>
            <h1 className="text-[26px] font-extrabold tracking-tight text-white sm:text-[30px]">
              Dashboard
            </h1>
            <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-white/45">
              <UserCircle size={13} aria-hidden />
              <span className="min-w-0 truncate">{user.email}</span>
            </p>
            {customerPhone ? (
              <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-white/45">
                <Phone size={12} aria-hidden />
                <a
                  href={`tel:${customerPhone}`}
                  className="min-w-0 truncate transition-colors hover:text-[#E88A1E]"
                >
                  {customerPhone}
                </a>
              </p>
            ) : null}
          </header>

          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/[0.08] bg-[#151518] p-4 sm:p-5">
              <div className="flex items-center gap-2 text-white/40">
                <ShieldCheck size={14} aria-hidden />
                <span className="text-[10.5px] font-bold uppercase tracking-[0.12em]">
                  Active Plans
                </span>
              </div>
              <p className="mt-2 text-[26px] font-extrabold leading-none text-white">
                {activeAccess}
              </p>
              <p className="mt-1.5 text-[11.5px] leading-4 text-white/40">
                {activeAccess > 0 ? 'Currently active' : 'Buy a plan to activate service'}
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-[#151518] p-4 sm:p-5">
              <div className="flex items-center gap-2 text-white/40">
                <Gauge size={14} aria-hidden />
                <span className="text-[10.5px] font-bold uppercase tracking-[0.12em]">
                  Data Limit
                </span>
              </div>
              <p
                className={`mt-2 leading-none ${
                  activeDetails
                    ? 'text-[22px] font-extrabold text-white'
                    : 'text-[13px] font-semibold text-white/45'
                }`}
              >
                {activeDetails ? activeDetails.dataLimit : 'No data allowance'}
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-[#151518] p-4 sm:p-5">
              <div className="flex items-center gap-2 text-white/40">
                <CalendarClock size={14} aria-hidden />
                <span className="text-[10.5px] font-bold uppercase tracking-[0.12em]">
                  Account Status
                </span>
              </div>
              <p className="mt-2.5">
                {activeStatus === 'Active' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden />
                    Active
                  </span>
                ) : pendingHandoff || activeStatus === 'Expiring Soon' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-amber-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden />
                    Expiring Soon
                  </span>
                ) : activeStatus === 'Expired' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-red-400/25 bg-red-400/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-red-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-400" aria-hidden />
                    Expired
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-white/12 bg-white/[0.045] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white/55">
                    Inactive
                  </span>
                )}
              </p>
            </div>
          </div>

          <section className="mt-6" aria-live="polite">
            {ordersLoading && orders.length === 0 ? (
              <div className="flex items-center justify-center rounded-3xl border border-white/10 bg-[#151518]/60 py-16">
                <Loader2 size={24} className="animate-spin text-[#E88A1E]" aria-hidden />
              </div>
            ) : ordersError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-2xl border border-red-400/25 bg-red-400/10 p-4 text-[13px] text-red-300"
              >
                <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden />
                {ordersError}
              </div>
            ) : activePlan && activeDetails && activeExpiry ? (
              <article className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#151518]/80 p-6 backdrop-blur-xl sm:p-8">
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#E88A1E]/50 to-transparent"
                />
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/40">
                      {pendingHandoff ? 'Pending plan' : 'Active plan'}
                    </p>
                    <h2 className="mt-1.5 truncate text-[26px] font-extrabold tracking-tight text-white sm:text-[30px]">
                      {activePlan.plan_name}
                    </h2>
                    <p className="mt-1 text-[12.5px] text-white/40">
                      Started {formatDate(activePlan.created_at)}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide ${
                      activeStatus === 'Expired'
                        ? 'border-red-400/25 bg-red-400/10 text-red-300'
                        : pendingHandoff || activeStatus === 'Expiring Soon'
                          ? 'border-amber-400/25 bg-amber-400/10 text-amber-300'
                          : 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        activeStatus === 'Expired'
                          ? 'bg-red-400'
                          : pendingHandoff || activeStatus === 'Expiring Soon'
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                      }`}
                      aria-hidden
                    />
                    {pendingHandoff ? 'Pending handoff' : activeStatus}
                  </span>
                </div>

                <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
                    <div className="flex items-center gap-2 text-white/40">
                      <Gauge size={14} aria-hidden />
                      <span className="text-[11px] font-bold uppercase tracking-[0.12em]">
                        Data limit
                      </span>
                    </div>
                    <p className="mt-1.5 text-[17px] font-extrabold text-white">
                      {manualApp ? 'As confirmed with your plan' : activeDetails.dataLimit}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
                    <div className="flex items-center gap-2 text-white/40">
                      <CalendarClock size={14} aria-hidden />
                      <span className="text-[11px] font-bold uppercase tracking-[0.12em]">
                        Expiry
                      </span>
                    </div>
                    <p className="mt-1.5 text-[17px] font-extrabold text-white">
                      {activeExpiry.label}
                    </p>
                    {activeExpiry.detail ? (
                      <p className="mt-0.5 text-[12px] text-white/40">{activeExpiry.detail}</p>
                    ) : null}
                  </div>
                </div>

                {manualApp ? <div className="mt-6 rounded-2xl border border-white/10 bg-black/30 p-4">
                  <p className="font-bold text-white">VPN app access</p>
                  {activeStatus === 'Expired' || activePlan.status.toLowerCase() === 'expired' ? <p className="mt-2 text-sm text-white/60">Renew your plan before reconnecting.</p> : !hasDeliveredAccess(activePlan) ? <p className="mt-2 text-sm text-white/60">Your app login has not been delivered yet. Contact STEA VPN support for an update.</p> : <>
                    <p className="mt-2 text-sm leading-6 text-white/65">Download the assigned VPN app and use the individual login or PIN supplied separately by STEA VPN. Do not share your login with anyone.</p>
                    {activeApp && <a href={activeApp.url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#E88A1E] px-4 py-3 text-sm font-bold text-white">Download {activeApp.name} <ExternalLink size={14}/></a>}
                  </>}
                </div> : activePlan.vpn_link ? <div className="mt-6">
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-white/40">
                    VPN access link
                  </p>
                  <div className="mt-2 flex items-center gap-2 rounded-2xl border border-white/10 bg-black/30 px-3.5 py-2.5">
                    <code className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-white/65">
                      {activePlan.vpn_link}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyVpnLink(activePlan)}
                      aria-label="Copy VPN access link"
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-[12.5px] font-bold text-white/75 transition-colors hover:border-[#E88A1E]/40 hover:text-[#E88A1E]"
                    >
                      {copiedId === activePlan.id ? (
                        <>
                          <Check size={13} className="text-emerald-400" aria-hidden />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy size={13} aria-hidden />
                          Copy link
                        </>
                      )}
                    </button>
                  </div>
                  <div className="mt-3">
                    <a
                      href={activePlan.vpn_link ?? undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-[#E88A1E] px-5 text-[13.5px] font-bold text-white transition-all hover:bg-[#D07A16]"
                    >
                      Open VPN Access
                      <ExternalLink size={14} aria-hidden />
                    </a>
                  </div>
                </div> : <p className="mt-6 text-sm text-white/60">Your VPN access link has not been delivered yet.</p>}
              </article>
            ) : (
              <article className="rounded-3xl border border-white/10 bg-[#151518]/80 p-10 text-center backdrop-blur-xl">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-white/45">
                  <Package size={22} aria-hidden />
                </div>
                <h2 className="mt-4 text-[18px] font-bold text-white">No active plan found</h2>
                <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-5 text-white/50">
                  No active plan found for this account. Please contact support so we can set up
                  your VPN access.
                </p>
                <Link
                  href="/pricing"
                  className="mt-6 inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#E88A1E] px-6 text-[13.5px] font-bold text-white transition-all hover:bg-[#D07A16]"
                >
                  <ShoppingBag size={14} aria-hidden />
                  Visit the Shop
                  <ArrowUpRight size={14} aria-hidden />
                </Link>
              </article>
            )}
          </section>

          {orders.length > 0 ? (
            <section className="mt-10">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[18px] font-bold tracking-tight text-white">Order History</h2>
                <button
                  type="button"
                  onClick={() => void loadOrders()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-[12.5px] font-bold text-white/75 transition-colors hover:border-white/25 hover:text-white"
                >
                  <RefreshCw size={13} className={ordersLoading ? 'animate-spin' : ''} aria-hidden />
                  Refresh
                </button>
              </div>

              <div className="mt-4 overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#151518]/80">
                <table className="w-full min-w-[520px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-white/[0.07] text-[10px] font-bold uppercase tracking-[0.12em] text-white/35">
                      <th scope="col" className="px-4 py-3 font-bold sm:px-5">Date</th>
                      <th scope="col" className="px-4 py-3 font-bold sm:px-5">Plan</th>
                      <th scope="col" className="hidden px-4 py-3 text-right font-bold sm:table-cell sm:px-5">
                        Amount
                      </th>
                      <th scope="col" className="px-4 py-3 text-right font-bold sm:px-5">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((order) => {
                      const badge = statusStyle(order.status);
                      return (
                        <tr
                          key={order.id}
                          className="border-b border-white/[0.05] transition-colors last:border-0 hover:bg-white/[0.03]"
                        >
                          <td className="whitespace-nowrap px-4 py-3.5 text-[12.5px] text-white/55 sm:px-5">
                            {formatDate(order.created_at)}
                          </td>
                          <td className="px-4 py-3.5 sm:px-5">
                            <p className="text-[13px] font-semibold text-white/85">
                              {order.plan_name}
                            </p>
                            {order.plan_code ? (
                              <p className="mt-0.5 text-[11px] text-white/35">{order.plan_code}</p>
                            ) : null}
                          </td>
                          <td className="hidden whitespace-nowrap px-4 py-3.5 text-right text-[12.5px] font-semibold text-white/70 sm:table-cell sm:px-5">
                            {formatAmount(order)}
                          </td>
                          <td className="px-4 py-3.5 text-right sm:px-5">
                            <span
                              className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </main>
  );
}
