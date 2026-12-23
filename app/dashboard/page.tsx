'use client';

import {useTranslation} from '@/lib/i18n/I18nProvider';
import {localizeMessage} from '@/lib/i18n/uiMessages';
import LocalizedText from '@/components/i18n/LocalizedText';
import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { GUIDE_CLIENTS } from '@/lib/guide-videos';
import Link from 'next/link';
import PremiumAuth from '@/components/auth/PremiumAuth';
import { supplierApp } from '@/lib/vpn-app-downloads';
import {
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

function formatDate(value: string, locale = "en"): string {
  const date = parseDate(value);
  if (!date) return '—';
  if (locale === "zh-CN") return `${date.getUTCFullYear()}年${date.getUTCMonth()+1}月${date.getUTCDate()}日`;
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
  if (value === 'payment_review') return { label: 'Payment review', className: 'border-amber-400/25 bg-amber-400/10 text-amber-300' };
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
  const explicitAllowance = (order.plan_name || '').trim().match(/^(\d+(?:\.\d+)?)\s*(TB|GB|MB)(?:\s*(?:demo|data|plan))?$/i);
  if (explicitAllowance) return { dataLimit: `${explicitAllowance[1]} ${explicitAllowance[2].toUpperCase()}`, days: null };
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

function expiryInfo(order: ApiOrder, locale: string): { label: string; detail: string } {
  if (order.due_date) {
    const due = parseDate(order.due_date);
    if (due) {
      const daysLeft = Math.ceil((due.getTime() - Date.now()) / 86400000);
      return {
        label:
          daysLeft > 0
            ? locale === "zh-CN" ? `${formatDate(order.due_date, locale)}到期` : `Expires on ${formatDate(order.due_date)}`
            : locale === "zh-CN" ? `已于${formatDate(order.due_date, locale)}到期` : `Expired on ${formatDate(order.due_date)}`,
        detail:
          daysLeft > 0
            ? locale === "zh-CN" ? `剩余 ${daysLeft} 天` : `${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining`
            : locale === 'zh-CN' ? '续订以恢复访问' : 'Renew to restore access',
      };
    }
  }
  const { days } = planDetails(order);
  if (days === null) return { label: locale === 'zh-CN' ? '有效期待确认' : 'Validity to confirm', detail: locale === 'zh-CN' ? '请查看交付条款' : 'Check delivery terms' };
  const start = parseDate(order.created_at);
  if (!start) return { label: '—', detail: '' };
  const expiry = new Date(start.getTime() + days * 86400000);
  const daysLeft = Math.ceil((expiry.getTime() - Date.now()) / 86400000);
  return {
    label:
      daysLeft > 0
        ? locale === "zh-CN" ? `${formatDate(expiry.toISOString(), locale)}到期` : `Expires on ${formatDate(expiry.toISOString())}`
        : locale === 'zh-CN' ? '已到期' : 'Expired',
    detail:
      daysLeft > 0 ? locale === "zh-CN" ? `剩余 ${daysLeft} 天` : `${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining` : locale === 'zh-CN' ? '续订以恢复访问' : 'Renew to restore access',
  };
}

export default function DashboardPage() {
  const {locale} = useTranslation();
  const dataLabel = (value: string) => locale === "zh-CN" ? value.replace("/month", "/月").replace("One-Time", "一次性") : value;
  const [booted, setBooted] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [orders, setOrders] = useState<ApiOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [plansReady, setPlansReady] = useState(false);
  const [planError, setPlanError] = useState(false);
  const refreshing = useRef(false);
  const refreshedAt = useRef(0);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  /** Plan provisioned by the admin panel (customers table). */
  const [customerPlan, setCustomerPlan] = useState<ApiOrder | null>(null);
  /** Optional phone on file — only rendered when the admin has set one. */
  const [customerPhone, setCustomerPhone] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [climaxLogin,setClimaxLogin]=useState<{username:string;password:string}|null>(null);
  const [climaxBusy,setClimaxBusy]=useState(false),[climaxError,setClimaxError]=useState(false);
  useEffect(()=>{const hide=()=>{if(document.hidden)setClimaxLogin(null);};document.addEventListener('visibilitychange',hide);return()=>document.removeEventListener('visibilitychange',hide)},[]);
  useEffect(()=>{setClimaxLogin(null);setClimaxError(false);},[customerPlan?.id,customerPlan?.status,user?.email]);
  async function revealClimax(){if(climaxLogin){setClimaxLogin(null);return;}setClimaxBusy(true);setClimaxError(false);try{const r=await fetch('/api/me/climax-login',{credentials:'same-origin',cache:'no-store'});const d=await r.json();if(!r.ok||typeof d.username!=='string'||typeof d.password!=='string')throw Error();setClimaxLogin({username:d.username,password:d.password});}catch{setClimaxError(true);}finally{setClimaxBusy(false);}}

  const loadOrders = useCallback(async () => {
    setOrdersError(null);
    try {
      const response = await fetch('/api/orders', { credentials: 'same-origin', cache: 'no-store' });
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
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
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
    setPlanError(false);
    try {
      const response = await fetch('/api/me/plan', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (response.status === 401) { setAuthRequired(true); return; }
      if (!response.ok) throw new Error('Unable to refresh your plan.');
      const data = (await response.json().catch(() => null)) as
        | {
            customer?: {
              id: string;
              phone: string | null;
              name: string | null;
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
      if (!data || !('customer' in data)) throw new Error('Invalid plan response.');
      const c = data.customer;
      setCustomerPhone(c?.phone || null);
      setCustomerName(c?.name || null);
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
      // Keep the last successful plan visible during temporary network errors.
      setPlanError(true);
    }
  }, []);

  const refreshPlans = useCallback(async (force = false) => {
    if (refreshing.current || (!force && Date.now() - refreshedAt.current < 1500)) return;
    refreshing.current = true;
    setOrdersLoading(true);
    try { await Promise.all([loadOrders(), loadCustomerPlan()]); }
    finally {
      refreshedAt.current = Date.now();
      refreshing.current = false;
      setOrdersLoading(false);
      setPlansReady(true);
    }
  }, [loadOrders,loadCustomerPlan]);

  useEffect(() => {
    if (user) void refreshPlans(true);
  }, [user, refreshPlans]);

  // Refresh when the tab regains focus so a purchase completed in another
  // tab (or after returning from checkout) replaces the empty state with the
  // live plan automatically.
  useEffect(() => {
    if (!user) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshPlans();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [user, refreshPlans]);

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
    return <main className="customer-portal-shell min-h-screen bg-[#0A0A0C] pt-14 text-white md:pt-16">
      {/* Isolate authentication from the portal's direct-section layout overrides. */}
      <div className="mx-auto w-full" data-dashboard-auth>
        <PremiumAuth redirectTo="/dashboard/" mode="login"/>
      </div>
    </main>;
  }

  if (!booted || !user || !plansReady) {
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
  // The admin-managed subscription is authoritative for both delivery methods.
  // Fulfilled orders update that record; only fall back if no plan is assigned.
  const activePlan = customerPlan ?? orders.find(hasDeliveredAccess);
  const manualApp = activePlan?.access_method === 'app';
  const activeApp = manualApp ? supplierApp(activePlan?.supplier_id) : undefined;
  const activeDetails = activePlan ? planDetails(activePlan) : null;
  const activeStatus = activePlan ? planStatusOf(activePlan) : null;
  const pendingHandoff = Boolean(manualApp && activePlan && !hasDeliveredAccess(activePlan) && activeStatus !== 'Expired');
  const activeExpiry = activePlan ? expiryInfo(activePlan, locale) : null;
  const dataAllowance = activeDetails && activeDetails.dataLimit !== '—' ? dataLabel(activeDetails.dataLimit) : (locale === 'zh-CN' ? '待确认' : 'Not specified');
  const activeAccess = customerPlan
    ? (hasDeliveredAccess(customerPlan) && planStatusOf(customerPlan) !== 'Expired' ? 1 : 0)
    : orders.filter(o => hasDeliveredAccess(o) && planStatusOf(o) !== 'Expired').length;

  return (
    <main className="customer-portal-shell min-h-screen bg-[#0A0A0C] pt-14 text-white md:pt-16">
      <div className="relative mx-auto w-full max-w-7xl px-4 pb-20 pt-8 sm:px-6 lg:px-8">
        <div className="relative">
          <header>
            <h1 className="text-[26px] font-extrabold tracking-tight text-white sm:text-[30px]">
              <LocalizedText en={"Dashboard"} zh={"控制面板"} />
            </h1>
            {customerName&&<p className="mt-1 text-sm font-semibold text-white/80">{customerName}</p>}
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
                  <LocalizedText en={"Active Plans"} zh={"有效套餐"} />
                </span>
              </div>
              <p className="mt-2 text-[26px] font-extrabold leading-none text-white">
                {!activePlan && (ordersError || planError) ? "—" : activeAccess}
              </p>
              <p className="mt-1.5 text-[11.5px] leading-4 text-white/40">
                {activeAccess > 0 ? <LocalizedText en={"Currently active"} zh={"当前有效"} /> : !activePlan && (ordersError || planError) ? <LocalizedText en="Could not load status" zh="无法加载状态"/> : pendingHandoff ? <LocalizedText en="Awaiting delivery" zh="等待交付"/> : <LocalizedText en={"No active service"} zh={"暂无有效服务"} />}
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-[#151518] p-4 sm:p-5">
              <div className="flex items-center gap-2 text-white/40">
                <Gauge size={14} aria-hidden />
                <span className="text-[10.5px] font-bold uppercase tracking-[0.12em]">
                  <LocalizedText en={"Data Limit"} zh={"流量额度"} />
                </span>
              </div>
              <p
                className={`mt-2 leading-none ${
                  activeDetails
                    ? 'text-[22px] font-extrabold text-white'
                    : 'text-[13px] font-semibold text-white/45'
                }`}
              >
                {activeDetails ? dataAllowance : <LocalizedText en={"No data allowance"} zh={"暂无流量额度"} />}
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-[#151518] p-4 sm:p-5">
              <div className="flex items-center gap-2 text-white/40">
                <CalendarClock size={14} aria-hidden />
                <span className="text-[10.5px] font-bold uppercase tracking-[0.12em]">
                  <LocalizedText en={"Account Status"} zh={"账户状态"} />
                </span>
              </div>
              <p className="mt-2.5">
                {activeStatus === 'Active' && !pendingHandoff ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden />
                    <LocalizedText en={"Active"} zh={"有效"} />
                  </span>
                ) : pendingHandoff || activeStatus === 'Expiring Soon' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-amber-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden />
                    {pendingHandoff ? <LocalizedText en="Pending handoff" zh="待交付"/> : <LocalizedText en="Expiring Soon" zh="即将到期"/>}
                  </span>
                ) : activeStatus === 'Expired' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-red-400/25 bg-red-400/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-red-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-400" aria-hidden />
                    <LocalizedText en={"Expired"} zh={"已到期"} />
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-white/12 bg-white/[0.045] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white/55">
                    <LocalizedText en={"Inactive"} zh={"未激活"} />
                  </span>
                )}
              </p>
            </div>
          </div>

          <section className="mt-6" aria-live="polite">
            {(ordersError || planError) && <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-sm text-white/75"><span><LocalizedText en="Could not refresh all account details. Your last loaded details are kept below." zh="部分账户信息刷新失败，以下保留上次加载的信息。"/></span><button type="button" disabled={ordersLoading} onClick={()=>void refreshPlans(true)} className="inline-flex items-center gap-1 font-semibold text-[#E88A1E]"><RefreshCw size={14}/><LocalizedText en="Retry" zh="重试"/></button></div>}
            {activePlan && activeDetails && activeExpiry ? (
              <article className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#151518]/80 p-6 backdrop-blur-xl sm:p-8">
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#E88A1E]/50 to-transparent"
                />
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/40">
                      {pendingHandoff ? <LocalizedText en={"Pending plan"} zh={"待激活套餐"} /> : <LocalizedText en={"Active plan"} zh={"有效套餐"} />}
                    </p>
                    <h2 className="mt-1.5 truncate text-[26px] font-extrabold tracking-tight text-white sm:text-[30px]">
                      {activePlan.plan_name}
                    </h2>
                    <p className="mt-1 text-[12.5px] text-white/40">
                      <LocalizedText en={"Started"} zh={"开始日期"} /> {formatDate(activePlan.created_at, locale)}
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
                    {pendingHandoff ? <LocalizedText en={"Pending handoff"} zh={"待交付"} /> : localizeMessage(activeStatus || "", locale)}
                  </span>
                </div>

                <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
                    <div className="flex items-center gap-2 text-white/40">
                      <Gauge size={14} aria-hidden />
                      <span className="text-[11px] font-bold uppercase tracking-[0.12em]">
                        <LocalizedText en={"Data limit"} zh={"流量额度"} />
                      </span>
                    </div>
                    <p className="mt-1.5 text-[17px] font-extrabold text-white">
                      {manualApp ? <LocalizedText en={"As confirmed with your plan"} zh={"以确认的套餐为准"} /> : dataAllowance}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
                    <div className="flex items-center gap-2 text-white/40">
                      <CalendarClock size={14} aria-hidden />
                      <span className="text-[11px] font-bold uppercase tracking-[0.12em]">
                        <LocalizedText en={"Expiry"} zh={"有效期"} />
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
                  <p className="font-bold text-white"><LocalizedText en={"VPN app access"} zh={"VPN 应用访问"} /></p>
                  {activeStatus === 'Expired' || activePlan.status.toLowerCase() === 'expired' ? <p className="mt-2 text-sm text-white/60"><LocalizedText en={"Renew your plan before reconnecting."} zh={"请续订套餐后重新连接。"} /></p> : !hasDeliveredAccess(activePlan) ? <p className="mt-2 text-sm text-white/60"><LocalizedText en={"Your app login has not been delivered yet. Contact STEA VPN support for an update."} zh={"您的应用登录信息尚未交付，请联系 STEA VPN 客服查询进度。"} /></p> : <>
                    <p className="mt-2 text-sm leading-6 text-white/65"><LocalizedText en={"Download the assigned VPN app and use the individual login or PIN supplied separately by STEA VPN. Do not share your login with anyone."} zh={"下载指定的 VPN 应用，使用 STEA VPN 单独提供的登录信息或 PIN 码。请勿与他人共享登录信息。"} /></p>
                    {activePlan.supplier_id==='climax'&&<div className="mt-3 rounded-xl border border-orange-400/25 p-3">
                      <p className="text-xs leading-5 text-white/70"><LocalizedText en="This is your separate Climax Android app login, not your STEA VPN website password." zh="这是单独的 Climax 安卓应用登录信息，并非 STEA VPN 网站密码。"/></p>
                      <button type="button" disabled={climaxBusy} onClick={()=>void revealClimax()} className="mt-2 rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-orange-300">{climaxBusy?<Loader2 size={15} className="animate-spin"/>:climaxLogin?<LocalizedText en="Hide app login" zh="隐藏应用登录"/>:<LocalizedText en="Show my Climax login" zh="查看我的 Climax 登录"/>}</button>
                      {climaxError&&<p role="status" className="mt-2 text-xs text-white/70"><LocalizedText en="Your app login is not available yet. Contact support." zh="应用登录信息暂不可用，请联系客服。"/></p>}
                      {climaxLogin&&<div className="mt-3 grid gap-2">{([['Username','用户名',climaxLogin.username],['Password','密码',climaxLogin.password]] as const).map(([en,zh,value])=><div key={en} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 p-2"><div className="min-w-0"><p className="text-xs text-white/65"><LocalizedText en={en} zh={zh}/></p><code className="break-all text-sm text-white">{value}</code></div><button type="button" onClick={()=>void navigator.clipboard.writeText(value).catch(()=>{})} className="rounded-lg border border-white/15 px-2 py-1.5 text-xs"><LocalizedText en="Copy" zh="复制"/></button></div>)}</div>}
                    </div>}
                    {activeApp && <a href={activeApp.url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#E88A1E] px-4 py-3 text-sm font-bold text-white"><LocalizedText en={"Download"} zh={"下载"} /> {activeApp.name} <ExternalLink size={14}/></a>}
                  </>}
                </div> : activePlan.vpn_link ? <div className="mt-6">
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-white/40">
                    <LocalizedText en={"VPN access link"} zh={"VPN 访问链接"} />
                  </p>
                  <div className="mt-2 flex items-center gap-2 rounded-2xl border border-white/10 bg-black/30 px-3.5 py-2.5">
                    <code className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-white/65">
                      {activePlan.vpn_link}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyVpnLink(activePlan)}
                      aria-label={locale === "zh-CN" ? "复制 VPN 访问链接" : "Copy VPN access link"}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-[12.5px] font-bold text-white/75 transition-colors hover:border-[#E88A1E]/40 hover:text-[#E88A1E]"
                    >
                      {copiedId === activePlan.id ? (
                        <>
                          <Check size={13} className="text-emerald-400" aria-hidden />
                          <LocalizedText en={"Copied"} zh={"已复制"} />
                        </>
                      ) : (
                        <>
                          <Copy size={13} aria-hidden />
                          <LocalizedText en={"Copy link"} zh={"复制链接"} />
                        </>
                      )}
                    </button>
                  </div>
                  <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <h3 className="text-sm font-bold text-white"><LocalizedText en="Connect your device" zh="连接您的设备"/></h3>
                    <p className="mt-1 text-xs leading-5 text-white/60"><LocalizedText en="Copy your private setup link, then choose your device and follow its guide. Never share the link." zh="复制您的私人设置链接，选择设备并按照指南操作。请勿分享该链接。"/></p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-3" data-dashboard-setup-clients>
                      {GUIDE_CLIENTS.map(client=><Link key={client.id} href={`/guide/${client.id}/`} className="flex min-w-0 items-center gap-3 rounded-xl border border-white/10 p-3 transition-colors hover:border-[#E88A1E]/60">
                        <Image src={`/clients/${client.id==='ios'?'clash-plus':client.id}.webp`} width={38} height={38} alt="" className="shrink-0 object-contain"/>
                        <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-white">{client.app}</span><span className="block text-xs text-white/55">{locale==='zh-CN'?client.zhPlatform:client.platform}</span></span>
                        <ArrowUpRight size={14} className="shrink-0 text-[#E88A1E]" aria-hidden/>
                      </Link>)}
                    </div>
                    <Link href="/guide/" className="mt-3 inline-flex text-xs font-semibold text-[#E88A1E]"><LocalizedText en="All device guides, including Windows and Linux" zh="查看全部设备指南（含 Windows 和 Linux）"/></Link>
                  </div>
                </div> : <p className="mt-6 text-sm text-white/60"><LocalizedText en={"Your VPN access link has not been delivered yet."} zh={"您的 VPN 访问链接尚未交付。"} /></p>}
              </article>
            ) : (ordersError || planError) ? null : (
              <article className="rounded-3xl border border-white/10 bg-[#151518]/80 p-10 text-center backdrop-blur-xl">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-white/45">
                  <Package size={22} aria-hidden />
                </div>
                <h2 className="mt-4 text-[18px] font-bold text-white"><LocalizedText en={"No active plan found"} zh={"未找到有效套餐"} /></h2>
                <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-5 text-white/50">
                  <LocalizedText en={"No active plan found for this account. Please contact support so we can set up your VPN access."} zh={"此账户暂无有效套餐，请联系客服开通 VPN 服务。"} />
                </p>
                <Link
                  href="/pricing"
                  className="mt-6 inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#E88A1E] px-6 text-[13.5px] font-bold text-white transition-all hover:bg-[#D07A16]"
                >
                  <ShoppingBag size={14} aria-hidden />
                  <LocalizedText en={"Visit the Shop"} zh={"查看套餐"} />
                  <ArrowUpRight size={14} aria-hidden />
                </Link>
              </article>
            )}
          </section>

          {orders.length > 0 ? (
            <section className="mt-10">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[18px] font-bold tracking-tight text-white"><LocalizedText en={"Order History"} zh={"订单记录"} /></h2>
                <button
                  type="button"
                  onClick={() => void refreshPlans(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-[12.5px] font-bold text-white/75 transition-colors hover:border-white/25 hover:text-white"
                >
                  <RefreshCw size={13} className={ordersLoading ? 'animate-spin' : ''} aria-hidden />
                  <LocalizedText en={"Refresh"} zh={"刷新"} />
                </button>
              </div>

              <div className="mt-4 overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#151518]/80">
                <table className="w-full min-w-[520px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-white/[0.07] text-[10px] font-bold uppercase tracking-[0.12em] text-white/35">
                      <th scope="col" className="px-4 py-3 font-bold sm:px-5"><LocalizedText en={"Date"} zh={"日期"} /></th>
                      <th scope="col" className="px-4 py-3 font-bold sm:px-5"><LocalizedText en={"Plan"} zh={"套餐"} /></th>
                      <th scope="col" className="hidden px-4 py-3 text-right font-bold sm:table-cell sm:px-5">
                        <LocalizedText en={"Amount"} zh={"金额"} />
                      </th>
                      <th scope="col" className="px-4 py-3 text-right font-bold sm:px-5"><LocalizedText en={"Status"} zh={"状态"} /></th>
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
                            {formatDate(order.created_at, locale)}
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
                              {localizeMessage(badge.label, locale)}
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
