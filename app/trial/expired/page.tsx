'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import { Clock, ArrowRight, Check, Loader2 } from 'lucide-react';
import { PLANS, BILLING_OPTIONS, formatPrice } from '@/lib/pricing';
import Logo from '@/components/Logo';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { useCustomerAuth } from '@/lib/customerAuth';

function TrialExpiredInner() {
  const router = useRouter();
  const { t } = useTranslation();
  const searchParams = useSearchParams();
  const email = searchParams?.get('email') ?? null;

  const [selectedPlan, setSelectedPlan] = useState<keyof typeof PLANS>('500gb');
  const [cycle, setCycle] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');

  const { authenticated, refetch: authRefetch } = useCustomerAuth();

  // No email query param is fine (user could get here via
  // TRIAL_ALREADY_USED redirect from authenticated /trial/claim).  Don't
  // bounce away.

  const handleUpgrade = useCallback(
    async (e: React.MouseEvent) => {
      e.preventDefault();
      const destination = `/checkout/${selectedPlan}?cycle=${cycle}`;
      try {
        let authed = authenticated;
        if (authed === null) {
          const timeout = new Promise<boolean>((resolve) =>
            setTimeout(() => resolve(false), 280),
          );
          authed = await Promise.race([authRefetch(), timeout]);
        }
        if (!authed) {
          router.push(`/register?next=${encodeURIComponent(destination)}`);
        } else {
          router.push(destination);
        }
      } catch {
        router.push(`/register?next=${encodeURIComponent(destination)}`);
      }
    },
    [selectedPlan, cycle, authenticated, authRefetch, router],
  );

  const plan = PLANS[selectedPlan];
  const price = plan.prices[cycle];
  const cycleLabel = BILLING_OPTIONS.find((b) => b.key === cycle)?.label;

  return (
    <main className="min-h-screen bg-stea-bg-primary text-stea-text-primary">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-50 bg-white/90 backdrop-blur-xl border-b border-stea-border">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-14 md:h-16 flex items-center justify-between">
          <Logo href="/" />
          <a
            href="/pricing"
            className="btn-stea hidden sm:inline-flex h-9 px-4 rounded-xl bg-stea-primary text-white text-[13.5px] font-semibold shadow-stea-sm hover:bg-stea-primary-hover"
          >
            {t.nav.getVpn}
            <ArrowRight size={13} />
          </a>
        </div>
      </header>

      <section className="pt-28 pb-16 md:pt-36 md:pb-24 px-4 sm:px-6 lg:px-8">
        <div className="max-w-4xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="text-center mb-8"
          >
            <div className="inline-flex items-center gap-2 bg-stea-bg-secondary text-stea-text-secondary rounded-full px-4 py-1.5 border border-stea-border mb-5">
              <Clock size={16} />
              <span className="text-xs font-bold uppercase tracking-wide">{t.trialExpired.badge}</span>
            </div>

            <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold leading-tight mb-3">
              {t.trialExpired.title}
            </h1>
            <p className="text-base sm:text-lg text-stea-text-secondary max-w-xl mx-auto">
              {t.trialExpired.subtitle}
            </p>
          </motion.div>

          {/* Plan selector */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="bg-white rounded-2xl border border-stea-border p-5 sm:p-6 shadow-stea-md mb-6"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
              {(Object.keys(PLANS) as Array<keyof typeof PLANS>).map((key) => {
                const p = PLANS[key];
                const isSelected = selectedPlan === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedPlan(key)}
                    className={`relative rounded-xl border p-4 text-left transition-all ${
                      isSelected
                        ? 'border-stea-primary bg-stea-primary-light ring-1 ring-stea-primary'
                        : 'border-stea-border bg-white hover:border-stea-primary/40'
                    }`}
                  >
                    {p.popular && (
                      <span className="absolute -top-2.5 left-3 bg-stea-primary text-white text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide">
                        {t.trialExpired.mostPopular}
                      </span>
                    )}
                    <div className="text-sm font-bold text-stea-text-primary">{p.name}</div>
                    <div className="text-xs text-stea-text-secondary mt-1">{p.gb} GB / month</div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-2 mb-6">
              {BILLING_OPTIONS.map((opt) => {
                const isSelected = cycle === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setCycle(opt.key)}
                    className={`px-4 py-2 rounded-lg text-sm font-semibold border transition-all ${
                      isSelected
                        ? 'bg-stea-primary text-white border-stea-primary'
                        : 'bg-white text-stea-text-primary border-stea-border hover:border-stea-primary/40'
                    }`}
                  >
                    {opt.key === 'monthly' ? t.pricing.monthly : opt.key === 'quarterly' ? t.pricing.quarterly : t.pricing.yearly}
                  </button>
                );
              })}
            </div>

            <div className="flex items-end justify-between border-t border-stea-border pt-5">
              <div>
                <div className="text-sm text-stea-text-secondary mb-1">
                  {plan.name} · {cycleLabel}
                </div>
                <div className="text-3xl font-bold text-stea-text-primary">
                  {formatPrice(price)}
                </div>
              </div>
              <a
                href={`/checkout/${selectedPlan}/?cycle=${cycle}`}
                onClick={handleUpgrade}
                className="btn-stea h-11 px-6 rounded-xl bg-stea-primary text-white font-semibold shadow-stea-sm hover:bg-stea-primary-hover"
              >
                {t.trialExpired.upgradeNow}
                <ArrowRight size={15} />
              </a>
            </div>
          </motion.div>

          {/* Features */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            {t.trialExpired.features.map((feature: string) => (
              <div
                key={feature}
                className="flex items-center gap-2 text-sm text-stea-text-secondary"
              >
                <Check size={16} className="text-stea-connected flex-shrink-0" />
                <span>{feature}</span>
              </div>
            ))}
          </motion.div>
        </div>
      </section>
    </main>
  );
}

export default function TrialExpiredPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-stea-bg-primary flex items-center justify-center">
          <Loader2 size={28} className="animate-spin text-stea-primary" />
        </div>
      }
    >
      <TrialExpiredInner />
    </Suspense>
  );
}
