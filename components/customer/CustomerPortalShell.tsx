'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  Gift,
  LayoutDashboard,
  Loader2,
  Server,
  Settings,
  ShoppingBag,
} from 'lucide-react';
import { useCustomerAuth } from '@/lib/customerAuth';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import SteaMark from '@/components/stea/SteaMark';
import { FocusTour } from '@/components/onboarding/FocusTour';
import { deriveOnboardingStep } from '@/lib/onboarding';
import { useDashboard } from '@/lib/useDashboard';

type Props = {
  email?: string | null;
  children: React.ReactNode;
};

const items = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard, exact: true },
  { href: '/dashboard/orders', label: 'Orders', icon: ShoppingBag },
  { href: '/dashboard/referrals', label: 'Referrals', icon: Gift },
  { href: '/dashboard/settings', label: 'Account', icon: Settings },
];

const RECOVERY_COPY: Record<'en' | 'zh-CN', { title: string; body: string; tryAgain: string; goToLogin: string }> = {
  en: {
    title: 'Unable to verify your account',
    body: 'Your network may be slow or temporarily unavailable.',
    tryAgain: 'Try Again',
    goToLogin: 'Go to Login',
  },
  'zh-CN': {
    title: '暂时无法验证您的账户',
    body: '您的网络可能较慢或暂时不可用。',
    tryAgain: '重试',
    goToLogin: '返回登录',
  },
};

export default function CustomerPortalShell({ email, children }: Props) {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const { locale } = useTranslation();
  const recoveryCopy = RECOVERY_COPY[locale] || RECOVERY_COPY.en;
  const {
    authenticated,
    user,
    checking,
    error,
    refetch,
  } = useCustomerAuth();
  const dashboard = useDashboard();
  const onboarding = deriveOnboardingStep({
    dashboard: dashboard.data || null,
    profileComplete: null,
    pathname,
  });
  useEffect(() => {
    if (checking) return;

    if (authenticated === false) {
      router.replace('/login');
      return;
    }

    if (
      authenticated === true &&
      user?.role === 'customer' &&
      user.mustChangePassword === true
    ) {
      router.replace(
        `/change-password?next=${encodeURIComponent(pathname || '/dashboard')}`
      );
    }
  }, [authenticated, user, checking, pathname, router]);

  const isActive = (href: string, exact?: boolean) => {
    if (exact) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  if (error === 'network' && !checking && authenticated === null) {
    return (
      <div className="flex min-h-screen items-center justify-center overflow-hidden bg-[#070914]">
        <div className="relative flex w-full max-w-sm flex-col items-center px-6 text-center">
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500/5 blur-[90px]" />
          <div className="relative mb-5 flex h-[82px] w-[82px] items-center justify-center rounded-[24px] border border-red-400/15 bg-white/[0.045] shadow-[0_20px_70px_rgba(0,0,0,.45)]">
            <SteaMark size={58} alt="STEA VPN" priority />
          </div>
          <p className="text-[10px] font-black uppercase tracking-[0.32em] text-stea-primary">
            STEA VPN
          </p>
          <h1 className="mt-2 text-xl font-black tracking-tight text-white">
            {recoveryCopy.title}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-white/45">
            {recoveryCopy.body}
          </p>
          <div className="mt-6 flex w-full flex-col gap-2">
            <button
              type="button"
              onClick={refetch}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-stea-primary px-5 text-sm font-bold text-white transition hover:bg-stea-primary-hover"
            >
              {recoveryCopy.tryAgain}
            </button>
            <button
              type="button"
              onClick={() => router.push('/login')}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] px-5 text-sm font-bold text-white/70 transition hover:border-stea-primary/30 hover:text-stea-primary"
            >
              {recoveryCopy.goToLogin}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (
    authenticated === true &&
    user?.role === 'customer' &&
    user.mustChangePassword === true
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center overflow-hidden bg-[#070914]">
        <div className="relative flex w-full max-w-sm flex-col items-center px-6 text-center">
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-stea-primary/10 blur-[90px]" />
          <div className="relative mb-5 flex h-[76px] w-[76px] items-center justify-center rounded-[22px] border border-white/10 bg-white/[0.045] shadow-[0_20px_70px_rgba(0,0,0,.45)]">
            <SteaMark size={54} alt="STEA VPN" priority />
          </div>
          <p className="text-[10px] font-black uppercase tracking-[0.28em] text-stea-primary">
            STEA VPN
          </p>
          <h1 className="mt-2 text-xl font-black tracking-tight text-white">
            Securing your account
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-white/45">
            Please create your private password before opening the VPN dashboard.
          </p>
        </div>
      </div>
    );
  }

  if (checking || authenticated === null) {
    return (
      <div className="flex min-h-screen items-center justify-center overflow-hidden bg-[#070914]">
        <div className="relative flex w-full max-w-sm flex-col items-center px-6 text-center">
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-stea-primary/10 blur-[90px]" />
          <div className="relative mb-5 flex h-[76px] w-[76px] items-center justify-center rounded-[22px] border border-white/10 bg-white/[0.045] shadow-[0_20px_70px_rgba(0,0,0,.45)]">
            <SteaMark size={54} alt="STEA VPN" priority />
          </div>
          <p className="text-[10px] font-black uppercase tracking-[0.28em] text-stea-primary">
            STEA VPN
          </p>
          <h1 className="mt-2 text-xl font-black tracking-tight text-white">
            Opening your account
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-white/45">
            Checking your account and VPN status...
          </p>
        </div>
      </div>
    );
  }

  const nav = (
    <nav className="flex flex-col gap-1 md:flex-row md:items-center">
      {items.map((item) => {
        const Icon = item.icon;
        const active = isActive(item.href, item.exact);
        return (
          <button
            key={item.href}
            type="button"
            onClick={() => {
              if (pathname !== item.href) router.push(item.href);
            }}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold transition md:min-h-9 md:text-[12.5px] ${
              active
                ? 'bg-white/[0.09] text-stea-primary'
                : 'text-white/58 hover:bg-white/[0.055] hover:text-white'
            }`}
          >
            <Icon size={15} />
            {item.label}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="customer-portal-shell min-h-screen bg-[#070914] text-white">
      {/* Universal site header is mounted by SiteChrome for /dashboard.
         This sub-nav sits below the fixed header (h-14 / md:h-16). */}
      <div className="sticky top-14 z-[60] border-b border-white/10 bg-[#0b1018]/95 backdrop-blur md:top-16">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
          <div className="min-w-0 flex-1 overflow-x-auto md:flex md:justify-center">{nav}</div>
        </div>
      </div>

      <main className="pb-12 pt-5 md:pb-16 md:pt-7">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">{children}</div>
      </main>

      {/* Single mount for the Focus Tour overlay — always uses the latest
         onboarding step derived from dashboard + route. */}
      <FocusTour step={onboarding} />
    </div>
  );
}
