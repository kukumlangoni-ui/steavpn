'use client';
import LanguageToggle from '@/components/admin/LanguageToggle';
import {useAdminT} from '@/lib/admin/i18n';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, ArrowLeft, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { toSafeNextUrl } from '@/lib/safeRedirect';

function AdminLoginInner() {
  const tr=useAdminT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = toSafeNextUrl(searchParams?.get('next'), '/admin/dashboard/');
  const target =
    requested === '/admin' || requested.startsWith('/admin/') ? requested : '/admin/dashboard/';

  const [checking, setChecking] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/admin/auth/status', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const data = (await response.json().catch(() => null)) as
          | { setup_required?: boolean; authenticated?: boolean }
          | null;
        if (cancelled) return;
        if (data?.authenticated) {
          router.replace(target);
          return;
        }
        setSetupRequired(Boolean(data?.setup_required));
      } catch {
        // Fall through to the sign-in form; the API will surface real errors.
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router, target]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (checking || submitting) return;
    setError(null);

    if (setupRequired) {
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirm) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = setupRequired ? '/api/admin/auth/setup' : '/api/admin/auth/login';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ password }),
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: string; setup_required?: boolean }
        | null;
      if (!response.ok) {
        if (data?.setup_required) setSetupRequired(true);
        setError(data?.error || 'Unable to sign in. Please try again.');
        return;
      }
      router.replace(target);
    } catch {
      setError('Network error — please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (checking) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#0A0A0C]">
        <Loader2 size={28} className="animate-spin text-[#F97316]" aria-hidden />
      </main>
    );
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0A0A0C] px-4 py-12">
      <div className="relative w-full max-w-md"><div className="mb-3 flex justify-end"><LanguageToggle/></div>
        <section className="rounded-3xl border border-white/10 bg-[#151518]/80 p-7 shadow-[0_24px_90px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:p-9">
          <div className="mx-auto flex h-16 w-16 items-center justify-center">
            <img
              src="/steavpn-logo.png"
              alt="STEA VPN"
              draggable={false}
              className="h-full w-full object-contain"
            />
          </div>

          <div className="mt-4 text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F97316]/25 bg-[#F97316]/10 px-3 py-1 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[#F97316]">
              <ShieldCheck size={12} aria-hidden />
              {tr("Reseller Admin")}
            </span>
            <h1 className="mt-3 text-[24px] font-extrabold tracking-tight text-white">
              {setupRequired ? tr("Create Admin Password") : tr("Admin Sign In")}
            </h1>
            <p className="mx-auto mt-2 max-w-xs text-[13px] leading-5 text-white/45">
              {setupRequired
                ? tr("First-time setup: choose the password that protects the admin panel. It is stored hashed in your database.")
                : tr("Enter your admin password to continue. No email needed.")}
            </p>
          </div>

          <form onSubmit={submit} className="mt-7 space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-white/40">
                {tr("Admin Password")}
              </span>
              <div className="relative">
                <Lock
                  size={15}
                  aria-hidden
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/30"
                />
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={setupRequired ? tr("Choose a strong password") : tr("Enter your password")}
                  autoComplete={setupRequired ? 'new-password' : 'current-password'}
                  autoFocus
                  required
                  className="h-11 w-full rounded-xl border border-white/10 bg-black/30 pl-10 pr-3.5 text-[13.5px] text-white placeholder:text-white/25 outline-none transition-colors focus:border-[#F97316]/60 focus:ring-1 focus:ring-[#F97316]/30"
                />
              </div>
            </label>

            {setupRequired ? (
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-white/40">
                  {tr("Confirm Password")}
                </span>
                <div className="relative">
                  <Lock
                    size={15}
                    aria-hidden
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/30"
                  />
                  <input
                    type="password"
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
                    placeholder={tr("Repeat the password")}
                    autoComplete="new-password"
                    required
                    className="h-11 w-full rounded-xl border border-white/10 bg-black/30 pl-10 pr-3.5 text-[13.5px] text-white placeholder:text-white/25 outline-none transition-colors focus:border-[#F97316]/60 focus:ring-1 focus:ring-[#F97316]/30"
                  />
                </div>
              </label>
            ) : null}

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-400/10 px-3.5 py-2.5 text-[12.5px] text-red-300"
              >
                <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
                {error}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] text-[13.5px] font-bold text-white transition-all hover:shadow-[0_0_20px_rgba(249,115,22,0.4)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 size={15} className="animate-spin" aria-hidden />
                  {setupRequired ? 'Creating…' : tr("Signing in…")}
                </>
              ) : setupRequired ? (
                tr("Create Password")
              ) : (
                tr("Sign In")
              )}
            </button>
          </form>

          <p className="mt-5 text-center text-[11px] text-white/25">
            {tr("Password-only access · session expires after 12 hours")}
          </p>
        </section>

        <div className="mt-6 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-white/40 transition-colors hover:text-white"
          >
            <ArrowLeft size={13} aria-hidden />
            {tr("Back to steavpn")}
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#0A0A0C]">
          <Loader2 size={28} className="animate-spin text-[#F97316]" aria-hidden />
        </main>
      }
    >
      <AdminLoginInner />
    </Suspense>
  );
}
