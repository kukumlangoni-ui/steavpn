'use client';

import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Ban,
  Crown,
  Database,
  Globe,
  Headphones,
  Loader2,
  MonitorSmartphone,
  Shield,
  Tv,
  Unlock,
  Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

type TabId = 'monthly' | 'yearly' | 'data-saver';

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: 'monthly', label: 'Monthly Plans' },
  { id: 'yearly', label: 'Yearly Plans' },
  { id: 'data-saver', label: 'Data Saver (One-Time)' },
];

interface Feature {
  icon: LucideIcon;
  title: string;
  text: string;
}

interface Plan {
  code: string;
  name: string;
  priceCny: number;
  note: string;
  productId: string;
  features: Feature[];
  badge?: string;
  featured?: boolean;
  primary?: boolean;
  cta?: string;
}

type Currency = 'CNY' | 'USD' | 'AED' | 'TZS';

const CURRENCIES: ReadonlyArray<{ id: Currency; label: string }> = [
  { id: 'CNY', label: 'CNY ¥' },
  { id: 'USD', label: 'USD $' },
  { id: 'AED', label: 'AED' },
  { id: 'TZS', label: 'TZS' },
];

// Static display conversion rates, pegged to the CNY product price.
const RATES: Record<Currency, number> = { CNY: 1, USD: 0.14, AED: 0.517, TZS: 355 };

function formatPrice(priceCny: number, currency: Currency): string {
  const value = priceCny * RATES[currency];
  switch (currency) {
    case 'CNY':
      return `¥${value.toFixed(2)}`;
    case 'USD':
      return `$${value.toFixed(2)}`;
    case 'AED':
      return `${value.toFixed(2)} د.إ`;
    case 'TZS':
      return `TSh ${Math.round(value).toLocaleString('en-US')}`;
  }
}

