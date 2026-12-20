'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  Sparkles,
  ArrowRight,
  Crown,
  Shield,
  Star,
  Rocket,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import type { SectionId } from '@/lib/animations';
import type { ApiPlan, BillingCycle } from '@/lib/pricing';
import {
  BILLING_OPTIONS,
  calcSavings,
  formatPrice,
  priceForCycle,
} from '@/lib/pricing';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { localizeGuideText } from '@/lib/i18n/guideChinese';
import type { Locale } from '@/lib/i18n/config';
import { useCustomerAuth } from '@/lib/customerAuth';
import { dedupedJson } from '@/lib/apiDedup';

interface Props {
  navigate?: (s: SectionId) => void;
  /** Optional i18n override; the actual labels still come from I18nProvider. */
  lang?: Locale;
}

export const CYCLE_SUFFIX: Record<BillingCycle, string> = {
  monthly: 'mo',
  quarterly: 'qtr',
  yearly: 'yr',
};

function PlanCardSkeleton() {
  return (
    <div className="relative rounded-2xl border border-stea-border bg-white shadow-stea-sm p-4 animate-pulse">
      <div className="w-10 h-10 rounded-xl mb-3 bg-stea-bg-secondary" />
      <div className="h-5 w-24 rounded bg-stea-bg-secondary mb-2" />
      <div className="h-3 w-20 rounded bg-stea-bg-secondary mb-4" />
      <div className="h-8 w-28 rounded bg-stea-bg-secondary mb-4 pb-4 border-b border-stea-border-subtle" />
      <div className="h-11 w-full rounded-stea-lg bg-stea-bg-secondary mb-3" />
      <div className="space-y-2">
        <div className="h-3 w-full rounded bg-stea-bg-secondary" />
        <div className="h-3 w-5/6 rounded bg-stea-bg-secondary" />
        <div className="h-3 w-4/6 rounded bg-stea-bg-secondary" />
      </div>
    </div>
  );
}

const PLAN_CACHE_KEY = 'stea_pricing_plans_v2';
const PLAN_CACHE_TTL_MS = 5 * 60 * 1000;

function readCachedPlans(): ApiPlan[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PLAN_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      !Array.isArray(parsed.plans) ||
      Date.now() - Number(parsed.savedAt || 0) > PLAN_CACHE_TTL_MS
    ) {
      return null;
    }
    return parsed.plans;
  } catch {
    return null;
  }
}

function writeCachedPlans(plans: ApiPlan[]) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      PLAN_CACHE_KEY,
      JSON.stringify({ savedAt: Date.now(), plans })
    );
  } catch {
    /* Performance cache; non-fatal. */
  }
}

