'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {localizeMessage} from '@/lib/i18n/uiMessages';
import {useTranslation} from '@/lib/i18n/I18nProvider';
import { AlertCircle, ArrowLeft, Info, Loader2, RefreshCw } from 'lucide-react';

interface PremiumAuthProps {
  redirectTo?: string;
  notice?: string | null;
  mode?: "login"|"signup";
  initialEmail?: string;
}

interface SessionUser {
  id: string;
  email: string;
}

export default function PremiumAuth({ redirectTo = '/dashboard', notice, mode='login', initialEmail='' }: PremiumAuthProps) {
  const router = useRouter();
  const {locale}=useTranslation();const zh=locale==='zh-CN';const tr=(en:string,cn:string)=>zh?cn:en;

  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState(initialEmail);
  const [password,setPassword]=useState('');
  const signup=mode==='signup';
  const [otp, setOtp] = useState('');
  const [rememberDevice, setRememberDevice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendIn, setResendIn] = useState(60);
  const [authError, setAuthError] = useState<string | null>(null);
  const [resendNote, setResendNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/auth/me', { credentials: 'same-origin' });
        if (!cancelled && response.ok) router.replace(redirectTo);
      } catch {
        // Ignore — the visitor simply stays on the auth gate.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [redirectTo, router]);

  useEffect(() => {
    if (step !== 2) return;
    setResendIn(60);
    const id = window.setInterval(() => {
      setResendIn((seconds) => (seconds <= 1 ? 0 : seconds - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [step]);

  async function submitEmail(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setAuthError(null);
    setResendNote(null);
    setBusy(true);
    try {
      // Accounts are pre-provisioned by the admin panel, so sign-in is a
      // single step: email -> emailed code -> dashboard.
      const response = await fetch(signup?'/api/auth/signup':'/api/auth/request-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(signup?{email:email.trim(),password}:{email:email.trim()}),
      });
      const data = (await response.json().catch(() => null)) as
        | { otp_required?: boolean; error?: string }
        | null;
      if (!response.ok) {
        throw new Error(data?.error || 'Something went wrong. Please try again.');
      }
      setEmail(email.trim().toLowerCase());
      setOtp('');
      setPassword('');
      setStep(2);
    } catch (error) {
      setAuthError(error instanceof Error && error.message ? error.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function submitOtp(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setAuthError(null);
    setBusy(true);
    try {
      const response = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email, code: otp.trim(), rememberDevice }),
      });
      const data = (await response.json().catch(() => null)) as
        | { user?: SessionUser; error?: string }
        | null;
      if (!response.ok || !data?.user) {
        throw new Error(data?.error || 'That code is not valid. Please try again.');
      }
      // Hard navigation: the session cookie was just set, so a full reload
      // remounts CustomerAuthProvider and re-fetches /api/auth/me. A
      // client-side router.replace() would leave the provider (and therefore
      // the Header) stuck on its stale logged-out state — which is exactly
      // why the Header kept showing "Sign In" after logging in.
      window.location.href = redirectTo;
    } catch (error) {
      setAuthError(error instanceof Error && error.message ? error.message : 'That code is not valid. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    if (resending || resendIn > 0) return;
    setResending(true);
    setAuthError(null);
    setResendNote(null);
    try {
      const response = await fetch('/api/auth/resend-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        throw new Error(data?.error || 'Unable to resend your code. Please try again.');
      }
      setOtp('');
      setResendIn(60);
      setResendNote('A new code is on its way.');
    } catch (error) {
      setAuthError(error instanceof Error && error.message ? error.message : 'Unable to resend your code. Please try again.');
    } finally {
      setResending(false);
    }
  }

  function backToForm() {
    setStep(1);
    setOtp('');
    setResendNote(null);
    setAuthError(null);
  }

  return (
    <section className="relative flex min-h-[78vh] w-full items-center justify-center bg-[#0A0A0C] px-4 py-14 sm:py-20">
      <div className="relative w-full max-w-md">
        <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#151518]/80 p-7 shadow-[0_24px_90px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:p-9">
          <div className="mx-auto flex h-20 w-20 items-center justify-center sm:h-24 sm:w-24">
            <img
              src="/steavpn-logo.png"
              alt="STEA VPN"
              className="h-full w-full object-contain"
              draggable={false}
            />
          </div>

          <h1 className="mt-4 text-center text-[25px] font-extrabold tracking-tight text-white">
            {step===2?tr('Check your email','查收邮箱'):signup?tr('Create your account','创建账户'):tr('Customer Login','客户登录')}
          </h1>
          <p className="mt-2 text-center text-[13px] leading-5 text-white/50">
            {step === 2 ? (
              <>
                {tr("We sent a code to ", "验证码已发送至 ")}
                <span className="font-semibold text-white/80">{email}</span>{tr(". It expires in 10 minutes.", "，10 分钟内有效。")}
              </>
            ) : (
              signup?tr('Create an account and verify your email before purchasing.','购买前请创建账户并验证邮箱。'):tr('Enter the email address you use with STEA VPN.','请输入你用于 STEA VPN 的邮箱。')
            )}
          </p>

          {notice && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#E88A1E]/25 bg-[#E88A1E]/10 px-3.5 py-2.5 text-[12.5px] leading-5 text-[#F5A54A]">
              <Info size={14} className="mt-0.5 shrink-0" aria-hidden />
              {localizeMessage(notice, locale)}
            </div>
          )}

          {step === 1 ? (
            <>
              <form onSubmit={submitEmail} className="mt-7 space-y-3.5">
                <label className="block">
                  <span className="mb-1.5 block text-[12.5px] font-semibold text-white/70">
                    {tr('Email','邮箱')}
                  </span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.045] px-3.5 text-[14px] text-white placeholder:text-white/30 transition-colors focus:border-[#E88A1E]/60 focus:outline-none focus:ring-2 focus:ring-[#E88A1E]/20"
                  />
                </label>
                {signup&&<label className="block"><span className="mb-1.5 block text-[12.5px] font-semibold text-white/70">{tr('Password (8–72 characters)','密码（8–72 个字符）')}</span><input type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.045] px-3.5 text-[14px] text-white focus-visible:ring-2 focus-visible:ring-orange-400"/></label>}
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.025] px-3.5 py-3">
                  <input
                    type="checkbox"
                    checked={rememberDevice}
                    onChange={(event) => setRememberDevice(event.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#E88A1E]"
                  />
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-semibold text-white/80">
                      {tr('Remember this device','记住此设备')}
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-4 text-white/40">
                      {tr('Skip the email code for 30 days on this browser.','此浏览器 30 天内无需再次输入邮件验证码。')}
                    </span>
                  </span>
                </label>

                {authError && (
                  <p role="alert" className="flex items-start gap-1.5 text-[12.5px] leading-5 text-red-400">
                    <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
                    {localizeMessage(authError, locale)}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#E88A1E] text-[14px] font-bold text-white transition-colors hover:bg-[#D07A16] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy && <Loader2 size={15} className="animate-spin" aria-hidden />}
                  {busy?tr('Sending code…','正在发送验证码…'):tr('Continue','继续')}
                </button>
              </form>

              <p className="mt-5 text-center text-[12.5px] leading-5 text-white/40">
                {signup?tr('Already have an account?','已有账户？'):tr('New to STEA VPN?','首次使用 STEA VPN？')}{' '}
                <Link href={`${signup?'/login/':'/register/'}?next=${encodeURIComponent(redirectTo)}`} className="font-semibold text-[#E88A1E] hover:underline">{signup?tr('Sign in','登录'):tr('Create an account','创建账户')}</Link>
                <br/>{tr('Need help?','需要帮助？')}{' '}
                <a
                  href="/support/"
                  className="font-semibold text-[#E88A1E] transition-colors hover:text-[#D07A16]"
                >
                  {tr('Contact support','联系客服')}
                </a>
              </p>
            </>
          ) : (
            <form onSubmit={submitOtp} className="mt-7 space-y-3.5">
              <label className="block">
                <span className="mb-1.5 block text-center text-[12.5px] font-semibold text-white/70">
                  {tr('6-digit code','6 位验证码')}
                </span>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={otp}
                  onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="h-14 w-full rounded-xl border border-white/10 bg-white/[0.045] pl-[0.5em] text-center font-mono text-2xl tracking-[0.5em] text-white placeholder:text-white/20 transition-colors focus:border-[#E88A1E]/60 focus:outline-none focus:ring-2 focus:ring-[#E88A1E]/20"
                />
              </label>

              {authError && (
                <p role="alert" className="flex items-start gap-1.5 text-[12.5px] leading-5 text-red-400">
                  <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
                  {localizeMessage(authError, locale)}
                </p>
              )}

              <button
                type="submit"
                disabled={busy || otp.length !== 6}
                className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#E88A1E] text-[14px] font-bold text-white transition-colors hover:bg-[#D07A16] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy && <Loader2 size={15} className="animate-spin" aria-hidden />}
                {busy?tr('Verifying…','正在验证…'):tr('Verify','验证')}
              </button>

              <div className="pt-1 text-center">
                {resendIn > 0 ? (
                  <p className="text-[12.5px] text-white/45">
                    {tr("Didn't receive a code? Resend in " + resendIn + "s", "未收到验证码？" + resendIn + " 秒后可重新发送")}
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => void resendCode()}
                    disabled={resending}
                    className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#E88A1E] transition-colors hover:text-[#D07A16] disabled:opacity-60"
                  >
                    {resending ? (
                      <Loader2 size={13} className="animate-spin" aria-hidden />
                    ) : (
                      <RefreshCw size={13} aria-hidden />
                    )}
                    {resending ? tr('Resending…', '正在重新发送…') : tr('Resend Code', '重新发送验证码')}
                  </button>
                )}
                {resendNote && (
                  <p className="mt-2 text-[12px] font-medium text-emerald-400/90">{localizeMessage(resendNote, locale)}</p>
                )}
              </div>

              <button
                type="button"
                onClick={backToForm}
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] text-[13px] font-bold text-white/70 transition-colors hover:border-white/25 hover:text-white"
              >
                <ArrowLeft size={13} aria-hidden />
                {tr("Use a different email", "使用其他邮箱")}
              </button>
            </form>
          )}
        </div>

        <p className="mt-5 text-center text-[12.5px] text-white/40">
          <Link href="/" className="inline-flex items-center gap-1 transition-colors hover:text-white">
            <ArrowLeft size={12} aria-hidden />
            {tr("Back to steavpn", "返回 STEA VPN")}
          </Link>
        </p>
      </div>
    </section>
  );
}
