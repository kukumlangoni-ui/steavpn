'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, ShieldAlert } from 'lucide-react';
import { claimTrialRequest, type TrialErrorCode } from '@/lib/trial';
import { useCustomerAuth } from '@/lib/customerAuth';
import { useTranslation } from '@/lib/i18n/I18nProvider';

function errorForCode(code: TrialErrorCode | '', t: ReturnType<typeof useTranslation>['t']): string {
  const copy = t.trial as Record<string, unknown> & { errorGeneric?: string; errorConnectTrial?: string };
  const fallback = copy.errorGeneric || 'Something went wrong. Please try again.';
  switch (code) {
    case 'TRIAL_DISABLED':
      return 'Free trials are temporarily disabled. Please check back later or choose a plan.';
    case 'TRIAL_PLAN_UNAVAILABLE':
      return copy.errorConnectTrial || 'Trial is temporarily unavailable. Please try again in a few moments.';
    case 'TRIAL_ALREADY_USED':
      return 'You have already used your free trial on this account. Please upgrade to continue using STEA VPN.';
    case 'ACCOUNT_REQUIRED':
      return 'You need to sign in to claim your free trial.';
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

export default function TrialClaimPage() {
  const router = useRouter();
  const { authenticated, checking: authChecking } = useCustomerAuth();
  const { t } = useTranslation();
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const claimStartedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Wait until auth state is resolved before attempting.
      if (authChecking) return;

      if (authenticated !== true) {
        router.replace(`/login?next=${encodeURIComponent('/trial/claim')}`);
        return;
      }

      if (cancelled || claimStartedRef.current) return;
      claimStartedRef.current = true;
      setClaiming(true);
      try {
        const resp = await claimTrialRequest();
        if (cancelled) return;
        if (resp.code === 'TRIAL_ACTIVATED') {
          router.replace(resp.redirectTo || '/dashboard');
          return;
        }
        if (resp.code === 'TRIAL_ALREADY_USED') {
          router.replace(resp.redirectTo || '/trial/expired/');
          return;
        }
        if (resp.code === 'ACCOUNT_REQUIRED') {
          router.replace(resp.redirectTo || `/login?next=${encodeURIComponent('/trial/claim')}`);
          return;
        }
        setClaimError(errorForCode(resp.code, t));
      } catch {
        if (!cancelled) setClaimError(errorForCode('TRIAL_SERVER_ERROR', t));
      } finally {
        if (!cancelled) setClaiming(false);
      }
    })();
    return () => { cancelled = true; };
  }, [authenticated, authChecking, router, t]);

  return (
    <main className="min-h-screen bg-stea-bg-primary text-stea-text-primary flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border border-white/18 bg-white/[0.075] p-8 shadow-[0_24px_70px_rgba(0,0,0,0.34)] backdrop-blur-xl text-center">
          {authChecking || claiming ? (
            <>
              <Loader2 size={32} className="animate-spin text-stea-primary mx-auto mb-4" />
              <h1 className="text-xl font-semibold text-white mb-2">
                {t.trial.creatingYourTrial || 'Preparing your free trial…'}
              </h1>
              <p className="text-sm text-white/70">
                Please wait a moment while we activate your trial.
              </p>
            </>
          ) : claimError ? (
            <>
              <ShieldAlert size={36} className="text-amber-500 mx-auto mb-4" />
              <h1 className="text-xl font-semibold text-white mb-2">
                {t.trial.errorGeneric || 'We couldn\u2019t activate your trial'}
              </h1>
              <p className="text-sm text-white/75 mb-6">{claimError}</p>
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  onClick={() => { setClaimError(null); router.refresh(); }}
                  className="btn-stea h-11 rounded-xl bg-stea-primary text-white font-semibold hover:bg-stea-primary-hover"
                >
                  {t.trial.submit || 'Try again'}
                </button>
                <a
                  href="/dashboard"
                  className="btn-stea-secondary h-11 inline-flex items-center justify-center rounded-xl border border-white/20 text-white/90 font-medium hover:bg-white/10"
                >
                  {t.nav.dashboard}
                </a>
              </div>
            </>
          ) : (
            <>
              <Loader2 size={32} className="animate-spin text-stea-primary mx-auto mb-4" />
              <p className="text-sm text-white/70">Preparing your trial…</p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