const PLANS: Record<TabId, ReadonlyArray<Plan>> = {
  monthly: [
    {
      code: 'lite-monthly',
      name: 'Lite Monthly',
      priceCny: 5.99,
      note: 'per month',
      productId: 'pdt_0NtRkdLOhh4CppcjmyLXS',
      features: [
        {
          icon: Zap,
          title: '60GB Monthly Data',
          text: 'Perfect for light browsing, emails, and social media.',
        },
        {
          icon: Globe,
          title: 'Global Access',
          text: 'Connect to high-speed servers worldwide.',
        },
        {
          icon: Unlock,
          title: 'ChatGPT Unlocked',
          text: 'Full access to AI tools.',
        },
        {
          icon: Tv,
          title: 'HD Streaming',
          text: 'Watch Netflix and YouTube in HD.',
        },
        {
          icon: MonitorSmartphone,
          title: 'Multi-Device',
          text: 'Works on phone, laptop, and tablet.',
        },
      ],
    },
    {
      code: 'basic-monthly',
      name: 'Basic Monthly',
      priceCny: 9.99,
      note: 'per month',
      productId: 'pdt_0NtRkl9xUC9xfn1S03EHx',
      features: [
        {
          icon: Zap,
          title: '250GB Monthly Data',
          text: 'Generous data for daily work and HD streaming.',
        },
        {
          icon: Globe,
          title: 'Global Access',
          text: 'Premium high-speed servers.',
        },
        {
          icon: Unlock,
          title: 'ChatGPT Unlocked',
          text: 'Unrestricted AI access.',
        },
        {
          icon: Tv,
          title: 'Full HD Streaming',
          text: 'Buffer-free Netflix and YouTube.',
        },
        {
          icon: Headphones,
          title: 'Priority Support',
          text: 'Faster customer service response.',
        },
      ],
      featured: true,
      badge: '🔥 MOST POPULAR',
    },
    {
      code: 'advanced-monthly',
      name: 'Advanced Monthly',
      priceCny: 14.99,
      note: 'per month',
      productId: 'pdt_0NtRktJsee8iVGHhqGb8w',
      features: [
        {
          icon: Zap,
          title: '500GB Monthly Data',
          text: 'Massive data for heavy 4K streaming and gaming.',
        },
        {
          icon: Globe,
          title: 'Global Access',
          text: 'Ultra-fast servers.',
        },
        {
          icon: Unlock,
          title: 'ChatGPT Unlocked',
          text: 'Professional AI tool access.',
        },
        {
          icon: Tv,
          title: '4K Streaming',
          text: 'Support for 4K and 8K video.',
        },
        {
          icon: Crown,
          title: 'Dedicated Support',
          text: 'VIP priority help.',
        },
      ],
    },
    {
      code: '3-months',
      name: '3 Months',
      priceCny: 27.99,
      note: 'for 3 months',
      productId: 'pdt_0NtRjuPsXz5LEEpLFlbLB',
      features: [
        {
          icon: Zap,
          title: '120GB Data / Month',
          text: 'High-speed data for 3 full months.',
        },
        {
          icon: Globe,
          title: 'Global Access',
          text: 'Stable connections worldwide.',
        },
        {
          icon: Unlock,
          title: 'ChatGPT Unlocked',
          text: 'Bypass regional blocks for AI tools.',
        },
        {
          icon: Tv,
          title: '4K Streaming',
          text: 'Stunning 4K resolution.',
        },
        {
          icon: Shield,
          title: 'Save 7%',
          text: 'Better value than paying monthly.',
        },
      ],
    },
  ],
  yearly: [
    {
      code: 'pro-yearly',
      name: '1 Year Pro',
      priceCny: 49.99,
      note: 'per year',
      productId: 'pdt_0NtRk3mQymdgobqLMu3fi',
      features: [
        {
          icon: Zap,
          title: '120GB Data / Month',
          text: 'You get 120GB of high-speed data every single month.',
        },
        {
          icon: Globe,
          title: 'Global Access',
          text: 'Stable connections worldwide.',
        },
        {
          icon: Unlock,
          title: 'ChatGPT Unlocked',
          text: 'Bypass regional blocks for AI tools.',
        },
        {
          icon: Tv,
          title: '4K Streaming',
          text: 'Stunning 4K resolution.',
        },
        {
          icon: Shield,
          title: 'Unbeatable Value',
          text: 'Best price for everyday users.',
        },
      ],
    },
    {
      code: 'ultra-yearly',
      name: '1 Year Ultra',
      priceCny: 89.99,
      note: 'per year',
      productId: 'pdt_0NtRkDAMip01NKpLq1oKI',
      features: [
        {
          icon: Zap,
          title: '500GB Data / Month',
          text: 'Massive data for heavy 4K streaming and downloads.',
        },
        {
          icon: Globe,
          title: 'Global Access',
          text: 'Priority routing for ultra-low ping.',
        },
        {
          icon: Unlock,
          title: 'ChatGPT Unlocked',
          text: 'Full access to all AI tools.',
        },
        {
          icon: Tv,
          title: '4K / 8K Streaming',
          text: 'Buffer-free video on all devices.',
        },
        {
          icon: Crown,
          title: 'Unlimited Devices',
          text: 'Connect as many devices as you want.',
        },
      ],
      featured: true,
      badge: '⭐ BEST VALUE',
    },
    {
      code: 'enterprise-yearly',
      name: '1 Year Enterprise',
      priceCny: 149.99,
      note: 'per year',
      productId: 'pdt_0NtRkOEXa96GfUQjuzSlu',
      features: [
        {
          icon: Zap,
          title: '1000GB (1TB) Data / Month',
          text: 'Our highest data limit for extreme usage.',
        },
        {
          icon: Globe,
          title: 'Global Access',
          text: 'Enterprise-grade high-speed servers.',
        },
        {
          icon: Unlock,
          title: 'ChatGPT Unlocked',
          text: 'Unrestricted AI access for teams.',
        },
        {
          icon: Tv,
          title: 'Extreme Streaming',
          text: '4K/8K on multiple devices.',
        },
        {
          icon: Crown,
          title: 'Best for Teams/Families',
          text: 'Share the connection with your family or business.',
        },
      ],
    },
  ],
  'data-saver': [
    {
      code: 'data-saver',
      name: 'Data Saver One-Time',
      priceCny: 69.99,
      note: 'one-time payment',
      productId: 'pdt_0NtRkVcaScqUss5ZVHNXm',
      features: [
        {
          icon: Database,
          title: '1000GB (1TB) Total Data',
          text: 'Never expires. Use it at your own pace.',
        },
        {
          icon: Ban,
          title: 'No Monthly Bills',
          text: 'Pay once and forget about it.',
        },
        {
          icon: Globe,
          title: 'Global Access',
          text: 'High-speed servers anywhere.',
        },
        {
          icon: Unlock,
          title: 'ChatGPT Unlocked',
          text: 'Bypass restrictions for AI tools.',
        },
        {
          icon: Tv,
          title: '4K Streaming',
          text: 'Enjoy Netflix, Disney+, and YouTube.',
        },
        {
          icon: MonitorSmartphone,
          title: 'Unlimited Devices',
          text: 'Use it on all your devices.',
        },
      ],
      primary: true,
      cta: 'Buy One-Time Plan',
    },
  ],
};

