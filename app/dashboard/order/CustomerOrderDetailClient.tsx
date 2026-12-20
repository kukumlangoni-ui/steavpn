'use client';
import LocalizedText from '@/components/i18n/LocalizedText';

import {
  useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Clock,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  CreditCard,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import { masterApiFetch } from '@/lib/masterApi';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { formatMoney } from '@/lib/money';

interface Order {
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
  approved_at?: string | null;
  rejected_at?: string | null;
  admin_note?: string | null;
  customer_note?: string | null;
}

interface Payment {
  id: number;
  method?: string | null;
  provider?: string | null;
  external_payment_status?: string | null;
  payer_name?: string | null;
  payment_reference?: string | null;
  status: string;
  submitted_at?: string;
  admin_note?: string | null;
}

type Detail = { order: Order; payment: Payment | null } | null;

const STATUS_META: Record<string, { label: string; tone: string; Icon: typeof Clock }> = {
  pending_payment: { label: 'Pending Payment', tone: 'bg-blue-50 text-blue-700 border-blue-200', Icon: Clock },
  payment_review: { label: 'Payment Review', tone: 'bg-amber-50 text-amber-700 border-amber-200', Icon: Clock },
  approved: { label: 'Approved', tone: 'bg-green-50 text-green-700 border-green-200', Icon: CheckCircle2 },
  rejected: { label: 'Rejected', tone: 'bg-red-50 text-red-600 border-red-200', Icon: XCircle },
  cancelled: { label: 'Cancelled', tone: 'bg-gray-100 text-gray-600 border-gray-200', Icon: XCircle },
  expired: { label: 'Expired', tone: 'bg-gray-100 text-gray-500 border-gray-200', Icon: Clock },
};

const STRIPE_PAYMENT_STATUS_LABELS: Record<string, string> = {
  requires_payment_method: 'Awaiting payment method',
  requires_action: 'Additional confirmation required',
  processing: 'Processing',
  succeeded: 'Paid',
  canceled: 'Cancelled',
};

function customerPaymentStatusLabel(payment: Payment | null): string {
  if (!payment) return 'Not submitted';

  const providerStatus = String(payment.external_payment_status || '').toLowerCase();
  if (providerStatus && STRIPE_PAYMENT_STATUS_LABELS[providerStatus]) {
    return STRIPE_PAYMENT_STATUS_LABELS[providerStatus];
  }

  const status = String(payment.status || '').toLowerCase();
  if (status === 'verified') return 'Paid';
  if (status === 'payment_review' || status === 'submitted') return 'Under review';
  if (status === 'rejected') return 'Rejected';
  if (status === 'unpaid') return 'Awaiting payment';

  return status
    ? status.replaceAll('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase())
    : 'Not submitted';
}

export default function CustomerOrderDetailClient() {
  const router = useRouter();
  const search = useSearchParams();
  const rawId = search?.get('id') ?? '';
  const orderId = useMemo(() => (rawId && /^\d+$/.test(rawId) ? rawId : ''), [rawId]);
  const invalidId = rawId.length > 0 && orderId === '';
  const { t } = useTranslation();
  const copy = t.customerPortal;

  const [detail, setDetail] = useState<Detail>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (rawId === '' || invalidId) {
      setLoading(false);
      setNotFound(!invalidId && rawId === '');
      return;
    }
    setLoading(true);
    masterApiFetch(`/api/orders/${orderId}`)
      .then(async (res) => {
        if (res.status === 401) {
          router.replace('/login');
          return null;
        }
        if (res.status === 404) {
          setNotFound(true);
          return null;
        }
        const json = (await res.json()) as Detail;
        setDetail(json);
        return json;
      })
      .catch(() => {
        router.replace('/login');
      })
      .finally(() => setLoading(false));
  }, [orderId, rawId, invalidId, router]);

  // STEA_PAYMENT_REVIEW_LIVE_POLL
  // While payment is under review, silently check for an admin decision.
  // This updates the page without a browser refresh or loading-screen flash.
  useEffect(() => {
    if (!orderId || detail?.order?.status !== 'payment_review') return;

    let cancelled = false;

    const refreshPaymentStatus = async () => {
      try {
        const res = await masterApiFetch(`/api/orders/${orderId}`);

        if (res.status === 401) {
          if (!cancelled) router.replace('/login');
          return;
        }

        if (!res.ok) return;

        const json = (await res.json()) as Detail;

        if (!cancelled && json?.order) {
          setDetail(json);
        }
      } catch {
        // Keep the current page state on temporary network failure.
        // The next polling cycle will retry automatically.
      }
    };

    const interval = window.setInterval(refreshPaymentStatus, 5000);

    // Also check immediately when the customer returns to this tab.
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshPaymentStatus();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener(
        'visibilitychange',
        handleVisibilityChange
      );
    };
  }, [orderId, detail?.order?.status, router]);

  const statusMeta = detail?.order
    ? STATUS_META[detail.order.status] || STATUS_META.pending_payment
    : STATUS_META.pending_payment;
  const checkoutHref = detail?.order
    ? `/checkout/${encodeURIComponent(detail.order.plan_code)}?cycle=${encodeURIComponent(detail.order.billing_period)}`
    : '/pricing';

  if (loading) {
    return (
      <div className="min-h-screen bg-stea-bg-primary flex items-center justify-center">
        <div className="w-8 h-8 border-3 border-stea-primary/30 border-t-stea-primary rounded-full animate-spin" />
      </div>
    );
  }

  if (invalidId) {
    return (
      <div className="min-h-screen bg-stea-bg-primary">
        <main className="pt-8 pb-16 md:pt-12 md:pb-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6 text-center">
            <AlertCircle className="mx-auto text-stea-text-light mb-3" size={40} />
            <h1 className="text-2xl font-bold text-stea-text-primary mb-2">Invalid order reference</h1>
            <p className="text-sm text-stea-text-secondary mb-6">The order <code className="font-mono text-xs px-1 py-0.5 rounded bg-stea-bg-secondary">id</code> in the URL is not valid. Please open the order from your orders list.</p>
            <Link href="/dashboard/orders" className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-stea-primary text-white font-semibold">
              <ArrowLeft size={16} /> Back to Orders
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (rawId === '') {
    return (
      <div className="min-h-screen bg-stea-bg-primary">
        <main className="pt-8 pb-16 md:pt-12 md:pb-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6 text-center">
            <AlertCircle className="mx-auto text-stea-text-light mb-3" size={40} />
            <h1 className="text-2xl font-bold text-stea-text-primary mb-2">No order selected</h1>
            <p className="text-sm text-stea-text-secondary mb-6">Open an order from your orders list.</p>
            <Link href="/dashboard/orders" className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-stea-primary text-white font-semibold">
              <ArrowLeft size={16} /> Back to Orders
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (notFound || !detail?.order) {
    return (
      <div className="min-h-screen bg-stea-bg-primary">
        <main className="pt-8 pb-16 md:pt-12 md:pb-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6 text-center">
            <AlertCircle className="mx-auto text-stea-text-light mb-3" size={40} />
            <h1 className="text-2xl font-bold text-stea-text-primary mb-2">Order not found</h1>
            <p className="text-sm text-stea-text-secondary mb-6">This order may have been removed or you do not have access to view it.</p>
            <Link href="/dashboard/orders" className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-stea-primary text-white font-semibold">
              <ArrowLeft size={16} /> Back to Orders
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const order = detail.order;
  const payment = detail.payment;
  const StatusIcon = statusMeta.Icon;
  const paymentStatusLabel = customerPaymentStatusLabel(payment);

  return (
    <div className="min-h-screen bg-stea-bg-primary">
      <main className="pt-8 pb-16 md:pt-12 md:pb-20">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <Link href="/dashboard/orders" className="inline-flex items-center gap-2 text-sm font-semibold text-stea-text-secondary hover:text-stea-primary mb-6 transition">
            <ArrowLeft size={16} /> {copy.dashboard}
          </Link>

          <div className="rounded-3xl border border-stea-border bg-white p-6 shadow-stea-sm mb-6">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div>
                <div className="flex items-center gap-3 flex-wrap">
                  <h1 className="text-xl sm:text-2xl font-bold text-stea-text-primary font-mono">{order.order_number}</h1>
                  <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${statusMeta.tone}`}>
                    <StatusIcon size={12} /> {statusMeta.label}
                  </span>
                </div>
                <p className="text-sm text-stea-text-secondary mt-2">
                  {order.plan_name} · <span className="capitalize">{order.billing_period.replace('_', ' ')}</span>
                </p>
                <p className="text-xs text-stea-text-light mt-1">Created {new Date(order.created_at).toLocaleString()}</p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-xs font-semibold text-stea-text-light uppercase tracking-wider">Amount</p>
                <p className="text-2xl font-bold text-stea-text-primary">{formatMoney(order.amount, order.currency)}</p>
              </div>
            </div>

            {order.admin_note && order.status === 'rejected' && (
              <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
                <p className="font-semibold mb-0.5">Admin note</p>
                <p className="text-xs">{order.admin_note}</p>
              </div>
            )}
          </div>

          {order.status === 'approved' && (
            <div className="rounded-3xl border border-green-200 bg-green-50 p-6 shadow-stea-sm mb-6">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="text-green-600 flex-shrink-0 mt-0.5" size={24} />
                <div>
                  <h2 className="text-lg font-bold text-green-800">Subscription Activated</h2>
                  <p className="text-sm text-green-700 mt-1">
                    Your payment has been verified and your subscription is now ACTIVE. VPN device provisioning has been queued.
                  </p>
                  <Link href="/dashboard" className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-green-600 text-white text-sm font-semibold hover:bg-green-700">
                    {copy.dashboard} <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            </div>
          )}

          {order.status === 'rejected' && (
            <div className="rounded-3xl border border-red-200 bg-red-50 p-6 shadow-stea-sm mb-6">
              <div className="flex items-start gap-3">
                <XCircle className="text-red-600 flex-shrink-0 mt-0.5" size={24} />
                <div>
                  <h2 className="text-lg font-bold text-red-800">Payment Rejected</h2>
                  <p className="text-sm text-red-700 mt-1">
                    Your payment could not be verified. Please review the admin note above and create a new order to continue.
                  </p>
                  <Link href="/pricing" className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stea-primary text-white text-sm font-semibold hover:bg-stea-primary-hover">
                    {copy.choosePlan}
                  </Link>
                </div>
              </div>
            </div>
          )}

          {order.status === 'pending_payment' && (
            <div className="relative mb-6 overflow-hidden rounded-[28px] border border-white/10 bg-[#0B0E16] p-6 shadow-[0_26px_80px_rgba(0,0,0,0.28)] md:p-8">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(242,140,24,0.22),rgba(242,140,24,0)_68%)]"
              />

              <div className="relative">
                <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-stea-primary/25 bg-stea-primary/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-stea-primary">
                  <ShieldCheck size={13} />
                  Secure checkout
                </div>

                <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
                  <div className="max-w-2xl">
                    <h2 className="text-2xl font-bold tracking-tight text-white md:text-3xl">
                      Complete your payment
                    </h2>

                    <p className="mt-2 text-sm leading-6 text-white/60">
                      Complete this pending payment securely with the available payment methods.
                    </p>

                    <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
                        <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/35">
                          Order
                        </div>
                        <div className="mt-1 break-all font-mono text-sm font-semibold text-white/85">
                          {order.order_number}
                        </div>
                      </div>

                      <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
                        <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/35">
                          Plan
                        </div>
                        <div className="mt-1 text-sm font-semibold text-white/85">
                          {order.plan_name}
                        </div>
                        <div className="mt-0.5 text-xs capitalize text-white/45">
                          {order.billing_period.replace('_', ' ')}
                        </div>
                      </div>

                      <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
                        <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/35">
                          Amount
                        </div>
                        <div className="mt-1 text-xl font-bold text-white">
                          {formatMoney(order.amount, order.currency)}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="w-full lg:w-[310px]">
                    <Link
                      href={checkoutHref}
                      className="group inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#F28C18] to-[#EE7412] px-5 text-sm font-bold text-white shadow-[0_16px_42px_rgba(242,140,24,0.24)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_22px_54px_rgba(242,140,24,0.30)] focus:outline-none focus:ring-2 focus:ring-stea-primary/50 focus:ring-offset-2 focus:ring-offset-[#0B0E16] motion-reduce:transform-none"
                    >
                      <CreditCard size={17} />
                      Resume secure payment
                      <ArrowRight
                        size={16}
                        className="transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transform-none"
                      />
                    </Link>

                    <div className="mt-4 space-y-2 text-xs text-white/48">
                      <div className="flex items-center gap-2">
                        <ShieldCheck size={14} className="text-stea-primary" />
                        Secure checkout powered by Stripe
                      </div>

                      <div className="flex items-center gap-2">
                        <CheckCircle2 size={14} className="text-green-500" />
                        Automatic activation after verified payment
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {payment && (
            <div className="mb-6 rounded-3xl border border-stea-border bg-white p-6 shadow-stea-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-stea-text-light">
                Payment status
              </p>
              <p className="mt-1 text-base font-bold text-stea-text-primary">
                {paymentStatusLabel}
              </p>
            </div>
          )}

          {order.status === 'payment_review' && payment && (
            <div className="mb-8 overflow-hidden rounded-[28px] border border-stea-border bg-white shadow-stea-md">
              <div className="px-6 py-7 md:px-8 md:py-8">
                <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
                  <div className="flex items-start gap-4">
                    <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
                      <Clock size={26} strokeWidth={2.2} />
                    </div>

                    <div>
                      <div className="mb-2 inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">
                        <LocalizedText en="PAYMENT UNDER REVIEW" zh="付款审核中" />
                      </div>

                      <h2 className="text-2xl font-bold tracking-tight text-stea-text-primary">
                        We’re verifying your payment
                      </h2>

                      <p className="mt-2 max-w-2xl text-sm leading-6 text-stea-text-secondary">
                        Your payment has been submitted successfully. No further action is required right now.
                        Once verification is complete, your STEA VPN subscription will be activated automatically.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-stea-border-subtle bg-stea-bg-secondary/60 px-5 py-4 md:min-w-[190px]">
                    <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-stea-text-light">
                      Amount
                    </div>
                    <div className="mt-1 text-2xl font-bold text-stea-text-primary">
                      {formatMoney(order.amount, order.currency)}
                    </div>
                  </div>
                </div>

                <div className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="rounded-2xl border border-stea-connected/20 bg-stea-connected/5 p-4">
                    <div className="mb-2 flex items-center gap-2 text-stea-connected">
                      <CheckCircle2 size={17} strokeWidth={2.4} />
                      <span className="text-sm font-bold">Payment submitted</span>
                    </div>
                    <p className="text-xs text-stea-text-secondary">
                      We received your payment details successfully.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
                    <div className="mb-2 flex items-center gap-2 text-amber-700">
                      <Clock size={17} strokeWidth={2.4} />
                      <span className="text-sm font-bold">Verification</span>
                    </div>
                    <p className="text-xs text-stea-text-secondary">
                      Our team is confirming the transaction.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-stea-border bg-stea-bg-secondary/40 p-4 opacity-70">
                    <div className="mb-2 flex items-center gap-2 text-stea-text-secondary">
                      <ShieldCheck size={17} strokeWidth={2.2} />
                      <span className="text-sm font-bold">VPN activation</span>
                    </div>
                    <p className="text-xs text-stea-text-secondary">
                      Your subscription activates after approval.
                    </p>
                  </div>
                </div>

                <div className="mt-7 grid grid-cols-1 gap-4 border-t border-stea-border-subtle pt-6 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-stea-text-light">
                      Order
                    </div>
                    <div className="mt-1 break-all font-mono text-sm font-semibold text-stea-text-primary">
                      {order.order_number}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-stea-text-light">
                      Plan
                    </div>
                    <div className="mt-1 text-sm font-semibold text-stea-text-primary">
                      {order.plan_name} · {String(order.billing_period || '').replace('_', ' ')}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-stea-text-light">
                      Status
                    </div>
                    <div className="mt-1 text-sm font-semibold text-amber-700">
                      Under review
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-stea-text-light">
                      Reference
                    </div>
                    <div className="mt-1 text-sm font-semibold text-stea-text-primary">
                      {payment.payment_reference || 'Not provided'}
                    </div>
                  </div>
                </div>

                <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                  <Link
                    href="/dashboard"
                    className="inline-flex h-12 items-center justify-center rounded-xl bg-stea-primary px-5 text-sm font-semibold text-white shadow-stea-sm transition hover:bg-stea-primary-hover"
                  >
                    Back to Dashboard
                  </Link>

                  <Link
                    href="/support"
                    className="inline-flex h-12 items-center justify-center rounded-xl border border-stea-border bg-white px-5 text-sm font-semibold text-stea-text-primary transition hover:border-stea-primary/40 hover:text-stea-primary"
                  >
                    Contact Support
                  </Link>
                </div>
              </div>
            </div>
          )}

          {payment && (
            <div className="rounded-3xl border border-stea-border bg-white p-6 shadow-stea-sm">
              <h2 className="text-base font-bold text-stea-text-primary mb-4 flex items-center gap-2">
                <ShieldCheck className="text-stea-primary" size={18} /> Payment Record
              </h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs font-semibold text-stea-text-light uppercase tracking-wider">Method</dt>
                  <dd className="font-semibold text-stea-text-primary">
                    {payment.provider === 'stripe' ? 'Paid securely online' : 'Previous payment submission'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-stea-text-light uppercase tracking-wider">Status</dt>
                  <dd className="font-semibold text-stea-text-primary">
                    {paymentStatusLabel}
                  </dd>
                </div>
                {payment.provider === 'stripe' && (
                  <div>
                    <dt className="text-xs font-semibold text-stea-text-light uppercase tracking-wider">Processor</dt>
                    <dd className="font-semibold text-stea-text-primary">Stripe</dd>
                  </div>
                )}
                {payment.provider === 'stripe' && (
                  <div>
                    <dt className="text-xs font-semibold text-stea-text-light uppercase tracking-wider">Payment state</dt>
                    <dd className="font-semibold text-stea-text-primary">
                      {paymentStatusLabel}
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs font-semibold text-stea-text-light uppercase tracking-wider">Submitted</dt>
                  <dd className="font-semibold text-stea-text-primary">{payment.submitted_at ? new Date(payment.submitted_at).toLocaleString() : '—'}</dd>
                </div>
                {payment.provider !== 'stripe' && <div>
                  <dt className="text-xs font-semibold text-stea-text-light uppercase tracking-wider">Payer</dt>
                  <dd className="font-semibold text-stea-text-primary">{payment.payer_name || '—'}</dd>
                </div>}
                {payment.provider !== 'stripe' && <div>
                  <dt className="text-xs font-semibold text-stea-text-light uppercase tracking-wider">Reference</dt>
                  <dd className="font-mono font-semibold text-stea-text-primary break-all">{payment.payment_reference || '—'}</dd>
                </div>}
              </dl>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
