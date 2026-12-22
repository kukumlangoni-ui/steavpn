'use client';

import {useTranslation} from '@/lib/i18n/I18nProvider';
import {localizeMessage} from '@/lib/i18n/uiMessages';
import LocalizedText from '@/components/i18n/LocalizedText';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, ArrowLeft, CheckCircle2, KeyRound, Loader2, Mail } from 'lucide-react';

function ResetPasswordInner() {
  const { locale } = useTranslation();
  const tr = (en: string, zh: string) => locale === "zh-CN" ? zh : en;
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
                {token ? <LocalizedText en={"Password updated"} zh={"密码已更新"} /> : <LocalizedText en={"Check your email"} zh={"请查收邮件"} />}
              </h1>
              <p className="mt-2 text-[13.5px] leading-6 text-white/55">
                {token
                  ? <LocalizedText en={"Your password has been changed. You can now sign in with your new password."} zh={"您的密码已修改，现在可以使用新密码登录。"} />
                  : <LocalizedText en={"If an account exists for that email, we just sent a password reset link. It expires in 30 minutes."} zh={"如果该邮箱已注册，我们已发送密码重置链接，该链接将在 30 分钟后过期。"} />}
              </p>
              <Link
                href="/dashboard/"
                className="mt-6 inline-flex h-11 w-full items-center justify-center rounded-xl bg-[#E88A1E] text-[13.5px] font-bold text-white transition-colors hover:bg-[#D07A16]"
              >
                <LocalizedText en={"Go to dashboard"} zh={"前往控制面板"} />
              </Link>
            </>
          ) : token ? (
            <>
              <h1 className="mt-5 text-[24px] font-extrabold tracking-tight text-white"><LocalizedText en={"Choose a new password"} zh={"设置新密码"} /></h1>
              <p className="mt-2 text-[13.5px] leading-6 text-white/55">
                <LocalizedText en={"Enter a new password for your SteaVPN account."} zh={"为您的 STEA VPN 账户设置新密码。"} />
              </p>
              <form onSubmit={resetPassword} className="mt-6 space-y-3 text-left">
                <label className="block">
                  <span className="mb-1.5 block text-[12.5px] font-semibold text-white/70"><LocalizedText en={"New password"} zh={"新密码"} /></span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={tr("At least 8 characters", "至少 8 个字符")}
                    className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-[14px] text-white placeholder:text-white/30 focus:border-[#E88A1E] focus:outline-none focus:ring-2 focus:ring-[#E88A1E]/20"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[12.5px] font-semibold text-white/70"><LocalizedText en={"Confirm password"} zh={"确认密码"} /></span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
                    placeholder={tr("Repeat your new password", "再次输入新密码")}
                    className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-[14px] text-white placeholder:text-white/30 focus:border-[#E88A1E] focus:outline-none focus:ring-2 focus:ring-[#E88A1E]/20"
                  />
                </label>
                {error && (
                  <p role="alert" className="flex items-start gap-1.5 text-[12.5px] leading-5 text-red-400">
                    <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
                    {localizeMessage(error, locale)}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#E88A1E] text-[14px] font-bold text-white transition-colors hover:bg-[#D07A16] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy && <Loader2 size={15} className="animate-spin" aria-hidden />}
                  <LocalizedText en={"Update password"} zh={"更新密码"} />
                </button>
              </form>
            </>
          ) : (
            <>
              <h1 className="mt-5 text-[24px] font-extrabold tracking-tight text-white"><LocalizedText en={"Reset your password"} zh={"重置密码"} /></h1>
              <p className="mt-2 text-[13.5px] leading-6 text-white/55">
                <LocalizedText en={"Enter your account email and we'll send you a reset link."} zh={"输入账户邮箱，我们将向您发送重置链接。"} />
              </p>
              <form onSubmit={requestLink} className="mt-6 space-y-3 text-left">
                <label className="block">
                  <span className="mb-1.5 block text-[12.5px] font-semibold text-white/70"><LocalizedText en={"Email"} zh={"邮箱"} /></span>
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
                    {localizeMessage(error, locale)}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#E88A1E] text-[14px] font-bold text-white transition-colors hover:bg-[#D07A16] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy && <Loader2 size={15} className="animate-spin" aria-hidden />}
                  <LocalizedText en={"Send reset link"} zh={"发送重置链接"} />
                </button>
              </form>
            </>
          )}
        </div>

        <p className="mt-5 text-center text-[12.5px] text-white/40">
          <Link href="/dashboard/" className="inline-flex items-center gap-1 transition-colors hover:text-white">
            <ArrowLeft size={12} aria-hidden />
            <LocalizedText en={"Back to sign in"} zh={"返回登录"} />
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
