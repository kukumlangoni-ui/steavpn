'use client';
import {useAdminT} from '@/lib/admin/i18n';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  RefreshCw,
  ShoppingBag,
  Users,
} from 'lucide-react';
import AdminShell from '@/components/admin/AdminShell';
import {
  CardsSkeleton,
  ErrorNote,
  Pill,
  TableSkeleton,
  customerState,
  orderState,
} from '@/components/admin/ui';
import { daysUntil, formatDate, formatTimestamp } from '@/lib/admin/date';
import type { AdminCustomer, AdminOrder } from '@/lib/admin/types';

export default function AdminOverviewPage() {
  const tr=useAdminT();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [orders, setOrders] = useState<AdminOrder[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [customersRes, ordersRes] = await Promise.all([
        fetch('/api/admin/customers', { credentials: 'same-origin', cache: 'no-store' }),
        fetch('/api/admin/orders', { credentials: 'same-origin', cache: 'no-store' }),
      ]);
      if (customersRes.status === 401 || ordersRes.status === 401) {
        router.replace('/admin/login/');
        return;
      }
      const customersData = (await customersRes.json().catch(() => null)) as
        | { customers?: AdminCustomer[]; error?: string }
        | null;
      const ordersData = (await ordersRes.json().catch(() => null)) as
        | { orders?: AdminOrder[]; error?: string }
        | null;
      if (!customersRes.ok) throw new Error(customersData?.error || 'Unable to load customers.');
      if (!ordersRes.ok) throw new Error(ordersData?.error || 'Unable to load orders.');
      setCustomers(customersData?.customers ?? []);
      setOrders(ordersData?.orders ?? []);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Unable to load the overview.');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  const expiring = customers
    .filter((customer) => {
      const daysLeft = daysUntil(customer.due_date);
      return daysLeft !== null && daysLeft >= 0 && daysLeft <= 3;
    })
    .sort((a, b) => (a.due_date || '').localeCompare(b.due_date || ''));
  const expired = customers.filter((customer) => {
    const daysLeft = daysUntil(customer.due_date);
    return daysLeft !== null && daysLeft < 0;
  });
  const active = Math.max(0, customers.length - expiring.length - expired.length);
  const pendingOrders = orders.filter((order) =>
    ['paid', 'pending', 'processing'].includes(order.status.toLowerCase()),
  );

  const stats = [
    { label: 'Customers', value: customers.length, icon: Users, tone: 'text-white' },
    { label: 'Active', value: active, icon: Users, tone: 'text-emerald-300' },
    { label: 'Expiring soon', value: expiring.length, icon: Bell, tone: 'text-[#FB923C]' },
    { label: 'Expired', value: expired.length, icon: AlertTriangle, tone: 'text-red-300' },
    { label: 'Pending orders', value: pendingOrders.length, icon: ShoppingBag, tone: 'text-amber-300' },
  ];

  return (
    <AdminShell
      title={tr("Overview")}
      description={tr("Everything happening across your reseller business at a glance.")}
    >
      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} />
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-4" aria-busy="true">
          <CardsSkeleton />
          <TableSkeleton rows={5} columns={4} />
        </div>
      ) : (
        <>
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-[12.5px] font-bold text-white/70 transition-colors hover:border-white/25 hover:text-white"
            >
              <RefreshCw size={13} aria-hidden />
              {tr("Refresh")}
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {stats.map((stat) => {
              const Icon = stat.icon;
              return (
                <div
                  key={stat.label}
                  className="rounded-2xl border border-white/10 bg-[#121214] px-4 py-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/40">
                      {tr(stat.label)}
                    </p>
                    <Icon size={14} className="text-white/25" aria-hidden />
                  </div>
                  <p className={`mt-1.5 text-[24px] font-extrabold leading-none ${stat.tone}`}>
                    {stat.value}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
            <section className="rounded-2xl border border-white/10 bg-[#121214]">
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <Bell size={15} className="text-[#FB923C]" aria-hidden />
                  <h2 className="text-[14px] font-bold text-white">{tr("Expiring soon")}</h2>
                  <Pill tone="orange">{expiring.length}</Pill>
                </div>
                <Link
                  href="/admin/reminders/"
                  className="inline-flex items-center gap-1 text-[12px] font-bold text-[#FB923C] transition-colors hover:text-[#F97316]"
                >
                  {tr("Reminders")}
                  <ArrowUpRight size={12} aria-hidden />
                </Link>
              </div>
              {expiring.length === 0 ? (
                <p className="px-5 py-8 text-center text-[12.5px] text-white/35">
                  {tr("No subscriptions expire in the next 3 days.")}
                </p>
              ) : (
                <ul className="divide-y divide-white/[0.05]">
                  {expiring.slice(0, 5).map((customer) => {
                    const state = customerState(customer);
                    return (
                      <li
                        key={customer.id}
                        className="flex items-center justify-between gap-3 px-5 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-white">
                            {customer.name || customer.email}
                          </p>
                          <p className="truncate text-[11.5px] text-white/35">
                            {customer.email} {tr("· due")} {formatDate(customer.due_date)}
                          </p>
                        </div>
                        <Pill tone={state.tone}>
                          {state.daysLeft === 0 ? tr("Due today") : tr(`${state.daysLeft}d left`)}
                        </Pill>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#121214]">
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <ShoppingBag size={15} className="text-emerald-300" aria-hidden />
                  <h2 className="text-[14px] font-bold text-white">{tr("Recent orders")}</h2>
                </div>
                <Link
                  href="/admin/orders/"
                  className="inline-flex items-center gap-1 text-[12px] font-bold text-[#FB923C] transition-colors hover:text-[#F97316]"
                >
                  {tr("All orders")}
                  <ArrowUpRight size={12} aria-hidden />
                </Link>
              </div>
              {orders.length === 0 ? (
                <p className="px-5 py-8 text-center text-[12.5px] text-white/35">
                  {tr("No orders yet. Dodo Payments orders appear here automatically.")}
                </p>
              ) : (
                <ul className="divide-y divide-white/[0.05]">
                  {orders.slice(0, 5).map((order) => {
                    const state = orderState(order);
                    return (
                      <li
                        key={order.id}
                        className="flex items-center justify-between gap-3 px-5 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-white">
                            {order.plan_name}
                          </p>
                          <p className="truncate text-[11.5px] text-white/35">
                            {order.email} · {formatTimestamp(order.created_at)}
                          </p>
                        </div>
                        <Pill tone={state.tone}>{tr(state.label)}</Pill>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </AdminShell>
  );
}
