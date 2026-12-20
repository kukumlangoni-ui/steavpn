'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { masterApiFetch } from '@/lib/masterApi';
import { useCustomerAuth } from '@/lib/customerAuth';
import { toSafeNextUrl } from '@/lib/safeRedirect';
import SteaBrand from '@/components/stea/SteaBrand';

function ChangePasswordInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const safeNext = toSafeNextUrl(searchParams?.get('next'), '/dashboard');

  const {
    authenticated,
    user,
    checking,
    error: authError,
    refetch,
  } = useCustomerAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (checking) return;

    if (authenticated === false) {
      router.replace(
        `/login?next=${encodeURIComponent(
          `/change-password?next=${encodeURIComponent(safeNext)}`
        )}`
      );
      return;
    }

    if (
      authenticated === true &&
      user?.role === 'customer' &&
      user.mustChangePassword !== true
    ) {
      router.replace(safeNext);
    }
  }, [authenticated, user, checking, router, safeNext]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    if (newPassword.length < 6) {
      setError('Your new password must be at least 6 characters.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }

    if (currentPassword === newPassword) {
      setError('Choose a new password different from the temporary password.');
      return;
    }

    setLoading(true);

    try {
      const response = await masterApiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });

      const json = await response.json().catch(() => null);

      if (!response.ok) {
        setError(
          json?.error ||
            'Unable to change your password. Check your temporary password and try again.'
        );
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');

      await refetch();
      window.location.replace(safeNext);
    } catch {
      setError('Unable to connect. Check your internet connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  if (
    checking ||
    authenticated === null ||
    (
      authenticated === true &&
      user?.role === 'customer' &&
      user.mustChangePassword !== true
    )
  ) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#070914] px-4">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-stea-primary" />
          <p className="mt-4 text-sm text-white/50">
            Checking your account...
          </p>
        </div>
      </main>
    );
  }

  if (authError === 'network') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#070914] px-4">
        <section className="w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.055] p-6 text-center shadow-stea-lg backdrop-blur-xl">
          <SteaBrand product="VPN" href={null} size={44} textPx={18} priority />
          <h1 className="mt-6 text-xl font-black text-white">
            Unable to verify your account
          </h1>
          <p className="mt-2 text-sm text-white/50">
            Check your internet connection and try again.
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-6 min-h-12 w-full rounded-xl bg-stea-primary px-5 text-sm font-bold text-white"
          >
            Try Again
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-start justify-center overflow-hidden bg-[#070914] px-4 py-8 sm:items-center">
      <section className="relative w-full max-w-md">
        <div className="pointer-events-none absolute left-1/2 top-1/3 h-80 w-80 -translate-x-1/2 rounded-full bg-stea-primary/10 blur-[110px]" />

        <div className="relative rounded-3xl border border-white/10 bg-white/[0.055] p-5 shadow-stea-lg backdrop-blur-xl sm:p-8">
          <div className="text-center">
            <div className="flex justify-center">
              <SteaBrand product="VPN" href={null} size={44} textPx={18} priority />
            </div>

            <div className="mx-auto mt-6 flex h-14 w-14 items-center justify-center rounded-2xl border border-stea-primary/20 bg-stea-primary/10">
              <ShieldCheck className="h-7 w-7 text-stea-primary" />
            </div>

            <h1 className="mt-5 text-2xl font-black tracking-tight text-white">
              Create your private password
            </h1>

            <p className="mt-2 text-sm leading-relaxed text-white/50">
              Your current password was issued temporarily. Replace it before accessing your STEA VPN account.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-5 rounded-xl border border-red-400/20 bg-red-500/10 p-3 text-sm font-semibold text-red-200"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <label className="block text-sm font-semibold text-white/65">
              <span className="mb-1.5 inline-block">
                Temporary password
              </span>

              <span className="relative block">
                <Lock className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-white/35" />

                <input
                  type={showCurrent ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  required
                  disabled={loading}
                  className="h-12 min-h-[48px] w-full rounded-xl border border-white/10 bg-black/20 pl-11 pr-12 text-[15px] text-white outline-none transition placeholder:text-white/25 focus:border-stea-primary focus:ring-2 focus:ring-stea-primary/20 disabled:opacity-60"
                />

                <button
                  type="button"
                  onClick={() => setShowCurrent((value) => !value)}
                  className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-white/40 hover:bg-white/[0.06] hover:text-white"
                  aria-label={showCurrent ? 'Hide password' : 'Show password'}
                >
                  {showCurrent ? (
                    <EyeOff className="h-5 w-5" />
                  ) : (
                    <Eye className="h-5 w-5" />
                  )}
                </button>
              </span>
            </label>

            <label className="block text-sm font-semibold text-white/65">
              <span className="mb-1.5 inline-block">
                New password
              </span>

              <span className="relative block">
                <Lock className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-white/35" />

                <input
                  type={showNew ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  minLength={6}
                  required
                  disabled={loading}
                  className="h-12 min-h-[48px] w-full rounded-xl border border-white/10 bg-black/20 pl-11 pr-12 text-[15px] text-white outline-none transition placeholder:text-white/25 focus:border-stea-primary focus:ring-2 focus:ring-stea-primary/20 disabled:opacity-60"
                />

                <button
                  type="button"
                  onClick={() => setShowNew((value) => !value)}
                  className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-white/40 hover:bg-white/[0.06] hover:text-white"
                  aria-label={showNew ? 'Hide password' : 'Show password'}
                >
                  {showNew ? (
                    <EyeOff className="h-5 w-5" />
                  ) : (
                    <Eye className="h-5 w-5" />
                  )}
                </button>
              </span>
            </label>

            <label className="block text-sm font-semibold text-white/65">
              <span className="mb-1.5 inline-block">
                Confirm new password
              </span>

              <span className="relative block">
                <Lock className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-white/35" />

                <input
                  type={showNew ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  minLength={6}
                  required
                  disabled={loading}
                  className="h-12 min-h-[48px] w-full rounded-xl border border-white/10 bg-black/20 pl-11 pr-4 text-[15px] text-white outline-none transition placeholder:text-white/25 focus:border-stea-primary focus:ring-2 focus:ring-stea-primary/20 disabled:opacity-60"
                />
              </span>
            </label>

            <div className="rounded-xl border border-white/8 bg-white/[0.035] px-4 py-3 text-xs leading-relaxed text-white/45">
              After changing it, the temporary password will immediately stop working.
            </div>

            <button
              type="submit"
              disabled={loading}
              className="min-h-12 w-full rounded-xl stea-brand-gradient-to-r px-5 text-[15px] font-bold text-white shadow-stea-sm transition hover:-translate-y-px hover:shadow-stea-md active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? 'Securing account...' : 'Create private password'}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}

export default function ChangePasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#070914]" />}>
      <ChangePasswordInner />
    </Suspense>
  );
}
