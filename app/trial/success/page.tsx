'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Clock,
  ArrowRight,
  ShieldCheck,
  Zap,
  Loader2,
} from 'lucide-react';
import Logo from '@/components/Logo';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { useCustomerAuth } from '@/lib/customerAuth';

/**
 * /trial/success has been rewritten to use backend-authoritative state only.
 *
 * The legacy Firestore TrialRecord (client-decided start/expiry, fake
 * steavpn.web.app/api/sub/<id> placeholder URL) has been removed.
 *
 * Successful trial activations are detected via the customer auth provider
 * and the existing /api/dashboard endpoint.  If the user already has an
 * active session, we simply bounce them to /dashboard where the existing
 * dashboard page and VPN provisioning pipeline provide WireGuard setup,
 * QR/config download, real subscription links, and the countdown to
 * server-calculated expiry.
 *
 * This page intentionally does NOT:
 *   - query a "trials" Firestore collection
 *   - trust client timestamps
 *   - accept ?email= as authoritative proof of trial ownership
 *   - render placeholder VPN subscription URLs
 *
 * It IS safe to reach via browser history / bookmark: authenticated users
 * end up in the dashboard (correct UI with true state); unauthenticated
 * users are routed back to /trial to start the flow again.
 */

function TrialSuccessInner() {
  const router = useRouter();
  const { t } = useTranslation();
  const { authenticated, checking, refetch: authRefetch } = useCustomerAuth();

  const [bounced, setBounced] = useState(false);

  useEffect(() => {
    if (checking) return;

    if (authenticated === true) {
      // They have a session. /dashboard has the authoritative WireGuard +
      // device/provisioning UI.  Use replace so Back doesn't loop.
      router.replace('/dashboard');
      return;
    }

    // Not authenticated (maybe cookie expired after a previous activation, or
    // user opened a stale bookmark).  Re-route to /trial so they can go
    // through the proper authentication / activation flow.
    if (authenticated === false) {
      setBounced(true);
      const tId = setTimeout(() => router.replace('/trial/'), 1200);
      return () => clearTimeout(tId);
    }
  }, [authenticated, checking, router]);

  // Refresh the customer session once so a freshly-registered or
  // freshly-logged-in user's session is picked up before redirect.
  useEffect(() => {
    void authRefetch();
  }, [authRefetch]);

  if (bounced) {
    return (
      <div className="min-h-screen bg-stea-bg-primary flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-stea-text-secondary">
          <Loader2 size={28} className="animate-spin text-stea-primary" />
          <span className="text-sm font-medium">Continuing to trial…</span>
        </div>
      </div>
    );
  }

  // Render a graceful, short-lived success card while routing to the real
  // dashboard.  No timers, no fake entitlement data, no WireGuard secrets.
  return (
    <main className="min-h-screen bg-stea-bg-primary text-stea-text-primary overflow-x-hidden">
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
        <div className="max-w-3xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="text-center mb-8"
          >
            <div className="inline-flex items-center gap-2 bg-green-50 text-stea-connected rounded-full px-4 py-1.5 border border-green-100 mb-5">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-stea-connected opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-stea-connected" />
              </span>
              <span className="text-xs font-bold uppercase tracking-wide">{t.trialSuccess.badgeTrialActive}</span>
            </div>

            <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold leading-tight mb-3">
              {t.trialSuccess.title}
            </h1>
            <p className="text-base sm:text-lg text-stea-text-secondary">
              {t.trialSuccess.subtitle}
            </p>
          </motion.div>

          {/* WireGuard setup */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="bg-white rounded-2xl border border-stea-border p-5 sm:p-6 shadow-stea-md mb-6"
          >
            <h2 className="text-lg font-bold text-stea-text-primary mb-2">
              {t.trialSuccess.setupWgTitle}
            </h2>
            <p className="text-sm leading-relaxed text-stea-text-secondary">
              {t.trialSuccess.setupWgDesc}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-5">
              <a
                href="/dashboard"
                className="btn-stea justify-center h-11 min-h-[44px] rounded-xl bg-stea-primary text-white font-semibold shadow-stea-sm hover:bg-stea-primary-hover"
              >
                {t.trialSuccess.ctaDashboard}
                <ArrowRight size={16} />
              </a>
              <a
                href="/guide"
                className="btn-stea justify-center h-11 min-h-[44px] rounded-xl bg-white text-stea-text-primary border border-stea-border font-semibold hover:bg-stea-bg-secondary hover:border-stea-primary/40"
              >
                {t.trialSuccess.ctaGuide}
              </a>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-stea-text-light">
              {t.trialSuccess.privacyNote}
            </p>
          </motion.div>

          {/* Included highlights */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="bg-white rounded-2xl border border-stea-border p-5 sm:p-6 shadow-stea-md"
          >
            <h3 className="text-lg font-bold text-stea-text-primary mb-4">{t.trialSuccess.includedTitle}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {t.trialSuccess.included.map((row: { label: string; desc: string }, i: number) => {
                const Ico = i === 0 ? Clock : i === 1 ? ShieldCheck : Zap;
                return (
                  <div key={row.label} className="flex items-start gap-3">
                    <span className="w-9 h-9 rounded-lg bg-stea-primary/10 flex items-center justify-center text-stea-primary flex-shrink-0">
                      <Ico size={17} />
                    </span>
                    <div>
                      <div className="text-sm font-bold text-stea-text-primary">{row.label}</div>
                      <div className="text-xs text-stea-text-secondary">{row.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>

          <p className="mt-6 text-center text-xs text-stea-text-light">
            {t.trialSuccess.helpLinePrefix}{' '}
            <a href="/guide/" className="text-stea-primary hover:underline font-medium">
              {t.trialSuccess.setupGuide}
            </a>{' '}
            {t.trialSuccess.helpOr}{' '}
            <a href="/support" className="text-stea-primary hover:underline font-medium">
              {t.trialSuccess.contactSupport}
            </a>
            {t.trialSuccess.helpPeriod}
          </p>
        </div>
      </section>
    </main>
  );
}

export default function TrialSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-stea-bg-primary flex items-center justify-center">
          <Loader2 size={28} className="animate-spin text-stea-primary" />
        </div>
      }
    >
      <TrialSuccessInner />
    </Suspense>
  );
}