export default function PricingPlans() {
  const [tab, setTab] = useState<TabId>('yearly');
  const [currency, setCurrency] = useState<Currency>('CNY');
  const [payingCode, setPayingCode] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [authToast, setAuthToast] = useState<string | null>(null);
  const reduceMotion = useReducedMotion();

  function goToLogin() {
    setAuthToast('Please sign in to purchase a plan.');
    window.setTimeout(() => {
      window.location.href = `/login/?next=${encodeURIComponent('/pricing/')}&notice=purchase`;
    }, 1400);
  }

  async function handleSelectPlan(plan: Plan) {
    if (payingCode) return;
    setPayError(null);
    setPayingCode(plan.code);
    try {
      // Auth gate: purchases require a customer session.
      const me = await fetch('/api/auth/me', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (me.status === 401) {
        goToLogin();
        return;
      }
      if (!me.ok) {
        throw new Error('Unable to verify your session. Please try again.');
      }

      const response = await fetch('/api/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ productId: plan.productId }),
      });
      const data = (await response.json().catch(() => null)) as
        | { checkout_url?: string; error?: string; login_required?: boolean }
        | null;
      if (response.status === 401 && data?.login_required) {
        goToLogin();
        return;
      }
      if (!response.ok || !data?.checkout_url) {
        throw new Error(data?.error || 'Unable to start checkout. Please try again.');
      }
      window.location.href = data.checkout_url;
    } catch (error) {
      setPayError(
        error instanceof Error && error.message
          ? error.message
          : 'Unable to start checkout. Please try again.'
      );
      setPayingCode(null);
    }
  }

  const plans = PLANS[tab];
  const singleCard = plans.length === 1;
  const fourCards = plans.length === 4;

  return (
    <section className="relative isolate overflow-hidden bg-[#0A0A0C] px-4 pb-16 pt-24 sm:px-6 sm:pb-20 sm:pt-28 lg:px-8 lg:pb-24 lg:pt-32">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent"
      />

      <div className="relative mx-auto w-full max-w-[1200px]">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-[34px] font-extrabold leading-[1.05] tracking-tight text-white sm:text-[46px] lg:text-[54px]">
            Choose Your Plan
          </h1>
          <p className="mt-4 text-[15px] leading-6 text-white/55 sm:text-[17px] sm:leading-7">
            Simple pricing. Fast, secure, and unlocked internet. No hidden fees.
          </p>

          <div className="mx-auto mt-6 flex max-w-[560px] items-start justify-center gap-2.5 text-left">
            <Zap
              size={15}
              strokeWidth={2.2}
              aria-hidden
              className="mt-[3px] shrink-0 text-emerald-400/90"
            />
            <p className="text-[12.5px] leading-5 text-white/50 sm:text-[13px]">
              <span className="font-semibold text-white/80">Instant Delivery:</span>{' '}
              After payment, we will process your order and send your VPN access link
              directly to your email within a few minutes.
            </p>
          </div>

          <div className="mt-8 w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="mx-auto flex w-max min-w-full justify-center">
              <div
                role="group"
                aria-label="Plan type"
                className="flex items-center gap-0.5 rounded-full border border-white/[0.08] bg-[#101013] p-1 sm:gap-1"
              >
                {TABS.map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      aria-pressed={active}
                      data-tab={item.id}
                      className={`whitespace-nowrap rounded-full px-2 py-1.5 text-[10.5px] font-bold tracking-tight transition-colors duration-200 sm:px-4 sm:py-2 sm:text-[12.5px] sm:tracking-normal ${
                        active
                          ? 'bg-[#E88A1E] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                          : 'text-white/60 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-3 flex justify-center">
            <div
              role="group"
              aria-label="Display currency"
              className="flex items-center gap-0.5 rounded-full border border-white/[0.08] bg-[#101013] p-1"
            >
              {CURRENCIES.map((item) => {
                const active = currency === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCurrency(item.id)}
                    aria-pressed={active}
                    data-currency-toggle={item.id}
                    className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[10.5px] font-bold tracking-tight transition-colors duration-200 sm:text-[11.5px] sm:tracking-normal ${
                      active
                        ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                        : 'text-white/50 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="mt-2.5 text-[11px] text-white/30">
            Approximate conversion — checkout is billed in CNY.
          </p>
        </div>

        <div className="relative mx-auto mt-12 lg:mt-16">
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-1/2 h-[115%] w-[min(1050px,100%)] -translate-x-1/2 -translate-y-1/2"
            style={{
              background:
                'radial-gradient(closest-side, rgba(232,138,30,0.10) 0%, rgba(232,138,30,0.04) 48%, transparent 100%)',
            }}
          />

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={tab}
              initial={reduceMotion ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: -10 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className={`relative mx-auto grid grid-cols-1 gap-6 ${
                singleCard
                  ? 'max-w-[460px]'
                  : fourCards
                    ? 'max-w-[1120px] sm:grid-cols-2 xl:grid-cols-4'
                    : 'max-w-[1120px] lg:grid-cols-3 lg:gap-6'
              }`}
            >
              {plans.map((plan) => {
                const featured = Boolean(plan.featured);
                const solid = featured || Boolean(plan.primary);
                return (
                  <article
                    key={plan.code}
                    data-plan={plan.code}
                    aria-labelledby={`plan-${plan.code}`}
                    style={{
                      background: featured
                        ? 'linear-gradient(180deg, rgba(232,138,30,0.15) 0%, rgba(232,138,30,0.05) 32%, #151518 64%)'
                        : '#151518',
                    }}
                    className={`relative flex flex-col rounded-3xl border p-7 transition-all duration-300 sm:p-8 ${
                      featured
                        ? 'z-10 border-[#E88A1E] shadow-[0_0_0_1px_rgba(232,138,30,0.35),0_0_60px_-12px_rgba(232,138,30,0.55),0_30px_80px_-30px_rgba(232,138,30,0.45)] lg:-my-3'
                        : 'border-white/[0.08] hover:-translate-y-1 hover:border-white/20 hover:shadow-[0_24px_70px_-36px_rgba(0,0,0,0.9)]'
                    }`}
                  >
                    {featured && plan.badge && (
                      <span className="absolute -top-3.5 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#E88A1E] px-4 py-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-white shadow-[0_10px_30px_rgba(232,138,30,0.5)]">
                        {plan.badge}
                      </span>
                    )}

                    <div>
                      <h2
                        id={`plan-${plan.code}`}
                        className="text-[22px] font-bold tracking-tight text-white"
                      >
                        {plan.name}
                      </h2>
                    </div>

                    <div className="mt-6">
                      <div className="flex h-[52px] items-end">
                        <span
                          data-price
                          data-currency={currency}
                          className="text-[38px] font-extrabold leading-none tracking-tight text-white sm:text-[44px] xl:text-[46px]"
                        >
                          {formatPrice(plan.priceCny, currency)}
                        </span>
                      </div>
                      <p className="mt-2.5 text-[12px] text-white/40">{plan.note}</p>
                    </div>

                    <ul className="mt-7 space-y-4 border-t border-white/[0.07] pt-7">
                      {plan.features.map((feature) => (
                        <li key={feature.title} className="flex items-start gap-3">
                          <span
                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                              featured
                                ? 'border-[#E88A1E]/25 bg-[#E88A1E]/10 text-[#F5A54A]'
                                : 'border-white/[0.08] bg-white/[0.04] text-[#E88A1E]'
                            }`}
                          >
                            <feature.icon size={14} strokeWidth={2.1} aria-hidden />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold leading-5 text-white/90">
                              {feature.title}
                            </p>
                            <p className="mt-0.5 text-[12px] leading-[1.45] text-white/45">
                              {feature.text}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>

                    <div className="mt-auto pt-8">
                      <button
                        type="button"
                        onClick={() => handleSelectPlan(plan)}
                        disabled={payingCode !== null}
                        data-checkout={plan.code}
                        className={`group inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[14px] font-bold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E88A1E] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0A0C] disabled:cursor-not-allowed disabled:opacity-70 ${
                          solid
                            ? 'bg-[#E88A1E] text-white shadow-[0_14px_36px_-10px_rgba(232,138,30,0.8)] hover:bg-[#D07A16]'
                            : 'border border-white/70 bg-transparent text-white hover:border-white hover:bg-white/[0.06]'
                        }`}
                      >
                        {payingCode === plan.code ? (
                          <>
                            <Loader2 size={15} className="animate-spin" aria-hidden />
                            Redirecting…
                          </>
                        ) : (
                          <>
                            {plan.cta ?? 'Choose Plan'}
                            <ArrowRight
                              size={15}
                              aria-hidden
                              className="transition-transform duration-200 group-hover:translate-x-0.5"
                            />
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </motion.div>
          </AnimatePresence>
        </div>

        {payError && (
          <p
            role="alert"
            className="mx-auto mt-8 max-w-[640px] rounded-xl border border-red-400/25 bg-red-400/10 px-4 py-3 text-center text-[12.5px] font-medium text-red-300"
          >
            {payError}
          </p>
        )}

        {authToast && (
          <div
            role="status"
            className="fixed bottom-6 left-1/2 z-[300] w-max max-w-[92vw] -translate-x-1/2 rounded-xl border border-[#E88A1E]/40 bg-[#151518] px-5 py-3 text-center text-[13px] font-semibold text-white shadow-[0_18px_50px_rgba(0,0,0,0.55)]"
          >
            {authToast}
          </div>
        )}

        <p className="mx-auto mt-10 max-w-[640px] text-center text-[12.5px] leading-6 text-white/45 sm:text-[13px]">
          Select a plan above to see payment options — we accept WeChat, Alipay, and
          bank transfer.
        </p>
      </div>
    </section>
  );
}
