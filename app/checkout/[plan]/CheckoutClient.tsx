'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import {
  loadStripe,
  type StripeElementsOptions,
  type StripePaymentElementOptions,
} from '@stripe/stripe-js';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  AlertCircle,
  LockKeyhole,
  Shield,
  RefreshCw,
} from 'lucide-react';
import Header from '@/components/Header';
import { useTheme } from '@/components/ThemeProvider';
import Footer from '@/components/Footer';
import SteaBrand from '@/components/stea/SteaBrand';
import { masterApiFetch } from '@/lib/masterApi';
import { useCustomerAuth } from '@/lib/customerAuth';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { dedupedFetch, dedupedJson } from '@/lib/apiDedup';
import { formatMoney } from '@/lib/money';
import {
  BILLING_OPTIONS,
  formatPrice,
  priceForCycle,
  type ApiPlan,
  type BillingCycle,
} from '@/lib/pricing';

const stripePublishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';
const stripePromise = stripePublishableKey ? loadStripe(stripePublishableKey) : null;
const STEA_ORANGE = '#F7941D';

interface BusinessSettings {
  default_currency: string;
  payment_instructions: string;
  payment_support_text: string;
  checkout_notice: string;
  trial_enabled: string;
}

interface StripeIntentData {
  clientSecret: string;
  paymentIntentId: string;
  orderId: number | string;
  orderNumber: string;
  amount: string | number;
  currency: string;
}

function StripePaymentForm({
  orderId,
  disabled,
  amountLabel,
  onError,
  onConfirmingChange,
  paymentElementOptions,
}: {
  orderId: number | string;
  disabled: boolean;
  amountLabel: string;
  onError: (message: string) => void;
  onConfirmingChange?: (confirming: boolean) => void;
  paymentElementOptions: StripePaymentElementOptions;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [inlineError, setInlineError] = useState('');
  const submitLockedRef = useRef(false);
  const reduceMotion = useReducedMotion();

  // STEA_CHECKOUT_DESKTOP_SCROLL_LOCK
  // Desktop checkout behaves like a payment workspace:
  // the document stays locked while each checkout column scrolls independently.
  // CSS applies the actual lock only at lg+ so mobile/tablet retain normal page scrolling.
  useEffect(() => {
    document.documentElement.classList.add('stea-checkout-page-active');
    document.body.classList.add('stea-checkout-page-active');

    return () => {
      document.documentElement.classList.remove('stea-checkout-page-active');
      document.body.classList.remove('stea-checkout-page-active');
    };
  }, []);
  const canPay = Boolean(stripe && elements && !confirming && !disabled);

  useEffect(() => {
    onConfirmingChange?.(confirming);
  }, [confirming, onConfirmingChange]);

  const confirmStripePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements || confirming || disabled) return;
    // Hard guard against double-clicks / StrictMode double submission / Enter-repeat.
    if (submitLockedRef.current) return;
    submitLockedRef.current = true;

    setConfirming(true);
    setInlineError('');
    onError('');

    try {
      // Explicitly submit the Payment Element first. This validates the
      // selected method and prepares redirect-based methods such as Alipay.
      const submitResult = await elements.submit();

      if (submitResult.error) {
        setInlineError(
          submitResult.error.message ||
            'Please check your payment details and try again.'
        );
        setConfirming(false);
        submitLockedRef.current = false;
        return;
      }

      const origin = window.location.origin;

      const result = await stripe.confirmPayment({
        elements,
        confirmParams: {
          return_url: `${origin}/checkout/stripe-return?order=${encodeURIComponent(
            String(orderId)
          )}`,
        },
        redirect: 'if_required',
      });

      if (result.error) {
        setInlineError(
          result.error.message ||
            'Payment could not be completed. Please try again.'
        );
        setConfirming(false);
        submitLockedRef.current = false;
        return;
      }

      // Non-redirect payment methods may finish directly in the browser.
      router.replace(
        `/checkout/stripe-return?order=${encodeURIComponent(String(orderId))}`
      );
    } catch (err) {
      console.error('[stripe-checkout] confirmation failed', err);

      const stripeError =
        err && typeof err === 'object'
          ? (err as {
              message?: unknown;
              code?: unknown;
              type?: unknown;
            })
          : null;

      const safeMessage =
        err instanceof Error && err.message
          ? err.message
          : typeof stripeError?.message === 'string' && stripeError.message
            ? stripeError.message
            : typeof err === 'string' && err
              ? err
              : 'Secure payment could not be completed. Please try again.';

      console.error('[stripe-checkout] diagnostic', {
        message: safeMessage,
        code:
          typeof stripeError?.code === 'string'
            ? stripeError.code
            : undefined,
        type:
          typeof stripeError?.type === 'string'
            ? stripeError.type
            : undefined,
      });

      setInlineError(safeMessage);
      setConfirming(false);
      submitLockedRef.current = false;
    }
  };

  return (
    <form onSubmit={confirmStripePayment} className="space-y-5">
      <>

        <PaymentElement options={paymentElementOptions} />
      </>

      {/* Stripe / card-level validation errors shown tight to the surface,
          never as a page-wide banner. */}
      {inlineError && (
        <div
          role="alert"
          className="rounded-[15px] border border-red-400/25 bg-red-500/[0.07] px-4 py-3 text-[12.5px] leading-5 text-red-200/90"
        >
          {inlineError}
        </div>
      )}

      <motion.button
        type="submit"
        disabled={!stripe || !elements || confirming || disabled}
        whileHover={canPay && !reduceMotion ? { y: -1 } : undefined}
        whileTap={canPay && !reduceMotion ? { scale: 0.988 } : undefined}
        animate={
          canPay && !reduceMotion
            ? {
                boxShadow: [
                  '0 18px 44px rgba(247,148,29,0.20), 0 0 0 rgba(247,148,29,0)',
                  '0 24px 58px rgba(240,107,13,0.28), 0 0 34px rgba(247,148,29,0.20)',
                  '0 18px 44px rgba(247,148,29,0.20), 0 0 0 rgba(247,148,29,0)',
                ],
              }
            : undefined
        }
        transition={
          canPay && !reduceMotion
            ? {
                y: { duration: 0.2, ease: 'easeOut' },
                scale: { duration: 0.14, ease: 'easeOut' },
                boxShadow: { duration: 3.4, repeat: Infinity, ease: 'easeInOut' },
              }
            : undefined
        }
        className="group btn-stea flex h-14 min-h-[56px] w-full items-center justify-center gap-2 rounded-[17px] bg-gradient-to-r from-[#F7941D] to-[#F06B0D] text-[15.5px] font-semibold text-white shadow-[0_18px_44px_rgba(247,148,29,0.20)] transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7941D]/60 disabled:cursor-not-allowed disabled:opacity-50 disabled:transform-none disabled:shadow-none motion-reduce:transition-none motion-reduce:animate-none"
      >
        {confirming ? 'Processing payment securely...' : amountLabel}
        {!confirming && (
          <ArrowRight
            size={16}
            className="transition-transform duration-200 group-hover:translate-x-[3px] motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
          />
        )}
      </motion.button>
    </form>
  );
}

