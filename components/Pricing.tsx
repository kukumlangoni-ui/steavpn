'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  Sparkles,
  ArrowRight,
  Crown,
  Shield,
  Star,
} from 'lucide-react';
import type { BillingCycle, PlanId } from '@/lib/pricing';
import { PLANS, BILLING_OPTIONS, formatPrice } from '@/lib/pricing';

export default function Pricing() {
  const [cycle, setCycle] = useState<BillingCycle>('monthly');

  const planOrder: PlanId[] = ['200gb', '500gb', '1000gb'];
  const planIcon = { '200gb': Shield, '500gb': Sparkles, '1000gb': Crown } as const;
  const planColor = {
    '200gb': 'stea-secure',
    '500gb': 'stea-primary',
    '1000gb': 'stea-connected',
  } as const;

  const savings = useMemo(() => {
    const order: PlanId[] = ['200gb', '500gb', '1000gb'];
    const out: Record<PlanId, string | null> = { '200gb': null, '500gb': null, '1000gb': null };
    if (cycle !== 'monthly') {
      for (const id of order) {
        const p = PLANS[id];
        const perMonthEq = Math.round(p.prices[cycle] / BILLING_OPTIONS.find((b) => b.key === cycle)!.cycles);
        const diff = p.prices.monthly - perMonthEq;
        if (diff > 0) {
          const pct = Math.round((diff / p.prices.monthly) * 100);
          out[id] = `Save ${pct}%`;
        }
      }
    }
    return out;
  }, [cycle]);

  return (
    <section id="pricing" className="py-20 md:py-28 bg-stea-bg-primary relative overflow-hidden">
      <div
        className="absolute inset-0 pointer-events-none opacity-70"
        style={{
          background:
            'radial-gradient(ellipse 700px 400px at 50% -10%, rgba(232,138,30,0.08) 0%, transparent 65%)',
        }}
      />

      <div className="relative mx-auto max-w-6xl px-5 md:px-8">
        {/* Header */}
        <div className="text-center max-w-2xl mx-auto mb-10 md:mb-12">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-stea-primary/10 text-stea-primary text-[13px] font-semibold mb-5">
            <Star size={14} />
            Simple pricing
          </div>
          <h2 className="text-[32px] md:text-[44px] font-bold tracking-tighter text-stea-text-primary mb-4">
            Choose Your Plan
          </h2>
          <p className="text-[16px] md:text-[17px] text-stea-text-secondary">
            Simple pricing. Upgrade or downgrade anytime.
          </p>

          {/* Billing toggle */}
          <div className="mt-8 inline-flex items-center p-1 rounded-2xl bg-white border border-stea-border">
            {BILLING_OPTIONS.map((b) => (
              <button
                key={b.key}
                onClick={() => setCycle(b.key)}
                className={`relative px-5 py-2.5 rounded-xl text-[14px] font-semibold transition-all ${
                  cycle === b.key
                    ? 'stea-brand-gradient-to-r text-white shadow-stea-sm'
                    : 'text-stea-text-secondary hover:text-stea-text-primary'
                }`}
              >
                {b.label}
                {b.key !== 'monthly' && cycle !== b.key && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded-md bg-stea-connected/15 text-stea-connected text-[11px] font-bold border border-stea-connected/20">
                    Best
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Plans grid */}
        <div className="grid md:grid-cols-3 gap-5 md:gap-6 max-w-5xl mx-auto">
          {planOrder.map((id) => {
            const plan = PLANS[id];
            const Icon = planIcon[id];
            const color = planColor[id];
            const price = plan.prices[cycle];
            return (
              <motion.div
                key={`${id}-${cycle}`}
                initial={{ opacity: 0, y: 22 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-30px' }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                className={`relative rounded-3xl border p-7 md:p-8 card-hover bg-white ${
                  plan.popular
                    ? 'border-stea-primary shadow-stea-xl md:-my-4 md:scale-[1.02] z-10'
                    : 'border-stea-border shadow-stea-sm'
                }`}
              >
                {plan.popular && (
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full stea-brand-gradient-to-r text-white text-[12px] font-bold">
                    <Sparkles size={12} />
                    Most Popular
                  </div>
                )}

                <div className="flex items-start justify-between mb-5">
                  <div>
                    <div className={`w-11 h-11 rounded-xl mb-4 flex items-center justify-center bg-${color}/10 text-${color}`}>
                      <Icon size={20} strokeWidth={2} />
                    </div>
                    <h3 className="text-[20px] font-bold text-stea-text-primary">{plan.name}</h3>
                  </div>
                  {savings[id] && (
                    <span className="px-2 py-0.5 rounded-md bg-stea-connected/10 text-stea-connected text-[11px] font-bold border border-stea-connected/20">
                      {savings[id]}
                    </span>
                  )}
                </div>

                {/* Price */}
                <div className="mb-6 pb-6 border-b border-stea-border-subtle">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={`${id}-${cycle}-price`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.25 }}
                      className="flex items-baseline gap-1"
                    >
                      <span className="text-[44px] md:text-[48px] font-bold tracking-tighter text-stea-text-primary leading-none">
                        {price}
                      </span>
                      <span className="text-[13px] text-stea-text-light ml-1">
                        / {cycle === 'monthly' ? 'mo' : cycle === 'quarterly' ? 'qtr' : 'yr'}
                      </span>
                    </motion.div>
                  </AnimatePresence>
                  {cycle !== 'monthly' && (
                    <p className="text-[12px] text-stea-text-light mt-1.5">
                      Billed {formatPrice(price)} {cycle === 'quarterly' ? 'every 3 months' : 'per year'}
                    </p>
                  )}
                </div>

                {/* CTA */}
                <Link
                  href={`/checkout/${id}?cycle=${cycle}`}
                  className={`btn-stea w-full h-12 rounded-stea-lg text-[15px] font-semibold mb-7 ${
                    plan.popular
                      ? 'stea-brand-gradient-to-r text-white shadow-stea-md hover:shadow-stea-lg'
                      : 'bg-stea-bg-secondary border border-stea-border text-stea-text-primary hover:border-stea-primary/40 hover:text-stea-primary'
                  }`}
                >
                  Buy Now
                  <ArrowRight size={15} />
                </Link>

                {/* Features */}
                <ul className="space-y-3">
                  {plan.features.map((f) => (
                    <li
                      key={f}
                      className="flex items-start gap-2.5 text-[14.5px] text-stea-text-secondary"
                    >
                      <CheckCircle2
                        size={17}
                        strokeWidth={2.4}
                        className={`text-${color} flex-shrink-0 mt-0.5`}
                      />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
