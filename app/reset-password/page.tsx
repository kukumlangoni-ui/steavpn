'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, ArrowLeft, CheckCircle2, KeyRound, Loader2, Mail } from 'lucide-react';

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const token = searchParams?.get('token') || '';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function requestLink(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(data?.error || 'Unable to send the reset email.');
      setDone(true);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Unable to send the reset email.');
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(data?.error || 'This reset link is invalid or has expired.');
      setDone(true);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-[calc(100vh-8rem)] items-center justify-center bg-[#0A0A0C] px-4 py-20 sm:px-6">
      <div className="w-full max-w-md">
        <div className="rounded-3xl border border-white/10 bg-[#151518] p-8 text-center sm:p-10">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E88A1E]/25 bg-[#E88A1E]/10 text-[#E88A1E]">
            {done ? <CheckCircle2 size={26} aria-hidden /> : token ? <KeyRound size={24} aria-hidden /> : <Mail size={24} aria-hidden />}
          </div>

          {done ? (
            <>
              <h1 className="mt-5 text-[24px] font-extrabold tracking-tight text-white">
                {token ? 'Password updated' : 'Check your email'}
              </h1>
              <p className="mt-2 text-[13.5px] leading-6 text-white/55">
                {token
                  ? 'Your password has been changed. You can now sign in with your new password.'
                  : 'If an account exists for that email, we just sent a password reset link. It expires in 30 minutes.'}
              </p>
              <Link
                href="/dashboard/"
                className="mt-6 inline-flex h-11 w-full items-center justify-center rounded-xl bg-[#E88A1E] text-[13.5px] font-bold text-white transition-colors hover:bg-[#D07A16]"
              >
                Go to dashboard
              </Link>
            </>
          ) : token ? (
            <>
              <h1 className="mt-5 text-[24px] font-extrabold tracking-tight text-white">Choose a new password</h1>
              <p className="mt-2 text-[13.5px] leading-6 text-white/55">
                Enter a new password for your SteaVPN account.
              </p>
              <form onSubmit={resetPassword} className="mt-6 space-y-3 text-left">
                <label className="block">
                  <span className="mb-1.5 block text-[12.5px] font-semibold text-white/70">New password</span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="At least 8 characters"
                    className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-[14px] text-white placeholder:text-white/30 focus:border-[#E88A1E] focus:outline-none focus:ring-2 focus:ring-[#E88A1E]/20"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[12.5px] font-semibold text-white/70">Confirm password</span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
                    placeholder="Repeat your new password"
                    className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-[14px] text-white placeholder:text-white/30 focus:border-[#E88A1E] focus:outline-none focus:ring-2 focus:ring-[#E88A1E]/20"
                  />
                </label>
                {error && (
                  <p role="alert" className="flex items-start gap-1.5 text-[12.5px] leading-5 text-red-400">
                    <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#E88A1E] text-[14px] font-bold text-white transition-colors hover:bg-[#D07A16] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy && <Loader2 size={15} className="animate-spin" aria-hidden />}
                  Update password
                </button>
              </form>
            </>
          ) : (
            <>
              <h1 className="mt-5 text-[24px] font-extrabold tracking-tight text-white">Reset your password</h1>
              <p className="mt-2 text-[13.5px] leading-6 text-white/55">
                Enter your account email and we&apos;ll send you a reset link.
              </p>
              <form onSubmit={requestLink} className="mt-6 space-y-3 text-left">
                <label className="block">
                  <span className="mb-1.5 block text-[12.5px] font-semibold text-white/70">Email</span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-[14px] text-white placeholder:text-white/30 focus:border-[#E88A1E] focus:outline-none focus:ring-2 focus:ring-[#E88A1E]/20"
                  />
                </label>
                {error && (
                  <p role="alert" className="flex items-start gap-1.5 text-[12.5px] leading-5 text-red-400">
                    <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#E88A1E] text-[14px] font-bold text-white transition-colors hover:bg-[#D07A16] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy && <Loader2 size={15} className="animate-spin" aria-hidden />}
                  Send reset link
                </button>
              </form>
            </>
          )}
        </div>

        <p className="mt-5 text-center text-[12.5px] text-white/40">
          <Link href="/dashboard/" className="inline-flex items-center gap-1 transition-colors hover:text-white">
            <ArrowLeft size={12} aria-hidden />
            Back to sign in
          </Link>
        </p>
      </div>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-[calc(100vh-8rem)] bg-[#0A0A0C]" />}>
      <ResetPasswordInner />
    </Suspense>
  );
}