function devicesLabel(maxDevices: number, cT: { deviceSingle: string; devicePlural: string }): string {
  if (!maxDevices || maxDevices <= 0) return `1 ${cT.deviceSingle}`;
  return `${maxDevices} ${maxDevices > 1 ? cT.devicePlural : cT.deviceSingle}`;
}

function CheckoutInner({ params }: { params: { plan: string } }) {
  const router = useRouter();
  const search = useSearchParams();
  const { t } = useTranslation();
  const { theme } = useTheme();
  const light = theme === 'light';

  const preferredCheckoutCurrency = useMemo(() => {
    const raw = String(
      search?.get('currency') || ''
    ).trim().toUpperCase();

    return raw === 'CNY' || raw === 'USD'
      ? raw
      : undefined;
  }, [search]);
  const cycleParam = (search?.get('cycle') as BillingCycle | null) ?? 'yearly';
  const safeCycle: BillingCycle = BILLING_OPTIONS.some((b) => b.key === cycleParam)
    ? cycleParam
    : 'yearly';

  const planCode = params.plan;

  // PART 21 — Shared auth context.
  // Root CustomerAuthProvider (wrapping the layout above this page)
  // already ran /api/auth/me for us. We use its result instead of
  // issuing a duplicate independent fetch from checkout.
  const customerAuth = useCustomerAuth();

  // Auth + order state
  const [authChecked, setAuthChecked] = useState(false);
  // authUser mirrors the email from the shared provider payload.
  const authUser = customerAuth.user ? { email: customerAuth.user.email } : null;
  const [submitError, setSubmitError] = useState('');
  const [stripeIntent, setStripeIntent] = useState<StripeIntentData | null>(null);
  const [stripePreparing, setStripePreparing] = useState(false);
  const [paymentSubmitted, setPaymentSubmitted] = useState(false);
  const [confirmingInForm, setConfirmingInForm] = useState(false);
  // Minimum visual duration for the preparing splash so users always see the
  // premium animation even if the network is extremely fast.
  const [splashMinReady, setSplashMinReady] = useState(false);
  const autoStripeStartedRef = useRef(false);
  const preparingStartedRef = useRef(false);

  // Plan / payment-methods / business-settings fetch state
  const [plan, setPlan] = useState<ApiPlan | null | undefined>(undefined);
  const [planError, setPlanError] = useState<string | null>(null);
  const [businessSettings, setBusinessSettings] = useState<BusinessSettings | null>(null);
  const reduceMotion = useReducedMotion();

  const cycleLabel =
    safeCycle === 'monthly' ? t.pricing.monthly : safeCycle === 'quarterly' ? t.pricing.quarterly : t.pricing.yearly;

  const price = useMemo(() => (plan ? priceForCycle(plan, safeCycle) : 0), [plan, safeCycle]);
  const entrance = reduceMotion
    ? { initial: { opacity: 1, y: 0 }, animate: { opacity: 1, y: 0 } }
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } };

  useEffect(() => {
    autoStripeStartedRef.current = false;
    preparingStartedRef.current = false;
    setStripeIntent(null);
    setSubmitError('');
    setPaymentSubmitted(false);
    setSplashMinReady(false);
  }, [planCode, safeCycle]);

  // Desktop checkout is a dedicated payment workspace.
  // CSS applies this lock only at lg+; mobile/tablet retain normal page scrolling.
  useEffect(() => {
    document.documentElement.classList.add('stea-checkout-page-active');
    document.body.classList.add('stea-checkout-page-active');

    return () => {
      document.documentElement.classList.remove('stea-checkout-page-active');
      document.body.classList.remove('stea-checkout-page-active');
    };
  }, []);

  // Auth check — driven by shared CustomerAuth provider (no duplicate fetch).
  //
  // Rules:
  //   • Provider is still checking → wait (don't redirect, don't mark done).
  //   • Provider authenticated === false (401 from /api/auth/me) → login.
  //   • Provider authenticated === true with user → mark authChecked so
  //     downstream plan/business-settings flows can proceed.
  //   • Provider error (timeout / network) → show a recovery route via
  //     customerAuth.refetch() hook + keep login fallback as hard fail-safe.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;

    if (customerAuth.checking) {
      // Provider fetch still in-flight. Wait (also respect bounded timeout).
      return;
    }

    if (customerAuth.error === 'network') {
      // Network timeout. Try ONE explicit refetch so a transient slow-network
      // blip doesn't bounce the user to login while their cookie is valid.
      let cancelled = false;
      customerAuth
        .refetch()
        .then((ok) => {
          if (cancelled) return;
          if (!ok) {
            router.replace(`/login?next=/checkout/${planCode}?cycle=${safeCycle}`);
          }
          // If ok=true, next effect tick will see authenticated=true and
          // setAuthChecked below.
        })
        .catch(() => {
          if (!cancelled) {
            router.replace(`/login?next=/checkout/${planCode}?cycle=${safeCycle}`);
          }
        });
      return () => {
        cancelled = true;
      };
    }

    if (customerAuth.authenticated === false) {
      // Explicit 401 → route to login.
      router.replace(`/login?next=/checkout/${planCode}?cycle=${safeCycle}`);
      // Still mark checked so any error fallback rendering below doesn't loop.
      t = setTimeout(() => setAuthChecked(true), 0);
      return () => {
        if (t) clearTimeout(t);
      };
    }

    if (customerAuth.authenticated === true) {
      // Provider already showed valid session + user. Unblock checkout.
      setAuthChecked(true);
      return;
    }
  }, [
    customerAuth.checking,
    customerAuth.authenticated,
    customerAuth.error,
    customerAuth.user,
    customerAuth.refetch,
    planCode,
    router,
    safeCycle,
  ]);

  // Fetch plan / payment methods / business settings in parallel
  // PART 21 — dedupedFetch / dedupedJson reduce duplicate fetches when
  // the same endpoints run during the same tick / navigation window.
  //
  // FRESHNESS GUARANTEE:
  //   • /api/plans             -> dedupedFetch w/o TTL (only in-flight dedup,
  //                               fresh plan amounts since this is checkout).
  //   • /api/business-settings -> dedupedJson 15s short TTL (non-financial
  //                               display copy only — payment authority is
  //                               unaffected).
  useEffect(() => {
    if (!authChecked) return;
    let cancelled = false;

    setPlanError(null);

    // Plan — only in-flight dedup, NO value caching (checkout = authoritative).
    dedupedFetch('/api/plans')
      .then(async (res) => {
        if (!res.ok) throw new Error(`Plans request failed (${res.status})`);
        const data = (await res.json()) as ApiPlan[];
        if (cancelled) return;
        const found = data.find((p) => p.code === planCode) ?? null;
        setPlan(found);
      })
      .catch((err) => {
        if (cancelled) return;
        setPlan(null);
        setPlanError(err?.message || 'Failed to load plan.');
      });

    // Business settings — 15s short-TTL (display copy only, safe).
    dedupedJson<BusinessSettings>('/api/business-settings', {
      ttlMs: 15_000,
    })
      .then((data) => {
        if (cancelled) return;
        if (data && typeof data === 'object') {
          setBusinessSettings(data);
        }
      })
      .catch(() => {
        // Non-fatal — checkout still works without business settings.
      });

    return () => {
      cancelled = true;
    };
  }, [authChecked, planCode]);

  const planLoading = plan === undefined;
  const planNotFound = plan === null && !planError;

  const createSteaOrder = async () => {
    if (!plan) {
      console.error('[stea-checkout] ORDER_CHECKOUT_STARTED skipped: no plan loaded');
      return null;
    }

    console.info('[stea-checkout] ORDER_CHECKOUT_STARTED', {
      planCode: plan.code,
      cycle: safeCycle,
      preferredCurrency: preferredCheckoutCurrency || undefined,
    });

    try {
      const createRes = await masterApiFetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planCode: plan.code,
          billingPeriod: safeCycle,
          ...(preferredCheckoutCurrency
            ? { preferredCurrency: preferredCheckoutCurrency }
            : {}),
        }),
      });

      const createData = await createRes.json().catch(() => ({}));

      if (!createRes.ok || !createData?.order) {
        const safeErr = createData?.error || 'Failed to create order. Please try again.';
        console.error('[stea-checkout] ORDER_CREATE_FAILED', {
          status: createRes.status,
          serverError: typeof createData?.error === 'string' ? createData.error : undefined,
        });
        setSubmitError(safeErr);
        return null;
      }

      const order = createData.order;

      console.info('[stea-checkout] ORDER_CREATED', {
        orderId: order.id,
        orderNumber: order.order_number || undefined,
        status: order.status,
      });

      if (order.status === 'payment_review') {
        router.replace(`/dashboard/order?id=${order.id}`);
        return null;
      }

      if (
        createData?.existingOpenOrder &&
        (String(order.plan_code || '') !== String(plan.code) ||
          String(order.billing_period || '') !== String(safeCycle))
      ) {
        router.replace(`/dashboard/order?id=${order.id}`);
        return null;
      }

      return order;
    } catch (err) {
      console.error('[stea-checkout] ORDER_CREATE_EXCEPTION', {
        message: err instanceof Error ? err.message : typeof err === 'string' ? err : 'unknown',
      });
      setSubmitError('Network error while creating order. Please check your connection and try again.');
      return null;
    }
  };

  const startStripeCheckout = async () => {
    // Multi-guard against double / parallel starts from re-renders, refresh,
    // or multi-tab races. Real open-order reuse is handled server-side in the
    // existing createSteaOrder resolver.
    if (preparingStartedRef.current || stripePreparing || stripeIntent || !plan) {
      console.warn('[stea-checkout] startStripeCheckout blocked by guard', {
        preparingStarted: preparingStartedRef.current,
        stripePreparing,
        hasStripeIntent: !!stripeIntent,
        hasPlan: !!plan,
      });
      return;
    }
    if (!stripePromise) {
      console.error('[stea-checkout] STRIPE_NOT_INITIALIZED: pk key missing or load failed');
      setSubmitError('Secure payment is temporarily unavailable.');
      return;
    }
    preparingStartedRef.current = true;
    setStripePreparing(true);
    setSubmitError('');

    const SPLASH_MIN_MS = reduceMotion ? 0 : 650;
    const startedAt = Date.now();

    try {
      const order = await createSteaOrder();
      if (!order) {
        // createSteaOrder already logged + set submitError for all internal
        // failure branches.  Simply exit; the finally block below cleans up
        // the ref so the user can press Retry.
        return;
      }

      console.info('[stea-checkout] STRIPE_INTENT_REQUEST_STARTED', {
        orderId: order.id,
      });

      const intentRes = await masterApiFetch(`/api/orders/${order.id}/stripe-intent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const intentData = await intentRes.json().catch(() => ({}));

      if (!intentRes.ok || !intentData?.clientSecret) {
        const serverErr =
          typeof intentData?.error === 'string' ? intentData.error : undefined;

        console.error('[stea-checkout] STRIPE_INTENT_REQUEST_FAILED', {
          orderId: order.id,
          status: intentRes.status,
          serverError: serverErr,
          hasClientSecret: Boolean(intentData?.clientSecret),
        });

        setSubmitError(serverErr || 'Secure payment is temporarily unavailable.');
        return;
      }

      console.info('[stea-checkout] STRIPE_INTENT_RECEIVED', {
        orderId: order.id,
        amount: intentData.amount,
        currency: intentData.currency,
      });

      // Guarantee a brief premium splash even if backend is instant, so the
      // animation is perceived instead of flashing.
      const elapsed = Date.now() - startedAt;
      const remaining = Math.max(0, SPLASH_MIN_MS - elapsed);
      if (remaining > 0) {
        await new Promise<void>((r) => setTimeout(r, remaining));
      }
      setStripeIntent(intentData as StripeIntentData);
    } catch (err) {
      console.error('[stea-checkout] STRIPE_INTENT_EXCEPTION', {
        message: err instanceof Error ? err.message : typeof err === 'string' ? err : 'unknown',
      });
      setSubmitError('Network error. Please check your connection and try again.');
    } finally {
      // CRITICAL: always release the guard so Retry works after any failure.
      // Without this reset, one failed createSteaOrder permanently blocks all
      // subsequent stripe-intent attempts and the UI shows a dead spinner.
      preparingStartedRef.current = false;
      setStripePreparing(false);
    }
  };

  // Automatically prepare the existing secure checkout.
  // The ref prevents React re-renders from creating duplicate initialization calls.
  useEffect(() => {
    if (!authChecked || !plan || stripeIntent || stripePreparing || autoStripeStartedRef.current) {
      return;
    }

    if (!stripePromise) {
      autoStripeStartedRef.current = true;
      setSubmitError('Secure checkout could not load.');
      return;
    }

    autoStripeStartedRef.current = true;
    void startStripeCheckout();

    // startStripeCheckout intentionally reuses the existing production order/payment flow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authChecked, plan, stripeIntent, stripePreparing]);

  const retryStripeCheckout = () => {
    autoStripeStartedRef.current = true;
    setSubmitError('');
    void startStripeCheckout();
  };

  const stripeElementsOptions = useMemo<StripeElementsOptions | null>(() => {
    if (!stripeIntent?.clientSecret) return null;
    return {
      clientSecret: stripeIntent.clientSecret,
      loader: 'auto',
      appearance: {
        theme: light ? 'stripe' : 'night',
        variables: {
          colorPrimary: STEA_ORANGE,
          colorBackground: light ? '#FFFFFF' : '#0B0D14',
          colorText: light ? '#231E1B' : '#F7F7F8',
          colorTextSecondary: light ? '#6D6055' : '#9CA3AF',
          colorDanger: light ? '#A32529' : '#EF4444',
          borderRadius: '14px',
          fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
          spacingUnit: '5px',
        },
        rules: {
          '.Input': {
            backgroundColor: light ? '#FFFFFF' : '#151820',
            border: light ? '1px solid #C9BDAF' : '1px solid rgba(255,255,255,0.10)',
            boxShadow: light ? 'none' : 'inset 0 1px 0 rgba(255,255,255,0.04)',
          },
          '.Input:focus': {
            border: '1px solid #F7941D',
            boxShadow: '0 0 0 2px rgba(247,148,29,0.18)',
          },
          '.Tab': {
            backgroundColor: light ? '#FFFFFF' : '#151820',
            border: light ? '1px solid #C9BDAF' : '1px solid rgba(255,255,255,0.10)',
          },
          '.Tab--selected': {
            border: '1px solid rgba(247,148,29,0.72)',
            boxShadow: '0 0 0 1px rgba(247,148,29,0.10), 0 12px 30px rgba(247,148,29,0.10)',
          },
          '.Label': {
            color: light ? '#4F453F' : 'rgba(229,231,235,0.82)',
          },
        },
      },
    };
  }, [stripeIntent, light]);

  // PaymentElement-level options (not Elements-level).  These control how
  // payment methods are presented: tabs layout exposes all methods as
  // selectable tabs instead of an accordion that hides everything except
  // Card.  paymentMethodOrder puts card first, then Link, then regional
  // methods.  wallets.link='auto' lets Stripe show Link whenever it's
  // available for this PaymentIntent — not buried inside the Card form.
  const paymentElementOptions = useMemo<StripePaymentElementOptions>(() => ({
    layout: {
      type: 'tabs' as const,
      defaultCollapsed: false,
    },
    paymentMethodOrder: ['card', 'link', 'alipay', 'wechat_pay'],
    wallets: {
      link: 'auto' as const,
    },
  }), []);

  // Auth check loading
  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#070914] flex items-center justify-center">
        <div className="w-8 h-8 border-3 border-stea-primary/30 border-t-stea-primary rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#070914] text-white">
      <Header />
      <main className="pt-6 pb-12 md:pt-8 md:pb-16">
        <motion.div
          initial={entrance.initial}
          animate={entrance.animate}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto max-w-[1220px] px-4 md:px-6"
        >
          {/* Premium back control. During an active in-flight payment
              submission we avoid leaving so a Stripe redirect is not killed. */}
          <div className="mb-5">
            <Link
              href="/pricing"
              aria-disabled={paymentSubmitted || stripePreparing || confirmingInForm}
              onClick={(e) => {
                if (paymentSubmitted || stripePreparing || confirmingInForm) {
                  e.preventDefault();
                }
              }}
              className="group inline-flex h-9 min-h-[36px] items-center gap-1.5 rounded-[12px] border border-white/[0.10] bg-white/[0.03] px-3 text-[12.5px] font-medium text-white/58 transition-all duration-200 hover:border-[#F7941D]/35 hover:bg-white/[0.05] hover:text-[#F7941D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7941D]/55 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-white/58 disabled:hover:border-white/[0.10] motion-reduce:transition-none"
            >
              <ArrowLeft
                size={14}
                className="transition-transform duration-200 group-hover:-translate-x-[2px] motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
              />
              {t.checkout.backToPlans}
            </Link>
          </div>

          {businessSettings?.checkout_notice && (
            <div className="mb-4 rounded-xl bg-[#F7941D]/10 border border-[#F7941D]/25 px-4 py-3 text-[13px] text-white/58">
              {businessSettings.checkout_notice}
            </div>
          )}

          {submitError && !plan && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-sm text-red-100"
            >
              {submitError}
            </div>
          )}

          {/* Plan loading */}
          {planLoading && (
            <div className="flex items-center justify-center py-20">
              <div className="w-8 h-8 border-3 border-stea-primary/30 border-t-stea-primary rounded-full animate-spin" />
            </div>
          )}

          {/* Plan error */}
          {planError && !planLoading && (
            <div className="max-w-md mx-auto rounded-[24px] border border-white/10 bg-[#0D1019] shadow-[0_20px_60px_rgba(2,6,23,0.22)] p-6 text-center">
              <div className="w-12 h-12 rounded-xl mx-auto mb-3 flex items-center justify-center bg-red-500/10 text-red-300">
                <AlertCircle size={22} strokeWidth={2} />
              </div>
              <h3 className="text-[16px] font-bold text-white mb-1">
                {t.checkout.couldntLoadPlan}
              </h3>
              <p className="text-[13px] text-white/58 mb-4">{planError}</p>
              <button
                onClick={() => window.location.reload()}
                className="btn-stea inline-flex items-center gap-1.5 h-10 px-4 rounded-[13px] bg-white/[0.04] border border-white/10 text-white text-[13px] font-semibold hover:border-[#F7941D]/40 hover:text-[#F7941D]"
              >
                <RefreshCw size={13} />
                {t.common.retry || t.checkout.tryAgain}
              </button>
            </div>
          )}

          {/* Plan not found */}
          {planNotFound && (
            <div className="max-w-md mx-auto rounded-[24px] border border-white/10 bg-[#0D1019] shadow-[0_20px_60px_rgba(2,6,23,0.22)] p-6 text-center">
              <div className="w-12 h-12 rounded-xl mx-auto mb-3 flex items-center justify-center bg-white/[0.04] text-white/48">
                <AlertCircle size={22} strokeWidth={2} />
              </div>
              <h3 className="text-[16px] font-bold text-white mb-1">
                {t.checkout.planNotFound}
              </h3>
              <p className="text-[13px] text-white/58 mb-4">
                {t.checkout.planNotFoundDescription.replace('{plan}', planCode)}
              </p>
              <Link
                href="/pricing"
                className="btn-stea inline-flex items-center gap-1.5 h-10 px-4 rounded-[13px] bg-gradient-to-r from-[#F7941D] to-[#F06B0D] text-white text-[13px] font-semibold shadow-[0_14px_34px_rgba(247,148,29,0.20)]"
              >
                {t.checkout.viewPlans}
                <ArrowRight size={13} />
              </Link>
            </div>
          )}

          {/* Premium direct checkout */}
          {!planLoading && !planError && plan && (
            <AnimatePresence mode="wait">
              {!stripeIntent && !submitError ? (
                <motion.section
                  key="preparing-checkout"
                  initial={reduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.985 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={reduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.99 }}
                  transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                  className="relative mx-auto flex min-h-[460px] max-w-[640px] flex-col items-center justify-center overflow-hidden rounded-[28px] border border-white/[0.09] bg-[#090B12] px-6 py-14 text-center shadow-[0_32px_110px_rgba(2,6,23,0.44)] md:min-h-[540px]"
                >
                  <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_32%,rgba(247,148,29,0.14),transparent_38%)]" />

                  <div className="relative z-10 flex w-full flex-col items-center">
                    <SteaBrand
                      size={26}
                      textPx={13}
                      href={null}
                      className="mb-9 text-white"
                    />

                    <div className="relative mx-auto mb-10 h-24 w-24">
                      <motion.div
                        animate={
                          reduceMotion
                            ? undefined
                            : { rotate: 360 }
                        }
                        transition={
                          reduceMotion
                            ? undefined
                            : { duration: 2.6, repeat: Infinity, ease: 'linear' }
                        }
                        className="absolute inset-0 rounded-full border border-white/[0.07] border-t-[#F7941D] border-r-[#F7941D]/40 shadow-[0_0_44px_rgba(247,148,29,0.14)]"
                      />
                      <div className="absolute inset-[11px] flex items-center justify-center rounded-full border border-[#F7941D]/15 bg-[#F7941D]/[0.08] text-[#F7941D]">
                        <LockKeyhole size={28} strokeWidth={2} />
                      </div>
                    </div>

                    <div className="text-[11px] font-extrabold uppercase tracking-[0.26em] text-[#F7941D]">
                      {t.checkout.preparingCheckoutEyebrow}
                    </div>

                    <h1 className="mt-4 text-[30px] font-bold tracking-tight text-white md:text-[36px]">
                      {t.checkout.preparingCheckoutTitle}
                    </h1>

                    <p className="mx-auto mt-3 max-w-sm text-[14px] leading-6 text-white/52 md:text-[15px]">
                      {t.checkout.preparingCheckoutSubtitle}
                    </p>

                    <p className="mt-12 text-[12px] text-white/34">
                      {t.checkout.preparingCheckoutNote}
                    </p>
                  </div>
                </motion.section>
              ) : !stripeIntent && submitError ? (
                <motion.section
                  key="checkout-error"
                  initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.26 }}
                  className="mx-auto max-w-xl rounded-[28px] border border-red-400/15 bg-[#0D1019] p-7 text-center shadow-[0_30px_90px_rgba(2,6,23,0.32)] md:p-9"
                >
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-red-400/15 bg-red-400/[0.08] text-red-300">
                    <AlertCircle size={25} />
                  </div>

                  <h2 className="mt-5 text-[25px] font-bold text-white">
                    {t.checkout.secureCheckoutCouldNotLoad}
                  </h2>

                  <p className="mx-auto mt-2 max-w-md text-[14px] leading-6 text-white/52">
                    {submitError}
                  </p>

                  <button
                    type="button"
                    onClick={retryStripeCheckout}
                    disabled={stripePreparing || !stripePromise}
                    className="group mt-7 inline-flex h-14 min-h-[56px] items-center justify-center gap-2 rounded-[17px] bg-gradient-to-r from-[#F7941D] to-[#F06B0D] px-7 text-[14px] font-semibold text-white shadow-[0_18px_44px_rgba(247,148,29,0.20)] transition hover:-translate-y-0.5 hover:shadow-[0_24px_58px_rgba(247,148,29,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7941D]/60 disabled:cursor-not-allowed disabled:opacity-50 disabled:transform-none disabled:shadow-none motion-reduce:transform-none"
                  >
                    <RefreshCw size={15} />
                    {stripePreparing ? t.common.retrying : t.checkout.retrySecureCheckout}
                  </button>
                </motion.section>
              ) : (
                <motion.div
                  key="payment-workspace"
                  initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  className="grid gap-6 md:h-[calc(100dvh-150px)] md:min-h-0 md:grid-cols-[minmax(0,1.16fr)_minmax(350px,0.84fr)] md:items-stretch md:overflow-hidden lg:gap-7"
                >
                  {/* Payment */}
                  <section className="stea-checkout-scroll order-1 rounded-[26px] border border-white/[0.09] bg-[#090B12] p-5 pb-9 shadow-[0_26px_80px_rgba(2,6,23,0.18)] sm:p-6 sm:pb-9 md:h-full md:max-h-full md:min-h-0 md:overflow-y-auto md:overscroll-contain">
                    <div className="mb-6">
                      <SteaBrand
                        size={26}
                        textPx={13}
                        href={null}
                        className="mb-5 text-white"
                      />

                      <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.22em] text-[#F7941D]">
                        <LockKeyhole size={12} />
                        {t.checkout.secureCheckout}
                      </div>

                      <div className="mt-3 flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-4">
                        <h1 className="text-[27px] font-bold tracking-tight text-white md:text-[32px]">
                          {t.checkout.completeYourPayment}
                        </h1>

                        {authUser && (
                          <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-white/52">
                            <Check
                              size={13}
                              className="flex-shrink-0 text-stea-connected"
                              strokeWidth={2.7}
                            />
                            <span className="shrink-0">{t.checkout.signedInAs}</span>
                            <span className="min-w-0 truncate font-medium text-white/72">
                              {authUser.email}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mb-6 flex min-h-[78px] flex-col items-stretch gap-3 rounded-[19px] border border-white/[0.08] bg-white/[0.025] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-[16px] border border-[#F7941D]/20 bg-[#F7941D]/10 text-[12px] font-black text-[#F7941D]">
                          {plan.bandwidth_limit_gb}
                        </div>

                        <div className="min-w-0">
                          <div className="truncate text-[15px] font-bold text-white">
                            {plan.name}
                          </div>
                          <div className="mt-0.5 text-[12.5px] text-white/48">
                            {cycleLabel} billing · {devicesLabel(plan.max_devices, t.checkout)}
                          </div>
                        </div>
                      </div>

                      <div className="text-left sm:text-right">
                        <div className="text-[11px] uppercase tracking-[0.16em] text-white/32">
                          {t.checkout.total}
                        </div>
                        <div className="mt-1 text-[25px] font-bold text-white leading-none">
                          {stripeIntent
                            ? formatMoney(stripeIntent.amount, stripeIntent.currency)
                            : formatPrice(price)}
                        </div>
                      </div>
                    </div>

                    <div className="mb-4">
                      <h2 className="text-[17px] font-bold text-white">
                        {t.checkout.payWith}
                      </h2>
                      <p className="mt-1 text-[12.5px] leading-5 text-white/44">
                        {t.checkout.payWithSubtitle}
                      </p>
                    </div>

                    {submitError && (
                      <div
                        role="alert"
                        className="mb-4 rounded-[18px] border border-red-400/20 bg-red-400/[0.08] px-4 py-3 text-[13px] text-red-200"
                      >
                        {submitError}
                      </div>
                    )}

                    {stripeElementsOptions && stripePromise && stripeIntent && (
                      <div className="rounded-[21px] border border-white/[0.09] bg-[#0D1019] p-5">
                        <Elements stripe={stripePromise} options={stripeElementsOptions}>
                          <StripePaymentForm
                            orderId={stripeIntent.orderId}
                            disabled={stripePreparing}
                            amountLabel={`Pay ${formatMoney(stripeIntent.amount, stripeIntent.currency)} securely`}
                            onError={setSubmitError}
                            paymentElementOptions={paymentElementOptions}
                            onConfirmingChange={(next) => {
                              setConfirmingInForm(next);
                              if (next) setPaymentSubmitted(true);
                            }}
                          />
                        </Elements>
                      </div>
                    )}

                    <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-white/44">
                      <span className="inline-flex items-center gap-1.5">
                        <Shield size={13} className="text-[#F7941D]" />
                        {t.checkout.securePaymentProcessing}
                      </span>
                      <span className="text-white/22">{t.checkout.billingSep}</span>
                      <span>{t.checkout.steaNeverStoresCard}</span>
                    </div>
                  </section>

                  {/* Summary */}
                  <aside className="stea-checkout-scroll order-2 md:h-full md:max-h-full md:min-h-0 md:overflow-y-auto md:overscroll-contain">
                    <div className="relative overflow-hidden rounded-[25px] border border-white/[0.095] bg-[#0D1019] p-[24px] shadow-[0_26px_80px_rgba(2,6,23,0.20)]">
                      <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgba(247,148,29,0.20),rgba(247,148,29,0)_70%)]" />

                      <div className="relative">
                        <div className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-white/38">
                          {t.checkout.yourOrder}
                        </div>

                        <div className="mt-5 flex items-start justify-between gap-5">
                          <div className="min-w-0">
                            <div className="text-[18px] font-bold text-white leading-tight">
                              {plan.name}
                            </div>
                            <div className="mt-1 text-[13px] text-white/52">
                              {cycleLabel} · {devicesLabel(plan.max_devices, t.checkout)}
                            </div>
                          </div>

                          <div className="flex-shrink-0 text-[34px] font-bold leading-none tracking-tight text-white">
                            {stripeIntent
                              ? formatMoney(stripeIntent.amount, stripeIntent.currency)
                              : formatPrice(price)}
                          </div>
                        </div>

                        <div className="my-6 h-px bg-white/10" />

                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between text-[14px] text-white/58">
                            <span>{t.checkout.plan}</span>
                            <span>
                              {stripeIntent
                                ? formatMoney(stripeIntent.amount, stripeIntent.currency)
                                : formatPrice(price)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-[14px] text-white/58">
                            <span>{t.checkout.tax}</span>
                            <span>{t.checkout.included}</span>
                          </div>

                          <div className="flex items-center justify-between text-[14px] text-white/58">
                            <span>{t.checkout.activation}</span>
                            <span className="font-semibold text-stea-connected">{t.checkout.free}</span>
                          </div>
                        </div>

                        <div className="my-5 h-px bg-white/10" />

                        <div className="space-y-2.5 text-[13px] text-white/56">
                          <span className="flex items-center gap-2">
                            <Check size={13.5} className="text-stea-connected flex-shrink-0" strokeWidth={2.7} />
                            {plan.bandwidth_limit_gb} GB/month
                          </span>

                          <span className="flex items-center gap-2">
                            <Check size={13.5} className="text-stea-connected flex-shrink-0" strokeWidth={2.7} />
                            {devicesLabel(plan.max_devices, t.checkout)}
                          </span>

                          <span className="flex items-center gap-2">
                            <Check size={13.5} className="text-stea-connected flex-shrink-0" strokeWidth={2.7} />
                            {t.checkout.instantActivation}
                          </span>

                          <span className="flex items-center gap-2">
                            <Check size={13.5} className="text-stea-connected flex-shrink-0" strokeWidth={2.7} />
                            {t.checkout.secureCheckout}
                          </span>
                        </div>

                        <div className="mt-6 flex items-start gap-3 rounded-[18px] border border-stea-connected/15 bg-stea-connected/[0.045] p-4">
                          <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[14px] border border-stea-connected/20 bg-stea-connected/10 text-stea-connected">
                            <CheckCircle2 size={17} strokeWidth={2.4} />
                          </div>

                          <div>
                            <div className="text-[13.5px] font-semibold text-white leading-snug">
                              {t.checkout.moneyBackGuarantee}
                            </div>
                            <p className="mt-0.5 text-[12px] leading-5 text-white/44">
                              {t.checkout.notSatisfiedRefund}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </aside>
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </motion.div>
      </main>
      <Footer />
    </div>
  );
}

export default function CheckoutPage({ params }: { params: { plan: string } }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#070914]" />}>
      <CheckoutInner params={params} />
    </Suspense>
  );
}
