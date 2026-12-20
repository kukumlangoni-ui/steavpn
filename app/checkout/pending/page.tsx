'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Clock,
  CheckCircle2,
  Home,
  Mail,
  Copy,
  Check,
  ShieldCheck,
  CalendarClock,
  ArrowRight,
} from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { BILLING_OPTIONS, PLANS, formatPrice, type BillingCycle, type PlanId } from '@/lib/pricing';
import { useTranslation } from '@/lib/i18n/I18nProvider';

function PendingInner() {
  const router = useRouter();
  const search = useSearchParams();
  const { t } = useTranslation();
  const orderId = search?.get('order') ?? 'STEA00000000';
  const planId = (search?.get('plan') as PlanId | null) ?? '500gb';
  const cycle = (search?.get('cycle') as BillingCycle | null) ?? 'yearly';
  const safePlan = planId in PLANS ? (planId as PlanId) : '500gb';
  const safeCycle = BILLING_OPTIONS.some((b) => b.key === cycle) ? cycle : 'yearly';
  const plan = PLANS[safePlan];
  const price = plan.prices[safeCycle];
  const cycleLabel =
    safeCycle === 'monthly' ? t.pricing.monthly : safeCycle === 'quarterly' ? t.pricing.quarterly : t.pricing.yearly;

  const [copied, setCopied] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = setInterval(() => setElapsed(Math.round((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const secs = String(elapsed % 60).padStart(2, '0');

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(orderId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div className="min-h-screen bg-stea-bg-primary">
      <Header />
      <main className="pt-8 md:pt-14 pb-16 md:pb-20">
        <div className="mx-auto max-w-2xl px-5 md:px-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-3xl bg-white border border-stea-border shadow-stea-lg overflow-hidden"
          >
            {/* Top band */}
            <div className="bg-gradient-to-r from-stea-warning/15 via-amber-50 to-stea-primary/10 px-6 md:px-8 py-7 md:py-9 text-center relative overflow-hidden">
              <div className="absolute inset-0 opacity-40 pointer-events-none">
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'radial-gradient(ellipse 400px 200px at 50% 0%, rgba(232,138,30,0.22) 0%, transparent 70%)',
                  }}
                />
              </div>

              <motion.div
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.5, delay: 0.15, type: 'spring', stiffness: 220, damping: 18 }}
                className="relative mx-auto w-20 h-20 rounded-3xl bg-white shadow-stea-md flex items-center justify-center mb-4"
              >
                <div className="relative">
                  <span className="absolute inset-0 rounded-3xl bg-stea-warning/20 animate-ping-slow" />
                  <div className="relative w-14 h-14 rounded-2xl bg-gradient-to-br from-stea-warning to-stea-primary flex items-center justify-center shadow-stea-glow">
                    <Clock size={28} className="text-white" strokeWidth={2.2} />
                  </div>
                </div>
              </motion.div>

              <div className="relative inline-flex items-center gap-1.5 px-3 py-1 mb-3 rounded-full bg-stea-warning/15 border border-stea-warning/30 text-[11.5px] font-extrabold uppercase tracking-[0.12em] text-stea-warning">
                {t.checkoutPending.eyebrow}
              </div>
              <h1 className="relative text-[28px] md:text-[34px] font-bold tracking-tighter text-stea-text-primary mb-2">
                {t.checkoutPending.title}
              </h1>
              <p className="relative text-[15px] md:text-[16px] text-stea-text-secondary max-w-lg mx-auto">
                {t.checkoutPending.subtitle}
              </p>
            </div>

            <div className="p-6 md:p-8 space-y-6">
              {/* Elapsed */}
              <div className="rounded-2xl bg-stea-bg-secondary/80 border border-stea-border-subtle p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-stea-secure/10 text-stea-secure flex items-center justify-center">
                    <CalendarClock size={21} strokeWidth={2} />
                  </div>
                  <div>
                    <div className="text-[12px] uppercase tracking-wider font-bold text-stea-text-light mb-0.5">
                      {t.checkout.orderStatus}
                    </div>
                    <div className="text-[24px] font-mono font-bold tracking-tight text-stea-text-primary leading-none tabular-nums">
                      {mins}:{secs}
                    </div>
                  </div>
                </div>
                <div className="text-left sm:text-right">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-stea-warning/10 text-stea-warning text-[12.5px] font-bold border border-stea-warning/25">
                    <span className="relative flex w-2 h-2 mr-1">
                      <span className="absolute inline-flex w-full h-full rounded-full bg-stea-warning opacity-60 animate-ping-slow" />
                      <span className="relative inline-flex w-2 h-2 rounded-full bg-stea-warning" />
                    </span>
                    {t.checkout.processing}
                  </div>
                  <p className="text-[12.5px] text-stea-text-light mt-2">
                    {t.checkout.processingWait}
                  </p>
                </div>
              </div>

              {/* Order details card */}
              <div className="rounded-2xl border border-stea-border p-5 md:p-6 bg-white">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-[15px] font-bold text-stea-text-primary">
                    {t.checkout.orderNumber}
                  </h3>
                  <button
                    onClick={copyId}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stea-bg-secondary border border-stea-border-subtle text-[12px] font-semibold text-stea-text-secondary hover:text-stea-primary hover:border-stea-primary/40 transition-colors"
                  >
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                    {copied ? t.common.copied : orderId}
                  </button>
                </div>

                <dl className="divide-y divide-stea-border-subtle">
                  {[
                    { k: t.checkout.plan, v: `${plan.name} (${plan.gb} GB)` },
                    { k: t.checkout.billingCycle, v: cycleLabel },
                    {
                      k: t.checkout.features,
                      v: `${plan.features[0]} · ${plan.features[1]} · ${plan.features[3]}`,
                    },
                    { k: t.checkout.amountPaid, v: formatPrice(price), strong: true },
                  ].map((row) => (
                    <div
                      key={row.k}
                      className="grid grid-cols-[120px,1fr] sm:grid-cols-[160px,1fr] gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <dt className="text-[13px] text-stea-text-light">{row.k}</dt>
                      <dd
                        className={`text-[13.5px] sm:text-[14px] ${
                          row.strong
                            ? 'font-bold text-stea-primary text-[17px] sm:text-[18px]'
                            : 'text-stea-text-secondary'
                        }`}
                      >
                        {row.v}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              {/* Next steps */}
              <div className="rounded-2xl bg-stea-primary/[0.04] border border-stea-primary/20 p-5">
                <h3 className="flex items-center gap-2 text-[15px] font-bold text-stea-text-primary mb-3">
                  <ShieldCheck size={18} className="text-stea-primary" />
                  {t.checkout.stripeProcessingSecurely}
                </h3>
                <ol className="space-y-3">
                  {t.checkoutPending.steps.map((step: string, i: number) => (
                    <li key={i} className="flex items-start gap-2.5 text-[13.5px] text-stea-text-secondary">
                      <span className="mt-0.5 w-5 h-5 rounded-md bg-stea-primary/15 text-stea-primary text-[11px] font-bold flex items-center justify-center flex-shrink-0">
                        {i + 1}
                      </span>
                      <span>{step.replace(/^\d+\s+/, '')}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Action buttons */}
              <div className="grid sm:grid-cols-2 gap-3 pt-2">
                <Link
                  href="/"
                  className="btn-stea h-12 rounded-stea-lg bg-stea-bg-secondary text-stea-text-primary text-[14.5px] font-semibold border border-stea-border hover:border-stea-primary/40 hover:text-stea-primary"
                >
                  <Home size={16} />
                  {t.checkoutPending.ctaHome}
                </Link>
                <button
                  onClick={() => router.push('mailto:support@stea.vpn?subject=' + encodeURIComponent(`Order ${orderId} - Payment status inquiry`))}
                  className="btn-stea h-12 rounded-stea-lg bg-stea-text-primary text-white text-[14.5px] font-semibold hover:bg-stea-primary transition-colors"
                >
                  <Mail size={16} />
                  {t.support.cta || t.pricing.support}
                </button>
              </div>
            </div>

            {/* Bottom trust line */}
            <div className="px-6 md:px-8 pb-7 md:pb-9">
              <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 py-4 border-t border-stea-border-subtle text-[12.5px] text-stea-text-light">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 size={13} className="text-stea-connected" />
                  {t.checkout.orderNumber} · {orderId}
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck size={13} className="text-stea-secure" />
                  {t.checkout.stripeProcessingSecurely}
                </span>
              </div>
            </div>
          </motion.div>

          {/* Back to pricing */}
          <div className="mt-7 text-center">
            <Link
              href="/pricing"
              className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-stea-text-secondary hover:text-stea-primary transition-colors"
            >
              {t.pricing.browsePlans || 'Browse other plans'}
              <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function PendingPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-stea-bg-primary" />}>
      <PendingInner />
    </Suspense>
  );
}