export default function PricingSection({ lang = 'en' }: Props) {
  const router = useRouter();
  const { t, locale } = useTranslation();

  const CYCLE_SUFFIX_LOCALE: Record<BillingCycle, string> = {
    monthly: t.pricing?.mo ?? CYCLE_SUFFIX.monthly,
    quarterly: t.pricing?.qtr ?? CYCLE_SUFFIX.quarterly,
    yearly: t.pricing?.yr ?? CYCLE_SUFFIX.yearly,
  };

  // Localized helpers — always use dictionary (NO hardcoded English fallbacks as UI).
  const devicesLabel = (maxDevices: number): string => {
    if (!maxDevices || maxDevices <= 0) {
      return t.pricing?.planDevicesLabelOne ?? '1 device allowed';
    }
    const tpl = t.pricing?.planDevicesLabelMax ?? `Up to ${maxDevices} device${maxDevices > 1 ? 's' : ''}`;
    return tpl.replaceAll('{n}', String(maxDevices));
  };

  // Plan display name localized by stable plan.code. Does NOT mutate API data.
  const displayPlanName = (plan: ApiPlan): string => {
    const code = String(plan.code || '').toLowerCase();
    if (code === 'trial' || code === 'free_trial' || code === 'free') {
      return t.pricing?.trialName ?? plan.name ?? 'Free Trial';
    }
    const gbMap: Record<string, number> = {
      '200gb': 200,
      '500gb': 500,
      '1000gb': 1000,
      '1tb': 1000,
    };
    const gb = gbMap[code] ?? Number(plan.bandwidth_limit_gb ?? 0);
    if (gb > 0) {
      const tpl = t.pricing?.gbPlanName ?? '{n}GB Plan';
      return tpl.replaceAll('{n}', String(gb));
    }
    return plan.name || code || 'Plan';
  };

  const displayPlanSubtitle = (plan: ApiPlan): string => {
    const code = String(plan.code || '').toLowerCase();
    if (code === 'trial' || code === 'free_trial' || code === 'free') {
      const hours = 3;
      const tpl = t.pricing?.freeTrialAccess ?? '{hours}-hour access';
      return tpl.replaceAll('{hours}', String(hours)).replaceAll('{days}', String(hours));
    }
    const gbMap: Record<string, number> = {
      '200gb': 200,
      '500gb': 500,
      '1000gb': 1000,
      '1tb': 1000,
    };
    const gb = gbMap[code] ?? Number(plan.bandwidth_limit_gb ?? 0);
    if (gb > 0) {
      const tpl = t.pricing?.gbPlanSubtitle ?? '{n} GB plan';
      return tpl.replaceAll('{n}', String(gb));
    }
    return plan.short_description ?? plan.description ?? '';
  };

  const formatSavePct = (pct: number): string => {
    const tpl = t.pricing?.save ?? 'Save {pct}%';
    return tpl.replaceAll('{pct}', String(Math.max(0, Math.round(Number(pct) || 0))));
  };

  const planFeatures = (plan: ApiPlan): string[] => {
    const gbTpl = t.pricing?.planMonthlyData ?? '{n} GB monthly data';
    const feats: string[] = [
      gbTpl.replaceAll('{n}', `${plan.bandwidth_limit_gb} GB`),
      devicesLabel(plan.max_devices),
      t.pricing?.planServerLocations ?? 'Servers across multiple regions',
      t.pricing?.planStreamingSupport ?? '4K streaming support',
    ];
    if (plan.short_description) feats.push(plan.short_description);
    return feats;
  };

  const [cycle, setCycle] = useState<BillingCycle>('monthly');

  const [pricingDisplayCurrency, setPricingDisplayCurrency] =
    useState<'CNY' | 'USD'>(() => {
      if (typeof window === 'undefined') return 'CNY';
      const saved = window.localStorage.getItem('stea_pricing_currency');
      return saved === 'USD' ? 'USD' : 'CNY';
    });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'stea_pricing_currency',
        pricingDisplayCurrency
      );
    } catch (_) {
      // localStorage is optional; pricing still works without persistence.
    }
  }, [pricingDisplayCurrency]);


  const [plans, setPlans] = useState<ApiPlan[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [pendingPlan, setPendingPlan] = useState<string | null>(null);

  const { authenticated, checking: authChecking, refetch: authRefetch } = useCustomerAuth();

  /* ---- Route prefetch (when the cards are already in the customer's view) ---- */
  useEffect(() => {
    let cancelled = false;
    if (typeof window === 'undefined') return;

    (async () => {
      try {
        if (cancelled) return;
        router.prefetch('/register');
        router.prefetch('/login');
        router.prefetch('/trial');
        router.prefetch('/checkout/200gb');
        router.prefetch('/checkout/500gb');
        router.prefetch('/checkout/1000gb');
      } catch {
        /* prefetch is opportunistic; non-fatal */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  /* ---- Plans fetch / cache / stale-while-revalidate ---- */
  // PART 21 — dedupedJson with 10s TTL.
  //
  // The pricing component is mounted on both the homepage AND the
  // standalone /pricing page. Without caching, every navigation between
  // them would re-issue the identical /api/pricing/localized call. 10s is
  // long enough to cover most user journeys but short enough that pricing
  // changes will be reflected quickly.
  //
  // CRITICAL: the 10s TTL applies ONLY to marketing display (cards, labels).
  // Checkout NEVER reads cached display prices for payment — it runs its
  // own fresh, non-TTL'd /api/plans round-trip and lets the backend be the
  // payment authority. See app/checkout/[plan]/CheckoutClient.tsx.
  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    const url = `/api/pricing/localized?currency=${encodeURIComponent(pricingDisplayCurrency)}`;
    dedupedJson(url, { ttlMs: 10_000 })
      .then((payloadRaw) => {
        if (cancelled) return;
        const payload = payloadRaw as
          | ApiPlan[]
          | {
              country?: string;
              currency?: string;
              symbol?: string;
              plans?: ApiPlan[];
            };

        // If the raw fetch returned falsy or empty shape, surface an error
        // so user sees the retry / fallback UI (this preserves the previous
        // "throw on bad HTTP" behaviour while we're going through dedupedJson
        // which doesn't have access to HTTP status).
        if (!payload) throw new Error('Empty pricing response');

        const responseCurrency =
          !Array.isArray(payload) && payload?.currency
            ? String(payload.currency).toUpperCase()
            : pricingDisplayCurrency;

        const data = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.plans)
            ? payload.plans
            : [];

        if (!data.length) {
          throw new Error('Localized pricing response contained no plans.');
        }

        const normalized = data.map((plan: any) => {
          const localizedShape =
            plan &&
            typeof plan === 'object' &&
            plan.monthly &&
            typeof plan.monthly === 'object';

          if (!localizedShape) {
            return {
              ...plan,
              currency: String(
                plan.currency ||
                responseCurrency ||
                pricingDisplayCurrency
              ).toUpperCase(),
            } as ApiPlan;
          }

          return {
            id: Number(plan.id),
            code: String(plan.code),
            name: String(plan.name || plan.code),
            description: plan.description ?? null,
            short_description: plan.shortDescription ?? null,

            bandwidth_limit_gb: Number(
              plan.bandwidthLimitGb ?? 0
            ),
            max_devices: Number(
              plan.maxDevices ?? 1
            ),

            monthly_price: Number(
              plan.monthly?.amount ?? 0
            ),
            quarterly_price: Number(
              plan.quarterly?.amount ?? 0
            ),
            yearly_price: Number(
              plan.yearly?.amount ?? 0
            ),

            currency: String(
              responseCurrency ||
              pricingDisplayCurrency
            ).toUpperCase(),

            is_trial: plan.isTrial ? 1 : 0,
            trial_days: Number(plan.trialDays ?? 0),
            featured:
              plan.code === '500gb' ? 1 : 0,
            badge_text:
              plan.code === '500gb'
                ? (t.pricing?.popular || 'Most Popular')
                : null,

            is_active: 1,
            sort_order:
              plan.code === 'trial'
                ? 1
                : plan.code === '200gb'
                  ? 2
                  : plan.code === '500gb'
                    ? 3
                    : plan.code === '1000gb'
                      ? 4
                      : 99,

            archived_at: null,
            created_at: '',
            updated_at: '',
          } satisfies ApiPlan;
        });

        if (cancelled) return;

        const sorted = [...normalized].sort((a, b) => {
          if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
          return a.id - b.id;
        });
        setPlans(sorted);
        writeCachedPlans(sorted);
      })
      .catch(async (err) => {
        if (cancelled) return;

        const cached = readCachedPlans();

        const compatibleCached =
          cached &&
          cached.length &&
          cached.every(
            (plan) =>
              String(plan.currency || 'CNY').toUpperCase() ===
              pricingDisplayCurrency
          );

        if (compatibleCached && cached) {
          // Only reuse cached pricing when its currency matches the
          // customer's explicit display-currency selection.
          setPlans(cached);
          return;
        }

        /*
         * STEA_OFFLINE_PRICING_FALLBACK_V1
         *
         * /api/plans requires the live STEA backend.
         * When offline, inside China with an unstable path, or when the
         * local Firebase static server cannot proxy API rewrites, load the
         * read-only production pricing snapshot bundled with the PWA.
         */
        try {
          if (pricingDisplayCurrency !== 'CNY') {
            throw new Error(
              'Offline localized USD pricing is unavailable.'
            );
          }

          const fallbackResponse = await fetch(
            '/offline-plans.json',
            {
              cache: 'force-cache',
            }
          );

          if (!fallbackResponse.ok) {
            throw new Error(
              `Offline pricing snapshot failed (${fallbackResponse.status})`
            );
          }

          const fallbackData =
            (await fallbackResponse.json()) as ApiPlan[];

          if (
            !Array.isArray(fallbackData) ||
            fallbackData.length === 0
          ) {
            throw new Error(
              'Offline pricing snapshot is empty'
            );
          }

          const sortedFallback =
            [...fallbackData].sort((a, b) => {
              if (a.sort_order !== b.sort_order) {
                return a.sort_order - b.sort_order;
              }

              return a.id - b.id;
            });

          if (cancelled) return;

          setPlans(sortedFallback);
          setLoadError(null);

          return;
        } catch (fallbackError) {
          console.warn(
            '[STEA pricing] Live and offline pricing unavailable:',
            err,
            fallbackError
          );
        }

        if (cancelled) return;

        setPlans(null);
        setLoadError(
          err?.message || t.pricing?.planLoadError || 'Failed to load plans.'
        );
      });
    return () => {
      cancelled = true;
    };
  }, [retryKey, pricingDisplayCurrency, t.pricing?.popular]);

  const cycleLabel: Record<BillingCycle, string> = {
    monthly: t.pricing?.monthly || 'Monthly',
    quarterly: t.pricing?.quarterly || 'Quarterly',
    yearly: t.pricing?.yearly || 'Yearly',
  };

  const { trialPlans, paidPlans } = useMemo(() => {
    if (!plans) return { trialPlans: [], paidPlans: [] };
    const trialPlans = plans.filter((p) => p.is_trial === 1);
    const paidPlans = plans.filter((p) => p.is_trial !== 1);
    return { trialPlans, paidPlans };
  }, [plans]);

  const isLoading = plans === null && !loadError;

  /**
   * Auth-first plan navigation.  This is the PRIMARY purchase-route guard.
   * Defence-in-depth: checkout still runs its own /api/auth/me fallback if
   * a user somehow bypasses this.
   */
  const goToPlan = useCallback(
    async (planCode: string, currentCycle: BillingCycle) => {
      setPendingPlan(planCode);
      const destination =
        planCode === 'trial' ? '/trial' : `/checkout/${planCode}?cycle=${currentCycle}&currency=${pricingDisplayCurrency}`;
      try {
        // Use cached state if already resolved.
        let authed = authenticated;
        if (authed === null) {
          // Race with the provider's initial fetch: wait for a fresh refetch
          // but commit within ~300 ms to avoid staring at a spinner.
          const timeout = new Promise<boolean>((resolve) =>
            setTimeout(() => resolve(false), 280)
          );
          authed = await Promise.race([authRefetch(), timeout]);
        }
        if (!authed) {
          router.push(
            `/register?next=${encodeURIComponent(destination)}`
          );
        } else {
          router.push(destination);
        }
      } catch {
        // Conservative fallback: any auth-check error → treat as
        // unauthenticated.  It is strictly safer to send someone to sign
        // up/register than to accidentally send an unauthenticated user
        // into checkout.
        router.push(`/register?next=${encodeURIComponent(destination)}`);
      } finally {
        // Brief feedback only; clear quickly because router.push already runs.
        setTimeout(() => setPendingPlan((cur) => (cur === planCode ? null : cur)), 320);
      }
    },
    [
    authenticated,
    authRefetch,
    router,
    pricingDisplayCurrency,
  ]
  );

  return (
    <motion.section
      id="pricing"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.28 }}
      className="relative w-full bg-stea-bg-primary overflow-hidden stea-dark-pricing"
    >
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(900px 500px at 50% -10%, rgba(232,138,30,0.08) 0%, transparent 65%)',
        }}
      />

      <div className="relative w-full pt-2 pb-5 md:pt-3 md:pb-6 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          {/* Section header — fast, near-simultaneous animations */}
          <div className="text-center max-w-2xl mx-auto mb-4 md:mb-3">
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.32 }}
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-stea-primary/10 text-stea-primary text-[12px] font-bold mb-3 md:mb-4"
            >
              <Star size={12} />
              {t.pricing?.eyebrow || 'Pricing'}
            </motion.div>
            <motion.h2
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.32, delay: 0.02 }}
              className="text-[28px] sm:text-[32px] md:text-[40px] font-bold tracking-tighter text-stea-text-primary mb-2 md:mb-3"
            >
              {t.pricing?.title || 'Choose Your Plan'}
            </motion.h2>
            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.32, delay: 0.04 }}
              className="text-[14px] md:text-[16px] text-stea-text-secondary mb-3 md:mb-4"
            >
              {t.pricing?.subtitle ||
                'Simple pricing. Upgrade, downgrade, or cancel anytime.'}
            </motion.p>

            {/* Billing toggle */}
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.32, delay: 0.06 }}
              className="grid grid-cols-3 w-full max-w-[360px] mx-auto p-1 rounded-2xl bg-white border border-stea-border shadow-stea-sm mb-3 md:mb-4"
              role="group"
              aria-label="Billing period"
            >
              {BILLING_OPTIONS.map((b) => (
                <button
                  key={b.key}
                  onClick={() => setCycle(b.key)}
                  aria-pressed={cycle === b.key}
                  data-billing-cycle={b.key}
                  className={`min-h-[44px] min-w-0 px-2 sm:px-4 py-2 rounded-xl text-[12px] sm:text-[13.5px] font-semibold transition-all ${
                    cycle === b.key
                      ? 'stea-brand-gradient-to-r text-white shadow-stea-sm'
                      : 'text-stea-text-secondary hover:text-stea-text-primary'
                  }`}
                >
                  {cycleLabel[b.key]}
                </button>
              ))}
            </motion.div>
          </div>

          {/* Loading skeleton */}
          {isLoading && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-3 max-w-6xl mx-auto mt-1">
              <PlanCardSkeleton />
              <PlanCardSkeleton />
              <PlanCardSkeleton />
              <PlanCardSkeleton />
            </div>
          )}

          {/* Error state */}
          {loadError && !isLoading && (
            <div className="max-w-md mx-auto rounded-2xl border border-stea-border bg-white shadow-stea-sm p-4 text-center">
              <div className="w-12 h-12 rounded-xl mx-auto mb-3 flex bg-stea-danger/10 text-stea-danger">
                <AlertCircle size={22} strokeWidth={2} />
              </div>
              <h3 className="text-[16px] font-bold text-stea-text-primary mb-1">
                Couldn&apos;t load plans
              </h3>
              <p className="text-[13px] text-stea-text-secondary mb-4">
                {loadError}
              </p>
              <button
                onClick={() => setRetryKey((k) => k + 1)}
                className="btn-stea inline-flex items-center gap-1.5 h-10 px-4 rounded-stea-lg bg-stea-bg-secondary border border-stea-border text-stea-text-primary text-[13px] font-semibold hover:"
              >
                <RefreshCw size={13} />
                Try again
              </button>
            </div>
          )}

          {/* Empty state */}
          {!isLoading &&
            !loadError &&
            plans !== null &&
            paidPlans.length === 0 &&
            trialPlans.length === 0 && (
              <div className="max-w-md mx-auto rounded-2xl border border-stea-border bg-white shadow-stea-sm p-4 text-center">
                <div className="w-12 h-12 rounded-xl mx-auto mb-3 flex bg-stea-bg-secondary text-stea-text-light">
                  <Sparkles size={20} strokeWidth={2} />
                </div>
                <h3 className="text-[16px] font-bold text-stea-text-primary mb-1">
                  No plans available
                </h3>
                <p className="text-[13px] text-stea-text-secondary">
                  Please check back later or contact support.
                </p>
              </div>
            )}


          <div className="mx-auto mt-4 flex w-fit items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1 shadow-sm">
            {(['CNY', 'USD'] as const).map((currency) => {
              const active = pricingDisplayCurrency === currency;
              return (
                <button
                  key={currency}
                  type="button"
                  onClick={() => setPricingDisplayCurrency(currency)}
                  aria-pressed={active}
                  className={[
                    'rounded-lg px-4 py-2 text-sm font-semibold transition',
                    active
                      ? 'bg-stea-primary text-white shadow-[0_8px_24px_rgba(255,140,0,0.22)]'
                      : 'text-stea-text-secondary hover:text-white'
                  ].join(' ')}
                >
                  {currency === 'CNY' ? 'CNY ¥' : 'USD $'}
                </button>
              );
            })}
          </div>

          {/* Plans grid */}
          {!isLoading &&
            !loadError &&
            plans !== null &&
            (paidPlans.length > 0 || trialPlans.length > 0) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-3 max-w-6xl mx-auto mt-5">
                {/* Trial plan card (static — unaffected by billing toggle) */}
                {trialPlans.map((plan) => {
                  const subtitle = plan.short_description
                    ? localizeGuideText(plan.short_description, locale)
                    : displayPlanSubtitle(plan);
                  const label =
                    pendingPlan === 'trial'
                      ? (t.pricing?.continuing ?? 'Continuing…')
                      : (t.pricing?.startFreeTrial ?? 'Start Free Trial');
                  const disabled = pendingPlan !== null;
                  const priceLineFree = t.pricing?.freePrice ?? 'Free';
                  return (
                    <article
                      key={`trial-${plan.code}`}
                      data-plan={plan.code}
                      data-plan-trial="1"
                      className="relative rounded-2xl border border-stea-border bg-white shadow-stea-sm card-hover flex flex-col p-4"
                    >
                      <div className="mb-4">
                        <div className="w-10 h-10 rounded-xl mb-3 flex bg-stea-warning/10 text-stea-warning">
                          <Rocket size={18} strokeWidth={2} />
                        </div>
                        <h3 className="text-[18px] font-bold tracking-tight text-stea-text-primary leading-tight">
                          {displayPlanName(plan)}
                        </h3>
                        <p className="text-[12px] text-stea-text-light mt-0.5 leading-snug">
                          {subtitle}
                        </p>
                      </div>

                      <div className="mb-4 pb-2">
                        <div className="flex items-baseline gap-1">
                          <span className="text-[30px] md:text-[32px] font-bold tracking-tighter text-stea-text-primary leading-none">
                            {priceLineFree}
                          </span>
                        </div>
                        <p className="text-[11.5px] text-stea-text-light mt-1.5">
                          {displayPlanSubtitle(plan)}
                        </p>
                      </div>

                      <motion.button
                        type="button"
                        onClick={() => goToPlan('trial', cycle)}
                        disabled={disabled}
                        whileTap={{ scale: 0.98 }}
                        transition={{ duration: 0.12 }}
                        data-checkout-plan="trial"
                        className="btn-stea w-full min-h-[48px] rounded-stea-lg text-[13.5px] font-semibold mb-3 bg-stea-bg-secondary border border-stea-border text-stea-text-primary hover:border-stea-primary/40 hover:text-stea-primary disabled:opacity-70"
                      >
                        {label}
                        <ArrowRight size={14} />
                      </motion.button>

                      <ul className="space-y-2">
                        {planFeatures(plan).map((f, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-[12.5px] md:text-[13px] text-stea-text-secondary"
                          >
                            <CheckCircle2
                              size={15}
                              strokeWidth={2.4}
                              className="text-stea-warning flex-shrink-0 mt-0.5"
                            />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </article>
                  );
                })}

                {/* Paid plan cards */}
                {paidPlans.map((plan) => {
                  const featured = plan.featured === 1;
                  const badgeText =
                    plan.badge_text ??
                    (featured ? t.pricing?.popular || 'Most Popular' : null);
                  const price = priceForCycle(plan, cycle);
                  const savePct = calcSavings(plan, cycle);

                  const Icon = featured ? Crown : Shield;
                  const iconBg = featured
                    ? 'bg-stea-primary/10 text-stea-primary'
                    : 'bg-stea-secure/10 text-stea-secure';
                  const accentColor = featured ? 'text-stea-primary' : 'text-stea-secure';

                  const pending = pendingPlan === plan.code;
                  const label = pending
                    ? (t.pricing?.continuing ?? 'Continuing…')
                    : (t.pricing?.choosePlan ?? 'Choose this plan');
                  const disabled = pendingPlan !== null;
                  const planDisplayName = displayPlanName(plan);
                  const planDisplaySubtitle = displayPlanSubtitle(plan);
                  const cycleTpl = t.pricing?.choosePlanAria ?? 'Choose {plan}, {cycle}, {price}';
                  const ariaPlanLabel = cycleTpl
                    .replaceAll('{plan}', planDisplayName)
                    .replaceAll('{cycle}', cycleLabel[cycle])
                    .replaceAll('{price}', formatPrice(price, plan.currency || pricingDisplayCurrency));
                  const billedTpl = t.pricing?.billedEvery ?? 'Billed {amount} {period}';
                  const billedPeriod =
                    cycle === 'quarterly'
                      ? (t.pricing?.every3Months ?? 'every 3 months')
                      : (t.pricing?.perYear ?? 'per year');

                  return (
                    <article
                      key={plan.code}
                      data-plan={plan.code}
                      data-featured-plan={featured ? 'true' : undefined}
                      className={`relative rounded-2xl border bg-white card-hover flex flex-col p-4 ${
                        featured
                          ? 'border-stea-primary ring-1 ring-stea-primary/20 shadow-stea-md z-10 lg:-my-2 lg:scale-[1.02]'
                          : 'border-stea-border shadow-stea-sm'
                      }`}
                    >
                      <div className="flex items-start justify-between mb-4">
                        <div>
                          <div
                            className={`w-10 h-10 rounded-xl mb-3 flex  ${iconBg}`}
                          >
                            <Icon size={18} strokeWidth={2} />
                          </div>
                          {badgeText && (
                            <div
                              className="
                                pointer-events-none
                                absolute left-1/2 top-0 z-20
                                -translate-x-1/2 -translate-y-1/2
                                inline-flex items-center justify-center gap-1.5
                                whitespace-nowrap rounded-full
                                stea-brand-gradient-to-r
                                px-3 py-1.5
                                text-[10.5px] font-bold text-white
                                shadow-[0_8px_24px_rgba(245,154,22,0.28)]
                                ring-1 ring-white/10
                              "
                            >
                              <Sparkles size={11} />
                              <span>{badgeText}</span>
                            </div>
                          )}

                          <h3 className="text-[18px] font-bold tracking-tight text-stea-text-primary leading-tight">
                            {planDisplayName}
                          </h3>
                          <p className="text-[12px] text-stea-text-light mt-0.5 leading-snug">
                            {planDisplaySubtitle}
                          </p>
                        </div>
                        {savePct !== null && (
                          <span className="px-2 py-0.5 rounded-md bg-stea-connected/10 text-stea-connected text-[10.5px] font-bold border border-stea-connected/20 ml-2 flex-shrink-0">
                            {formatSavePct(savePct)}
                          </span>
                        )}
                      </div>

                      <div className="mb-4 pb-2">
                        <AnimatePresence mode="wait">
                          <motion.div
                            key={`${plan.code}-${cycle}-price`}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            transition={{ duration: 0.2 }}
                            className="flex items-baseline gap-1"
                          >
                            <span className="text-[30px] md:text-[32px] font-bold tracking-tighter text-stea-text-primary leading-none">
                              {formatPrice(price, plan.currency)}
                            </span>
                            <span className="text-[11.5px] text-stea-text-light ml-1">
                              / {CYCLE_SUFFIX_LOCALE[cycle]}
                            </span>
                          </motion.div>
                        </AnimatePresence>
                        {cycle !== 'monthly' && (
                          <p className="text-[11px] text-stea-text-light mt-1">
                            {billedTpl
                              .replaceAll(
                                '{amount}',
                                formatPrice(price, plan.currency || pricingDisplayCurrency)
                              )
                              .replaceAll('{period}', billedPeriod)}
                          </p>
                        )}
                      </div>

                      <motion.button
                        type="button"
                        onClick={() => goToPlan(plan.code, cycle)}
                        disabled={disabled}
                        whileTap={{ scale: 0.98 }}
                        transition={{ duration: 0.12 }}
                        data-checkout-plan={plan.code}
                        data-checkout-cycle={cycle}
                        aria-label={ariaPlanLabel}
                        className={`btn-stea w-full min-h-[48px] rounded-stea-lg text-[13.5px] font-semibold mb-3 disabled:opacity-70 ${
                          featured
                            ? 'stea-brand-gradient-to-r text-white shadow-stea-md hover:shadow-stea-lg'
                            : 'bg-stea-bg-secondary border border-stea-border text-stea-text-primary hover:border-stea-primary/40 hover:text-stea-primary'
                        }`}
                      >
                        {label}
                        <ArrowRight size={14} />
                      </motion.button>

                      <ul className="space-y-2">
                        {planFeatures(plan).map((f, fIdx) => (
                          <li
                            key={fIdx}
                            className="flex items-start gap-2 text-[12.5px] md:text-[13px] text-stea-text-secondary"
                          >
                            <CheckCircle2
                              size={15}
                              strokeWidth={2.4}
                              className={`${accentColor} flex-shrink-0 mt-0.5`}
                            />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </article>
                  );
                })}
              </div>
            )}
        </div>
      </div>
    </motion.section>
  );
}
