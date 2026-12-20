'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ShoppingBag,
  XCircle,
} from 'lucide-react';
import CustomerPortalShell from '@/components/customer/CustomerPortalShell';
import {
  DashboardLoading,
  DashboardPageHeader,
  EmptyState,
  StatusBadge,
} from '@/components/customer/DashboardUi';
import { dedupedFetch } from '@/lib/apiDedup';
import { formatMoney } from '@/lib/money';
import { useDashboard } from '@/lib/useDashboard';

interface OrderItem {
  id: number;
  order_number: string;
  plan_name: string;
  plan_code: string;
  billing_period: string;
  amount: number;
  currency: string;
  status: string;
  payment_status: string;
  created_at: string;
}
function orderTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'approved') return 'success';
  if (status === 'pending_payment' || status === 'payment_review') return 'warning';
  if (status === 'rejected' || status === 'cancelled' || status === 'expired') return 'danger';
  return 'neutral';
}

function orderIcon(status: string) {
  if (status === 'approved') return <CheckCircle2 size={10} />;
  if (status === 'rejected' || status === 'cancelled' || status === 'expired') return <XCircle size={10} />;
  return <Clock size={10} />;
}

export default function CustomerOrdersPage() {
  const router = useRouter();
  const dashboard = useDashboard();
  const email = dashboard.data?.user?.email ?? '';
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [showAllOrders, setShowAllOrders] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const ordersRes = await dedupedFetch('/api/orders', { private: true });
        if (ordersRes.status === 401) {
          router.replace('/login');
          return;
        }
        if (!cancelled) {
          const ordersJson = await ordersRes.json().catch(() => []);
          setOrders(Array.isArray(ordersJson) ? ordersJson : []);
        }
      } catch {
        if (!cancelled) setOrders([]);
      } finally {
        if (!cancelled) setOrdersLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const loading =
    dashboard.loading ||
    (dashboard.data === null && dashboard.error === null) ||
    ordersLoading;

  const initialOrderCount = 5;
  const visibleOrders = showAllOrders
    ? orders
    : orders.slice(0, initialOrderCount);
  const hiddenOrderCount = Math.max(
    0,
    orders.length - initialOrderCount,
  );

  return (
    <CustomerPortalShell email={String(email || '')}>
      <DashboardPageHeader
        eyebrow="Purchase History"
        title="Orders"
        subtitle="Order ID, plan, amount, status and date."
        action={
          <Link
            href="/pricing"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-stea-primary px-5 text-sm font-bold text-white transition hover:bg-stea-primary-hover"
          >
            New Order
            <ArrowRight size={15} />
          </Link>
        }
      />

      {loading ? (
        <DashboardLoading label="Loading orders" />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="No orders yet"
          body="Choose a plan when you are ready."
          href="/pricing"
          actionLabel="Choose a Plan"
        />
      ) : (
        <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#0d111c] shadow-stea-sm">
          {visibleOrders.map((order) => {
            const needsPayment = order.status === 'pending_payment';
            return (
              <article
                key={order.id}
                className="grid gap-3 border-b border-white/10 p-4 last:border-b-0 sm:grid-cols-[1fr_auto_auto] sm:items-center sm:p-5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-mono text-sm font-black text-white">
                      {order.order_number}
                    </p>
                    <StatusBadge tone={orderTone(order.status)}>
                      {orderIcon(order.status)}
                      {order.status.replaceAll('_', ' ')}
                    </StatusBadge>
                  </div>
                  <p className="mt-1 truncate text-sm text-white/48">
                    {order.plan_name} · {order.billing_period} ·{' '}
                    {order.created_at ? new Date(order.created_at).toLocaleDateString() : 'Date unavailable'}
                  </p>
                </div>

                <p className="text-lg font-black text-white">
                  {formatMoney(order.amount, order.currency)}
                </p>

                <Link
                  href={
                    needsPayment && order.plan_code
                      ? `/checkout/${encodeURIComponent(order.plan_code)}?cycle=${encodeURIComponent(order.billing_period)}`
                      : `/dashboard/order?id=${order.id}`
                  }
                  className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-black transition ${
                    needsPayment
                      ? 'bg-stea-primary text-white hover:bg-stea-primary-hover'
                      : 'border border-white/10 bg-white/[0.035] text-white/70 hover:border-stea-primary/35 hover:text-stea-primary'
                  }`}
                >
                  {needsPayment ? 'Complete Payment' : order.status === 'payment_review' ? 'View Status' : 'View Order'}
                  <ArrowRight size={13} />
                </Link>
              </article>
            );
          })}

          {orders.length > initialOrderCount && (
            <div className="flex justify-center border-t border-white/10 p-3 sm:p-4">
              <button
                type="button"
                onClick={() => setShowAllOrders((current) => !current)}
                aria-expanded={showAllOrders}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-5 text-xs font-black text-white/70 transition hover:border-stea-primary/35 hover:bg-white/[0.055] hover:text-stea-primary"
              >
                {showAllOrders ? (
                  <>
                    Show less
                    <ChevronUp size={14} />
                  </>
                ) : (
                  <>
                    Show {hiddenOrderCount} more
                    <ChevronDown size={14} />
                  </>
                )}
              </button>
            </div>
          )}
        </section>
      )}
    </CustomerPortalShell>
  );
}
