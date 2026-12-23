'use client';
import LanguageToggle from '@/components/admin/LanguageToggle';
import {useAdminT} from '@/lib/admin/i18n';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  LayoutDashboard,
  Loader2,
  LogOut,
  Settings,
  ShoppingBag,
  Network,
  BarChart3,
  CreditCard,
  KeyRound,
  Users,
  Video,
} from 'lucide-react';
import { CardsSkeleton, TableSkeleton } from '@/components/admin/ui';
import { clearAdminCache } from '@/lib/admin/cache';

/**
 * Once the admin session check succeeds in this tab, later navigations render
 * the shell immediately and re-verify in the background. Without this, every
 * sidebar click remounted the shell behind a full-screen spinner.
 */
let adminVerifiedThisSession = false;

const NAV = [
  { href: '/admin/dashboard/', label: 'Overview', icon: LayoutDashboard },
  { href: '/admin/customers/', label: 'Customers', icon: Users },
  { href: '/admin/orders/', label: 'Orders', icon: ShoppingBag },
  { href: '/admin/plans/', label: 'Plans', icon: CreditCard },
  { href: '/admin/suppliers/', label: 'Suppliers', icon: Network },
  { href: '/admin/supplier-operations/', label: 'Supplier operations', icon: BarChart3 },
  { href: '/admin/climax/', label: 'Climax stock', icon: KeyRound },
  { href: '/admin/reminders/', label: 'Reminders', icon: Bell },
  { href: '/admin/guides/', label: 'Guide videos', icon: Video },
  { href: '/admin/settings/', label: 'Settings', icon: Settings },
];

export default function AdminShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  const tr=useAdminT();
  const router = useRouter();
  const pathname = usePathname() ?? '';
  const [ready, setReady] = useState(adminVerifiedThisSession);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/admin/auth/status', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const data = (await response.json().catch(() => null)) as
          | { authenticated?: boolean }
          | null;
        if (cancelled) return;
        if (!response.ok || !data?.authenticated) {
          adminVerifiedThisSession = false;
          router.replace('/admin/login/');
          return;
        }
        adminVerifiedThisSession = true;
        setReady(true);
      } catch {
        if (!cancelled) router.replace('/admin/login/');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function logout() {
    setLoggingOut(true);
    try {
      await fetch('/api/admin/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // Ignore network errors — the cookie gate still protects the panel.
    }
    adminVerifiedThisSession = false;
    clearAdminCache();
    router.replace('/admin/login/');
  }

  const isActive = (href: string) => pathname.startsWith(href.slice(0, -1));

  const navContent = (mobile: boolean) => (
    <nav className={mobile ? 'flex gap-1.5 overflow-x-auto' : 'mt-2 flex-1 space-y-1 px-3'}>
      {NAV.map((item) => {
        const Icon = item.icon;
        const active = isActive(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch
            className={
              mobile
                ? `flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-bold transition-colors ${
                    active
                      ? 'border-[#F97316]/40 bg-[#F97316]/10 text-[#FB923C]'
                      : 'border-white/10 bg-white/[0.03] text-white/55 hover:text-white'
                  }`
                : `flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-[13.5px] font-semibold transition-colors ${
                    active
                      ? 'border-white/[0.08] bg-white/[0.06] text-white'
                      : 'border-transparent text-white/55 hover:bg-white/[0.04] hover:text-white'
                  }`
            }
          >
            <Icon size={mobile ? 13 : 16} aria-hidden />
            {tr(item.label)}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <main className="min-h-screen bg-[#0A0A0C] text-white">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[260px] flex-col border-r border-white/[0.07] bg-[#0C0C0E] lg:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <img
            src="/steavpn-logo.png"
            alt="STEA VPN"
            draggable={false}
            className="h-9 w-9 object-contain"
          />
          <div className="min-w-0">
            <p className="text-[15px] font-extrabold leading-tight text-white">
              STEA <span className="text-[#E88A1E]">VPN</span>
            </p>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/35">
              {tr("Admin Panel")}
            </p>
          </div>
        </div>

        <div className="px-5 pb-2"><LanguageToggle/></div>
        {navContent(false)}

        <div className="space-y-1.5 border-t border-white/[0.07] p-3">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-[12.5px] font-semibold text-white/45 transition-colors hover:bg-white/[0.04] hover:text-white"
          >
            <ArrowLeft size={14} aria-hidden />
            {tr("Back to site")}
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            disabled={loggingOut}
            className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-[12.5px] font-bold text-white/70 transition-colors hover:border-red-400/30 hover:text-red-300 disabled:opacity-60"
          >
            {loggingOut ? (
              <Loader2 size={14} className="animate-spin" aria-hidden />
            ) : (
              <LogOut size={14} aria-hidden />
            )}
            {tr("Log Out")}
          </button>
        </div>
      </aside>

      {/* Mobile header + nav */}
      <div className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#0A0A0C]/95 backdrop-blur-xl lg:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Link href="/admin/dashboard/" className="flex items-center gap-2">
            <img
              src="/steavpn-logo.png"
              alt="STEA VPN"
              draggable={false}
              className="h-8 w-8 object-contain"
            />
            <span className="text-[14px] font-extrabold text-white">
              STEA <span className="text-[#E88A1E]">VPN</span>
            </span>
            <span className="rounded-full border border-[#F97316]/30 bg-[#F97316]/10 px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-[0.12em] text-[#FB923C]">
              {tr("Admin")}
            </span>
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            disabled={loggingOut}
            aria-label={tr("Log out")}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-white/60 transition-colors hover:border-red-400/30 hover:text-red-300 disabled:opacity-60"
          >
            {loggingOut ? (
              <Loader2 size={15} className="animate-spin" aria-hidden />
            ) : (
              <LogOut size={15} aria-hidden />
            )}
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 px-4 pb-2"><LanguageToggle/></div><div className="px-4 pb-3">{navContent(true)}</div>
      </div>

      <div className="lg:pl-[260px]">
        <div className="mx-auto w-full max-w-[1200px] px-4 pb-20 pt-6 sm:px-6 lg:px-8 lg:pt-10">
          <header className="mb-8">
            <h1 className="text-[26px] font-extrabold tracking-tight text-white sm:text-[32px]">
              {tr(title)}
            </h1>
            {description ? (
              <p className="mt-1.5 max-w-2xl text-[13.5px] leading-6 text-white/45">{tr(description)}</p>
            ) : null}
          </header>
          {ready ? (
            children
          ) : (
            <div className="space-y-4" aria-busy="true">
              <CardsSkeleton />
              <TableSkeleton rows={7} columns={4} />
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
