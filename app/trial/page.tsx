'use client';

import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Mail, ArrowRight, ShieldCheck, Zap, Globe, Clock, Loader2 } from 'lucide-react';
import {
  claimTrialRequest,
  buildRegisterRedirectUrl,
  validateTrialEmail,
  type TrialResponse,
  type TrialErrorCode,
} from '@/lib/trial';
import Logo from '@/components/Logo';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { useCustomerAuth } from '@/lib/customerAuth';

const trialSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
});

type TrialForm = z.infer<typeof trialSchema>;

function userMessageForCode(
  code: TrialErrorCode | '',
  t: ReturnType<typeof useTranslation>['t'],
): string {
  const copy = t.trial as Record<string, unknown> & {
    errorGeneric?: string;
    errorConnectTrial?: string;
  };
  const fallback = copy.errorGeneric || 'Something went wrong. Please try again.';
  switch (code) {
    case 'INVALID_EMAIL':
      return 'Please enter a valid email address.';
    case 'TRIAL_DISABLED':
      return 'Free trials are temporarily disabled. Please check back later or choose a plan.';
    case 'TRIAL_PLAN_UNAVAILABLE':
      return copy.errorConnectTrial || 'Trial is temporarily unavailable. Please try again in a few moments.';
    case 'TRIAL_ALREADY_USED':
      return 'You have already used your free trial on this account. Please upgrade to continue using STEA VPN.';
    case 'ACCOUNT_REQUIRED':
      return 'You need to sign in first to claim your free trial. Please log in.';
    case 'RATE_LIMITED':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'TIMEOUT':
      return 'Starting your trial is taking longer than expected. Please try again.';
    case 'NETWORK':
      return copy.errorConnectTrial || 'Unable to connect to the trial system. Please check your connection and try again.';
    case 'TRIAL_SERVER_ERROR':
    default:
      return fallback;
  }
}

export default function TrialPage() {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { t } = useTranslation();
  const { authenticated, refetch: authRefetch } = useCustomerAuth();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<TrialForm>({
    resolver: zodResolver(trialSchema),
    defaultValues: { email: '' },
  });

  const applyResponse = useCallback(
    async (resp: TrialResponse) => {
      if (resp.code === 'TRIAL_ACTIVATED') {
        try { await authRefetch(); } catch { /* ignore */ }
        window.location.assign(resp.redirectTo || '/dashboard');
        return;
      }

      if (resp.code === 'ACCOUNT_REQUIRED') {
        window.location.assign(
          resp.redirectTo || `/login?next=${encodeURIComponent('/trial/claim')}`,
        );
        return;
      }

      if (resp.code === 'TRIAL_ALREADY_USED') {
        window.location.assign(resp.redirectTo || '/trial/expired/');
        return;
      }

      setError(userMessageForCode(resp.code, t));
    },
    [authRefetch, t],
  );

  const onSubmit = async (data: TrialForm) => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      // Already logged in → claim trial directly via the authenticated
      // endpoint. Identity has already been proven via the session cookie,
      // so revealing the true result is safe.
      if (authenticated === true) {
        const resp = await claimTrialRequest();
        await applyResponse(resp);
        return;
      }

      // Unauthenticated: NEVER create an account directly from email input.
      // Redirect to the existing /register page so the user goes through the
      // REAL secure registration flow. Email is used ONLY to prefill the
      // form's initial value — registration still validates the email and
      // requires a strong password. After registration, safeNext redirects
      // to /trial/claim where the (now authenticated) user claims once.
      const validationErr = validateTrialEmail(data.email);
      if (validationErr) {
        setError(userMessageForCode(validationErr, t));
        return;
      }
      const destination = buildRegisterRedirectUrl(data.email, '/trial/claim');
      window.location.assign(destination);
    } catch {
      setError(userMessageForCode('TRIAL_SERVER_ERROR', t));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-stea-bg-primary text-stea-text-primary overflow-x-hidden">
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
        <div className="max-w-5xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
            <motion.div
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="inline-flex items-center gap-2 rounded-full bg-stea-primary/15 px-4 py-1.5 border border-stea-primary/45 mb-6 shadow-[0_0_24px_rgba(251,112,4,0.16)]">
                <Clock className="w-3.5 h-3.5 text-stea-primary" />
                <span className="text-xs font-semibold text-white">{t.trial.freeTrialBadge}</span>
              </div>

              <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold leading-tight mb-5 text-white">
                {t.trial.title}
                <span className="block bg-gradient-to-r from-stea-primary to-stea-primary-hover bg-clip-text text-transparent">
                  {t.trial.subtitle}
                </span>
              </h1>

              <p className="text-base sm:text-lg text-stea-text-secondary mb-8 max-w-md">
                {t.trial.description}
              </p>

              <div className="space-y-4">
                {t.trial.bullets.map((label: string, idx: number) => {
                  const Ico = idx === 0 ? Zap : idx === 1 ? ShieldCheck : Globe;
                  return (
                    <motion.div
                      key={label}
                      initial={{ opacity: 0, x: -12 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.4, delay: 0.2 + idx * 0.1 }}
                      className="flex items-center gap-3"
                    >
                      <span className="w-8 h-8 rounded-lg bg-stea-primary/15 border border-stea-primary/30 flex items-center justify-center text-stea-primary">
                        <Ico size={16} />
                      </span>
                      <span className="text-sm sm:text-base font-medium text-white/90">{label}</span>
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="rounded-2xl border border-white/18 bg-white/[0.075] p-6 sm:p-8 shadow-[0_24px_70px_rgba(0,0,0,0.34)] backdrop-blur-xl">
                <h2 className="text-xl sm:text-2xl font-bold text-white mb-2">
                  {t.trial.cta}
                </h2>
                <p className="text-sm text-white/72 mb-6">
                  {t.trial.formDesc}
                </p>

                <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                  <div>
                    <label
                      htmlFor="email"
                      className="block text-sm font-semibold text-white mb-1.5"
                    >
                      {t.trial.emailLabel}
                    </label>
                    <div className="relative">
                      <Mail
                        size={18}
                        className="absolute left-4 top-1/2 -translate-y-1/2 text-white/45"
                      />
                      <input
                        id="email"
                        type="email"
                        autoComplete="email"
                        placeholder={t.trial.emailPlaceholder}
                        disabled={submitting}
                        className="w-full h-12 min-h-[48px] pl-11 pr-4 rounded-xl border-[1.5px] border-white/20 bg-black/25 text-white placeholder:text-white/42 focus:outline-none focus:border-stea-primary focus:ring-[3px] focus:ring-stea-primary/25 transition-all disabled:opacity-60"
                        {...register('email')}
                      />
                    </div>
                    {errors.email && (
                      <p className="mt-1.5 text-xs font-medium text-red-500">{errors.email.message}</p>
                    )}
                  </div>

                  {error && (
                    <div className="rounded-xl bg-red-50 border border-red-100 px-4 py-3 text-xs sm:text-sm font-medium text-red-600">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-stea w-full h-12 min-h-[48px] rounded-xl bg-stea-primary text-white font-semibold shadow-stea-sm hover:bg-stea-primary-hover disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    {submitting ? (
                      <span className="inline-flex items-center gap-2">
                        <Loader2 size={18} className="animate-spin" />
                        {t.trial.creatingYourTrial}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        {t.trial.submit}
                        <ArrowRight size={16} />
                      </span>
                    )}
                  </button>
                </form>

                <p className="mt-4 text-xs text-center text-white/58">
                  {t.trial.finePrint}
                </p>
              </div>
            </motion.div>
          </div>
        </div>
      </section>
    </main>
  );
}
