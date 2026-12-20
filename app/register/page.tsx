'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Lock, Mail, Languages } from 'lucide-react';
import { masterApiFetch } from '@/lib/masterApi';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import type { Locale } from '@/lib/i18n/config';
import { toSafeNextUrl } from '@/lib/safeRedirect';
import { useCustomerAuth } from '@/lib/customerAuth';
import {
  getReferralCodeFromUrl,
  getStoredReferralCode,
  storeReferralCode,
  clearStoredReferralCode,
} from '@/lib/referralCode';
import {
  startGoogleSignIn,
  handleGoogleRedirectResult,
  consumeStoredRedirectError,
} from '@/lib/googleAuth';
import GoogleIcon from '@/components/icons/GoogleIcon';
import SteaBrand from '@/components/stea/SteaBrand';

type BillingCycle = 'monthly' | 'quarterly' | 'yearly';

const CYCLE_LABEL: Record<BillingCycle, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

function formatPlanBadge(
  nextUrl: string,
  opts: {
    locale: string;
    trialName?: string;
    monthly?: string;
    quarterly?: string;
    yearly?: string;
  }
): string | null {
  const { locale, trialName, monthly, quarterly, yearly } = opts;
  if (!nextUrl) return null;
  if (nextUrl.startsWith('/trial')) {
    return trialName ?? 'Free Trial';
  }
  const match = nextUrl.match(/^\/checkout\/([^?#/]+)/);
  if (!match) return null;
  const code = match[1];
  const queryIdx = nextUrl.indexOf('?');
  let cycle: BillingCycle | null = null;
  if (queryIdx !== -1) {
    const params = new URLSearchParams(nextUrl.slice(queryIdx + 1));
    const raw = params.get('cycle');
    if (raw === 'monthly' || raw === 'quarterly' || raw === 'yearly') {
      cycle = raw;
    }
  }
  const gbMatch = code.match(/^(\d+)gb$/i);
  if (!gbMatch) {
    if (/^[A-Za-z0-9_-]{2,20}$/.test(code)) return code.toUpperCase();
    return null;
  }
  const gb = Number(gbMatch[1]);
  const cycleCycleLabel: Record<BillingCycle, string> = {
    monthly: monthly ?? CYCLE_LABEL.monthly,
    quarterly: quarterly ?? CYCLE_LABEL.quarterly,
    yearly: yearly ?? CYCLE_LABEL.yearly,
  };
  const size = locale === 'zh-CN' ? `${gb}GB 套餐` : `${gb} GB`;
  return cycle ? `${size} • ${cycleCycleLabel[cycle]}` : size;
}

function RegisterInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const safeNext = toSafeNextUrl(searchParams?.get('next'), '/dashboard');

  const { authenticated, checking: authChecking, refetch: authRefetch } = useCustomerAuth();

  const { t, locale, setLocale } = useTranslation();
  const copy = t.customerAuth;

  // Registration email INITIAL VALUE only — never trusted, never authenticating.
  // Comes from the public /trial page redirect: /register?email=<encoded>&next=…
  // Server zod validation on /api/auth/register still validates the final email.
  const initialEmail = useMemo(() => {
    const raw = searchParams?.get('email');
    if (!raw) return '';
    const trimmed = String(raw).trim().toLowerCase();
    if (trimmed.length < 5 || trimmed.length > 200) return '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return '';
    return trimmed;
  }, [searchParams]);

  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [showChecking, setShowChecking] = useState(false);
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [redirectChecked, setRedirectChecked] = useState(false);
  const passwordOk = password.length >= 6;
  const passwordsMatch = password === confirmPassword && password.length > 0;

  // If the user got here with a prefilled `?email=` but later the URL changes
  // (e.g. language switch) we don't want to clobber the user's edits so the
  // initial state is only applied once via useState().
  useEffect(() => {
    // When initialEmail is non-empty and the user hasn't typed yet, fill the
    // field in a way that doesn't override any manual edits on re-render.
    if (initialEmail && email === '') {
      setEmail(initialEmail);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEmail]);

  const planBadge = useMemo(() => formatPlanBadge(safeNext, {
    locale,
    trialName: t.pricing?.trialName,
    monthly: t.pricing?.monthly,
    quarterly: t.pricing?.quarterly,
    yearly: t.pricing?.yearly,
  }), [safeNext, locale, t]);

  /* -- If already authenticated, bounce to the intended destination silently. -- */
  useEffect(() => {
    let cancelled = false;
    if (authenticated === true) {
      router.replace(safeNext);
      return;
    }
    const tId = setTimeout(() => {
      if (!cancelled && authenticated === null) setShowChecking(true);
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(tId);
    };
  }, [authenticated, safeNext, router]);

  /* -- Capture referral code from URL ?ref= or localStorage. -- */
  useEffect(() => {
    const fromUrl = searchParams
      ? getReferralCodeFromUrl(searchParams)
      : null;
    if (fromUrl) {
      storeReferralCode(fromUrl);
      setReferralCode(fromUrl);
      return;
    }
    const stored = getStoredReferralCode();
    if (stored) setReferralCode(stored);
  }, [searchParams]);

  /* -- Restore Google redirect bounce errors. -- */
  useEffect(() => {
    const stored = consumeStoredRedirectError();
    if (stored) setError(stored);
  }, []);

  /* -- Resolve a Google redirect roundtrip if one is pending. -- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await handleGoogleRedirectResult({
          referralCode,
          onAuthRefetch: async () => {
            await authRefetch();
          },
          replace: (url) => {
            if (!cancelled) router.replace(url);
          },
          onError: (m) => {
            if (!cancelled) setError(m);
          },
        });
      } finally {
        if (!cancelled) setRedirectChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Fire once: capture referral code value at mount for the roundtrip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRegister = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!passwordOk) {
      setError('Password needs at least 6 characters.');
      return;
    }
    if (!passwordsMatch) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await masterApiFetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, referralCode: referralCode || undefined }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const msg: string = data?.error || '';
        if (msg.toLowerCase().includes('already exists')) {
          setError('An account with this email already exists. Sign in instead.');
        } else if (data?.code === 'WEAK_PASSWORD' || /6 character/.test(msg)) {
          setError('Password needs at least 6 characters.');
        } else if (/valid email/.test(msg) || /email format/i.test(msg) || /email.*invalid/i.test(msg)) {
          setError('Enter a valid email address.');
        } else {
          setError("Couldn't create your account. Check your connection and try again.");
        }
        return;
      }
      // Backend has set the session cookie via setScopedSession().
      // Sync the auth context BEFORE navigating so the dashboard's
      // CustomerAuthProvider doesn't race and redirect to /login.
      await authRefetch();
      setPassword('');
      setConfirmPassword('');
      clearStoredReferralCode();
      router.replace(safeNext);
    } catch {
      setError("Couldn't create your account. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    await startGoogleSignIn({
      next: safeNext,
      referralCode,
      onLoading: setGoogleLoading,
      onError: (m) => setError(m),
      onSuccess: () => clearStoredReferralCode(),
      onAuthRefetch: async () => {
        await authRefetch();
      },
      replace: (url) => router.replace(url),
    });
  };

  const locales: Array<{ id: Locale; label: string }> = [
    { id: 'en', label: 'EN' },
    { id: 'zh-CN', label: '中文' },
  ];

  const anyLoading = loading || googleLoading;

  if (authenticated === true) {
    return (
      <main className="min-h-screen bg-stea-bg-primary px-4 py-8 flex items-center justify-center">
        <div className="text-sm text-stea-text-secondary">{copy.redirecting}</div>
      </main>
    );
  }

  if (!redirectChecked) {
    return (
      <main className="min-h-screen bg-stea-bg-primary px-4 py-8 flex items-center justify-center">
        <div className="text-sm text-stea-text-secondary">{copy.preparingSignIn}</div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stea-bg-primary px-4 py-6 sm:py-8 flex items-start sm:items-center justify-center overflow-hidden">
      <section className="w-full max-w-md py-2">
        <div className="flex justify-end mb-4">
          <div className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.045] p-1" aria-label="Language">
            <Languages className="w-4 h-4 mx-2 text-stea-text-light" />
            {locales.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setLocale(item.id)}
                className={`min-h-9 rounded-lg px-2.5 text-xs font-bold ${
                  locale === item.id ? 'bg-stea-primary text-white' : 'text-stea-text-secondary hover:bg-stea-bg-secondary'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="rounded-3xl border border-white/10 bg-white/[0.055] backdrop-blur-xl p-5 sm:p-8 shadow-stea-lg"
        >
          <div className="mb-6 text-center">
            <div className="mb-3 flex justify-center">
              <SteaBrand product="VPN" href={null} size={44} textPx={18} priority />
            </div>

            {planBadge && (
              <div className="mx-auto mt-3 inline-flex items-center rounded-full bg-stea-primary/10 px-3 py-1 text-xs font-bold tracking-wide text-stea-primary">
                {planBadge}
              </div>
            )}

            {referralCode && (
              <div className="mx-auto mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clipRule="evenodd" /></svg>
                {copy.referralApplied}
              </div>
            )}

            <h1 className="mt-3 text-2xl font-bold text-stea-text-primary">
              {copy.registerTitle}
            </h1>
            <p className="mt-2 text-sm text-stea-text-secondary">
              {copy.registerDescription}
            </p>
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={anyLoading}
            className="mb-4 flex h-[50px] min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-white/10 bg-white/[0.045] text-[14.5px] font-semibold text-stea-text-primary shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-stea-primary/40 hover:shadow-md active:translate-y-0 active:shadow-sm disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <GoogleIcon size={18} />
            <span>
              {googleLoading ? copy.connecting : copy.continueWithGoogle}
            </span>
          </button>

          <div className="mb-4 flex items-center gap-3">
            <div className="h-px flex-1 bg-stea-border" />
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-stea-text-light">
              {copy.orDivider}
            </span>
            <div className="h-px flex-1 bg-stea-border" />
          </div>

          {error && (
            <div role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-600">
              {error}
            </div>
          )}

          {showChecking && authChecking && authenticated === null && (
            <div className="mb-3 text-center text-xs text-stea-text-light">
              {copy.checkingAccount}
            </div>
          )}

          <form onSubmit={handleRegister} className="space-y-4">
            <label className="block text-sm font-semibold text-stea-text-secondary">
              <span className="mb-1.5 inline-block">{copy.email}</span>
              <span className="relative block">
                <Mail className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-stea-text-light" />
                <input
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  disabled={anyLoading}
                  placeholder="you@example.com"
                  className="h-12 min-h-[48px] w-full rounded-xl border border-stea-border bg-stea-bg-primary pl-11 pr-4 text-[15px] text-stea-text-primary placeholder:text-stea-text-light outline-none transition focus:border-stea-primary focus:ring-2 focus:ring-stea-primary/20 disabled:opacity-60"
                />
              </span>
            </label>

            <label className="block text-sm font-semibold text-stea-text-secondary">
              <span className="mb-1.5 inline-block">{copy.password}</span>
              <span className="relative block">
                <Lock className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-stea-text-light" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={6}
                  required
                  disabled={anyLoading}
                  className="h-12 min-h-[48px] w-full rounded-xl border border-stea-border bg-stea-bg-primary pl-11 pr-12 text-[15px] text-stea-text-primary outline-none transition focus:border-stea-primary focus:ring-2 focus:ring-stea-primary/20 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-2 top-1/2 flex min-h-[40px] w-10 -translate-y-1/2 items-center justify-center rounded-lg text-stea-text-light hover:bg-white"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </span>
              <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                <span
                  className={
                    password.length === 0
                      ? 'text-stea-text-light'
                      : passwordOk
                        ? 'text-emerald-600'
                        : 'text-amber-600'
                  }
                >
                  {password.length === 0
                    ? 'Minimum 6 characters'
                    : passwordOk
                      ? '✓ Password is ready'
                      : `${6 - password.length} more character${6 - password.length === 1 ? '' : 's'} needed`}
                </span>
                <span className="text-stea-text-light">8+ recommended</span>
              </div>
            </label>

            <label className="block text-sm font-semibold text-stea-text-secondary">
              <span className="mb-1.5 inline-block">Confirm password</span>
              <span className="relative block">
                <Lock className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-stea-text-light" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  minLength={6}
                  required
                  disabled={anyLoading}
                  className="h-12 min-h-[48px] w-full rounded-xl border border-stea-border bg-stea-bg-primary pl-11 pr-12 text-[15px] text-stea-text-primary outline-none transition focus:border-stea-primary focus:ring-2 focus:ring-stea-primary/20 disabled:opacity-60"
                />
              </span>
              {confirmPassword.length > 0 && (
                <div className="mt-2 text-xs">
                  <span
                    className={
                      passwordsMatch
                        ? 'text-emerald-600'
                        : 'text-amber-600'
                    }
                  >
                    {passwordsMatch
                      ? '✓ Passwords match'
                      : 'Passwords do not match'}
                  </span>
                </div>
              )}
            </label>

            <button
              type="submit"
              disabled={anyLoading || !passwordOk || !passwordsMatch}
              className="h-12 min-h-[48px] w-full rounded-xl stea-brand-gradient-to-r text-[15px] font-semibold text-white shadow-stea-sm transition hover:shadow-stea-md hover:-translate-y-px active:translate-y-0 disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:translate-y-0"
            >
              {loading ? copy.creatingAccount : copy.createAccount}
            </button>
          </form>

          <div className="mt-6 text-center text-sm">
            <Link
              href={`/login${safeNext !== '/dashboard' ? `?next=${encodeURIComponent(safeNext)}` : ''}`}
              className="text-stea-primary hover:underline font-medium"
            >
              {copy.alreadyHaveAccount}
            </Link>
          </div>
        </motion.div>
      </section>
    </main>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-stea-bg-primary" />}>
      <RegisterInner />
    </Suspense>
  );
}
