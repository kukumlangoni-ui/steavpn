'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'framer-motion';
import { Menu, X, UserCircle, BookOpen, Download, Globe, HelpCircle, Home, LayoutDashboard, LifeBuoy, LogOut, Server, ShoppingCart } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { SECTIONS, type SectionId } from '@/lib/animations';
import Logo from '@/components/Logo';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import ThemeToggle from '@/components/ThemeToggle';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { type Locale } from '@/lib/i18n/config';
import { useCustomerAuth } from '@/lib/customerAuth';
import { dedupedFetch } from '@/lib/apiDedup';
import { promptPwaInstall } from '@/lib/pwaInstall';

const NAV_ICONS: Record<SectionId, LucideIcon> = {
  home: Home,
  websites: Globe,
  download: Download,
  pricing: ShoppingCart,
  servers: Server,
  guide: BookOpen,
  faq: HelpCircle,
  support: LifeBuoy,
  dashboard: LayoutDashboard,
};

export default function Header() {
  const { t, locale, setLocale } = useTranslation();
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [portalReady, setPortalReady] = useState(false);
  const [account, setAccount] = useState<{ email: string; role: string } | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [hoveredNav, setHoveredNav] = useState<SectionId | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const isZh = locale === 'zh-CN';
  // PART 21 — shared auth context (supplies customer /api/auth/me result
  // for the whole app, so Header never needs to re-fetch it independently).
  const customerAuth = useCustomerAuth();

  const navLabel: Record<SectionId, string> = {
    home: t.nav.home,
    websites: t.nav.websites || 'Websites',
    download: t.nav.download,
    pricing: isZh ? '商店' : 'Shop',
    servers: t.nav.servers,
    guide: t.nav.guide,
    faq: t.nav.faq,
    support: t.nav.support,
    dashboard: isZh ? '控制台' : 'Dashboard',
  };

  // Determine active route from pathname
  // Checkout / payment routes are a dedicated purchase state:
  // no public navigation item should appear active (not even Home).
  const isCheckoutPath = pathname.startsWith('/checkout');
  const getActiveId = (): SectionId => {
    if (isCheckoutPath) return 'home' as SectionId; // will never match because activeId is guarded below
    if (pathname === '/') return 'home';
    const match = SECTIONS.find(s => s.id !== 'home' && pathname.startsWith(s.href));
    return match ? match.id : 'home';
  };
  const rawActiveId = getActiveId();
  // For checkout, report a non-existent id so every nav link renders as inactive.
  // Cast is safe because we never render a nav item matching "__none__".
  const activeId = (isCheckoutPath ? '__none__' : rawActiveId) as SectionId;

  const isCustomerApp =
    pathname === '/dashboard' ||
    pathname.startsWith('/dashboard/');
  const isLoginPage = pathname === '/login' || pathname.startsWith('/login/');

  useEffect(() => setPortalReady(true), []);

  // PART 21 — Shared session + deduplicated admin probe.
  //
  // Customer session ( /api/auth/me result ) now comes entirely from the
  // shared CustomerAuthProvider above us in the layout tree — we simply
  // mirror its `user` into the header `account` so NO duplicate /api/auth/me
  // call is issued by the header at all.
  //
  // Admin session check still requires a call to /api/admin/access (provider
  // is customer-focused), but:
  //   - dedupedFetch with private:true guarantees cache: 'no-store' and
  //     shares any in-flight request with other concurrent callers.
  //   - effect does NOT re-run on every pathname change (session cookie is
  //     stable across navigation). Instead it runs once on mount and once
  //     whenever the tab becomes visible / focused (user might log in in a
  //     second tab then come back).
  useEffect(() => {
    let cancelled = false;

    // ---- Branch 1: Customer area. Use provider result directly. ----
    if (isCustomerApp) {
      if (customerAuth.checking) {
        // Provider is still fetching; wait for the second effect below.
        return;
      }
      const u = customerAuth.user;
      if (
        !cancelled &&
        customerAuth.authenticated === true &&
        u &&
        u.role === 'customer'
      ) {
        setAccount({ email: String(u.email || ''), role: 'customer' });
      } else if (!cancelled) {
        setAccount(null);
      }
      return;
    }

    // ---- Branch 2: Public site. Admin first, then fall back to provider. ----
    (async () => {
      try {
        // Admin probe — deduped, cache:no-store, only in-flight sharing.
        const adminRes = await dedupedFetch('/api/admin/access', {
          private: true,
        });

        if (adminRes.ok) {
          const admin = await adminRes.json().catch(() => null);
          if (!cancelled && admin?.role) {
            setAccount({
              email: String(admin.email || ''),
              role: String(admin.role),
            });
            return;
          }
        }

        // No active admin. Use the same shared /api/auth/me the provider
        // already fetched (no new network call here — provider state).
        const u = customerAuth.user;
        if (
          !cancelled &&
          customerAuth.authenticated === true &&
          u &&
          u.role === 'customer'
        ) {
          setAccount({ email: String(u.email || ''), role: 'customer' });
        } else if (!cancelled) {
          setAccount(null);
        }
      } catch {
        // On network trouble, still try to reflect the provider state
        // (users on shaky Wi-Fi shouldn't see a missing account pill if
        // the provider already fetched successfully).
        const u = customerAuth.user;
        if (
          !cancelled &&
          customerAuth.authenticated === true &&
          u &&
          u.role === 'customer'
        ) {
          setAccount({ email: String(u.email || ''), role: 'customer' });
        } else if (!cancelled) {
          setAccount(null);
        }
      }
    })();

    // ---- Re-check when this tab becomes foreground again. ----
    // If the user logged in in another tab, visibility/focus will catch it
    // without requiring a full reload / route change.
    let controller: AbortController | null = null;
    const refocus = () => {
      if (document.visibilityState !== 'visible') return;
      if (isCustomerApp) return; // Provider handles this.
      controller?.abort();
      controller = new AbortController();
      const sig = controller.signal;
      dedupedFetch('/api/admin/access', { private: true, signal: sig })
        .then(async (res) => {
          if (sig.aborted || cancelled) return;
          if (res.ok) {
            const admin = await res.json().catch(() => null);
            if (admin?.role) {
              setAccount({
                email: String(admin.email || ''),
                role: String(admin.role),
              });
              return;
            }
          }
          // Admin probe negative: keep provider user if present.
          const u = customerAuth.user;
          if (
            customerAuth.authenticated === true &&
            u &&
            u.role === 'customer'
          ) {
            setAccount({ email: String(u.email || ''), role: 'customer' });
          } else {
            setAccount(null);
          }
        })
        .catch(() => {
          if (sig.aborted || cancelled) return;
          // Fall back to provider mirror on error.
          const u = customerAuth.user;
          if (
            customerAuth.authenticated === true &&
            u &&
            u.role === 'customer'
          ) {
            setAccount({ email: String(u.email || ''), role: 'customer' });
          } else {
            setAccount(null);
          }
        });
    };
    try {
      document.addEventListener('visibilitychange', refocus);
      window.addEventListener('focus', refocus);
    } catch (_) { /* SSR safety */ }

    return () => {
      cancelled = true;
      controller?.abort();
      try {
        document.removeEventListener('visibilitychange', refocus);
        window.removeEventListener('focus', refocus);
      } catch (_) { /* noop */ }
    };
  }, [
    isCustomerApp,
    customerAuth.authenticated,
    customerAuth.user,
    customerAuth.checking,
  ]);

  useEffect(() => {
    try {
      const onScroll = () => setScrolled(window.scrollY > 6);
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
      return () => window.removeEventListener('scroll', onScroll);
    } catch (_) { /* SSR safety */ }
  }, []);

  // Close drawer & scroll to top whenever route changes
  useEffect(() => {
    setMobileMenuOpen(false);
    setHoveredNav(null);
    try {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      // Safety reset if smooth/async scrolling is in progress
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    } catch (_) { /* SSR safety */ }
  }, [pathname]);

  // Lock body scroll while the mobile drawer is open
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth >= 1024) setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    const focusTimer = window.setTimeout(() => closeButtonRef.current?.focus(), 180);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileMenuOpen]);

  const closeMenu = () => {
    setMobileMenuOpen(false);
  };

  const handleMobileNavigate = (_href: string) => {
    closeMenu();
  };

  const handleLanguageChange = (lang: Locale) => {
    setLocale(lang);
  };

  const accountIsActive = account
    ? account.role === 'admin' || account.role === 'superAdmin'
      ? pathname.startsWith('/admin')
      : isCustomerApp
    : isLoginPage;
  const accountNavBaseClass = 'relative inline-flex h-10 items-center justify-center px-2.5 rounded-stea-sm text-[13px] font-semibold transition-colors xl:px-3';
  const accountNavClass = `${accountNavBaseClass} ${
    accountIsActive ? 'text-stea-primary' : 'text-white/90 hover:bg-white/[0.07] hover:text-white'
  }`;

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // The session cookie is cleared server-side once the request lands;
      // ignore transient network failures here.
    }
    setAccount(null);
    setMobileMenuOpen(false);
    void customerAuth.refetch();
    router.push('/');
    setLoggingOut(false);
  };
  // STEA_MOBILE_HEADER_LANGUAGE_TOGGLE
  const handleMobileLanguageToggle = () => {
    const next: Locale = locale === 'zh-CN' ? 'en' : 'zh-CN';
    setLocale(next);
  };

  // Hamburger → "Download App": show the native PWA install dialog when the
  // browser offers it (Android/Chrome/Edge), otherwise open the /download
  // page that explains how to add STEA VPN to the home screen (iOS, etc.).
  const handleInstallApp = async () => {
    closeMenu();
    const outcome = await promptPwaInstall();
    if (outcome === 'unavailable') router.push('/download');
  };

  const mobileNavItemVariants: Variants = {
    open: {
      opacity: 1,
      y: 0,
      transition: { duration: prefersReducedMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] },
    },
    closed: {
      opacity: 0,
      y: prefersReducedMotion ? 0 : 8,
      transition: { duration: prefersReducedMotion ? 0 : 0.16, ease: [0.22, 1, 0.36, 1] },
    },
  };
  const accountMobileLinkBaseClass = 'group relative flex min-h-[58px] items-center gap-3.5 rounded-2xl px-3 text-[21px] font-extrabold tracking-normal transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E88A1E]/60 min-[390px]:min-h-[62px] min-[390px]:text-[22px]';
  const accountMobileLinkClass = `${accountMobileLinkBaseClass} ${
    accountIsActive
      ? 'bg-[#E88A1E]/[0.10] text-white shadow-[0_0_28px_rgba(232,138,30,0.22),inset_0_1px_0_rgba(255,255,255,0.06)] ring-1 ring-inset ring-[#E88A1E]/35'
      : 'text-white/95 hover:bg-white/[0.07] hover:text-white'
  }`;
  const accountMobileIconClass = `flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
    accountIsActive
      ? 'border-[#E88A1E]/40 bg-[#E88A1E]/15 text-[#F5A54A] shadow-[0_0_18px_rgba(232,138,30,0.35)]'
      : 'border-white/15 bg-white/[0.06] text-white/80 group-hover:text-white'
  }`;

  return (
    <>
    <header
      className={`fixed top-0 left-0 right-0 z-[80] w-full isolate pointer-events-auto transition-all duration-300 ${
        isCustomerApp
          ? 'bg-[#0A0A0C]/95 backdrop-blur-xl border-b border-white/[0.07]'
          : scrolled
            ? 'bg-[#090b17]/92 backdrop-blur-xl border-b border-white/10 shadow-[0_10px_30px_rgba(0,0,0,0.22)]'
            : 'bg-[#090b17]/84 backdrop-blur-md border-b border-white/8'
      }`}
    >
      <div className="mx-auto max-w-7xl px-4 pr-4 sm:px-4 lg:px-8">
        <div className="grid h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 md:h-16 lg:grid-cols-[170px_minmax(0,1fr)_auto] lg:gap-4 xl:grid-cols-[195px_minmax(0,1fr)_auto]">
          {/* Logo */}
          <div className="flex min-w-0 items-center gap-3">
            <Logo href="/" />
          </div>

          {/* Desktop public navigation */}
          <nav
            className="hidden lg:flex min-w-0 items-center justify-center gap-1 whitespace-nowrap"
            onMouseLeave={() => setHoveredNav(null)}
          >
            {SECTIONS.map((section) => {
              const isActive = activeId === section.id;
              // Indicator target: hovered item wins; falls back to active page
              // when the cursor leaves the nav. This is what makes the underline
              // GLIDE between items instead of vanishing / reappearing.
              // The Dashboard item stays highlighted on /dashboard, while the
              // other public items still render inactive inside the portal.
              const highlightActive = isActive && (!isCustomerApp || section.id === 'dashboard');
              const isIndicatorTarget =
                highlightActive &&
                (hoveredNav === section.id || (hoveredNav === null && isActive));

              const navClass = `relative inline-flex h-10 items-center justify-center px-2.5 rounded-stea-sm text-[13px] font-semibold transition-colors xl:px-3 ${
                highlightActive
                  ? 'text-stea-primary'
                  : 'text-white/90 hover:bg-white/[0.07] hover:text-white'
              }`;
              const NavIcon = NAV_ICONS[section.id];
              const navContent = (
                <>
                  <span className="flex items-center gap-1.5">
                    <NavIcon size={14} strokeWidth={2.1} aria-hidden className="hidden shrink-0 opacity-90 xl:block" />
                    <span>{navLabel[section.id]}</span>
                  </span>

                  {isIndicatorTarget && (
                    <motion.span
                      layoutId="nav-active-underline"
                      className="pointer-events-none absolute left-2.5 right-2.5 bottom-0 h-[2px] rounded-full stea-brand-gradient-to-r xl:left-3 xl:right-3"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : {
                              type: 'spring',
                              stiffness: 500,
                              damping: 40,
                            }
                      }
                    />
                  )}
                </>
              );

              if (section.external) {
                return (
                  <a
                    key={section.id}
                    href={section.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onMouseEnter={() => setHoveredNav(section.id)}
                    onFocus={() => setHoveredNav(section.id)}
                    onBlur={() => setHoveredNav(null)}
                    className={navClass}
                  >
                    {navContent}
                  </a>
                );
              }

              return (
                <Link
                  key={section.id}
                  href={section.href}
                  onMouseEnter={() => setHoveredNav(section.id)}
                  onFocus={() => setHoveredNav(section.id)}
                  onBlur={() => setHoveredNav(null)}
                  className={navClass}
                >
                  {navContent}
                </Link>
              );
            })}

            {account ? (
              account.role === 'customer' ? (
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  disabled={loggingOut}
                  className={`${accountNavBaseClass} text-white/90 hover:bg-white/[0.07] hover:text-white disabled:opacity-60`}
                >
                  <span className="flex items-center gap-1.5">
                    <LogOut size={14} strokeWidth={2.1} aria-hidden className="hidden shrink-0 opacity-90 xl:block" />
                    <span>{loggingOut ? '…' : (isZh ? '退出' : 'Log Out')}</span>
                  </span>
                </button>
              ) : null
            ) : (
              <Link
                href="/login"
                aria-current={isLoginPage ? 'page' : undefined}
                className={accountNavClass}
              >
                <span className="flex items-center gap-1.5">
                  <UserCircle size={14} strokeWidth={2.1} aria-hidden className="hidden shrink-0 opacity-90 xl:block" />
                  <span>{isZh ? '登录' : 'Sign In'}</span>
                </span>
              </Link>
            )}
          </nav>

          {/* Right controls */}
          <div className="flex min-w-0 items-center justify-end gap-2">
            <div className="hidden lg:flex min-w-0 items-center justify-end gap-2">
              <LanguageSwitcher />
            </div>

            <ThemeToggle className="h-9 w-9 lg:h-10 lg:w-10" />

            {/* STEA_MOBILE_HEADER_LANGUAGE_SWITCH_FINAL */}
            <motion.button
              type="button"
              onClick={handleMobileLanguageToggle}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
              aria-label={
                isZh
                  ? 'Switch language to English'
                  : '切换到中文'
              }
              title={
                isZh
                  ? 'Switch to English'
                  : '切换到中文'
              }
              className="lg:hidden flex h-9 min-w-[48px] items-center justify-center rounded-lg border border-white/15 bg-white/[0.07] px-2.5 text-[11px] font-extrabold tracking-wide text-white/95 transition hover:border-stea-primary/35 hover:bg-white/[0.12] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stea-primary"
            >
              {isZh ? (
                <span className="flex items-center gap-1.5">
                  <span>EN</span>
                </span>
              ) : (
                <span className="flex items-center gap-1.5">
                  <span>中文</span>
                </span>
              )}
            </motion.button>

            {/* STEA_MOBILE_HEADER_FINAL */}
            {/* Mobile hamburger */}
            <motion.button
              onClick={() => setMobileMenuOpen((open) => !open)}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
              transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-[90] flex h-11 w-11 items-center justify-center rounded-xl border border-white/12 bg-white/[0.08] text-white shadow-sm transition-all hover:bg-white/[0.12] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stea-primary lg:hidden"
              aria-label={mobileMenuOpen ? (isZh ? '关闭导航菜单' : 'Close navigation menu') : (isZh ? '打开导航菜单' : 'Open navigation menu')}
              aria-expanded={mobileMenuOpen}
              aria-controls="stea-mobile-navigation"
              type="button"
            >
              <Menu size={21} strokeWidth={2.5} />
            </motion.button>
          </div>
        </div>
      </div>
    </header>

      {portalReady && createPortal(
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            key="mobile-overlay"
            // STEA_MOBILE_NAV_PREMIUM_MOTION
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
            id="stea-mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-label={isZh ? "移动端导航" : "Mobile navigation"}
            className="fixed inset-0 z-[200] flex h-[100dvh] justify-end overflow-hidden bg-black/30 text-white lg:hidden"
          >
            {/* STEA_MOBILE_FULLSCREEN_MENU */}
            <div
              aria-hidden
              className="stea-mobile-menu-atmosphere pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(620px 420px at 80% 12%, rgba(59,130,246,0.18), transparent 64%), radial-gradient(560px 380px at 15% 26%, rgba(232,138,30,0.18), transparent 62%), linear-gradient(180deg, #090b17 0%, #050713 100%)',
              }}
            />

            <motion.div
              // STEA_MOBILE_MENU_FROM_HAMBURGER_RIGHT
              initial={prefersReducedMotion ? false : { x: '100%' }}
              animate={{ x: 0 }}
              exit={prefersReducedMotion ? { x: 0 } : { x: '100%' }}
              transition={{
                x: {
                  duration: prefersReducedMotion ? 0 : 0.42,
                  ease: [0.22, 1, 0.36, 1],
                },
                opacity: {
                  duration: prefersReducedMotion ? 0 : 0.22,
                  ease: 'easeOut',
                },
              }}
              // STEA_MOBILE_MENU_SHORT_VIEWPORT_FIX
              className="relative ml-auto flex h-[100dvh] w-full min-h-0 flex-col overflow-hidden bg-[#050713]"
            >
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="flex h-[58px] shrink-0 items-center justify-between border-b border-white/10 px-4 py-2"
            >
              <Logo href="/" size={38} />
              <motion.button
                ref={closeButtonRef}
                onClick={closeMenu}
                whileHover={prefersReducedMotion ? undefined : { rotate: 6 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.94, rotate: 6 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-white transition-all hover:bg-white/[0.1] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stea-primary"
                aria-label={isZh ? "关闭导航菜单" : "Close navigation menu"}
                type="button"
              >
                <X className="h-5 w-5" />
              </motion.button>
            </motion.div>

            <motion.nav
              // STEA_MOBILE_NAV_STAGGER
              variants={{
                open: { transition: { staggerChildren: prefersReducedMotion ? 0 : 0.045, delayChildren: 0.04 } },
                closed: { transition: { staggerChildren: prefersReducedMotion ? 0 : 0.025, staggerDirection: -1 } },
              }}
              initial="closed"
              animate="open"
              exit="closed"
              className="shrink-0 space-y-1 overflow-y-auto overscroll-contain px-5 py-3"
              aria-label={isZh ? "移动端导航链接" : "Mobile navigation links"}
            >
              {SECTIONS.map((s) => {
                const isActive = activeId === s.id;
                return (
                  <motion.div
                    key={s.id}
                    variants={mobileNavItemVariants}
                  >
                    {(() => {
                      const NavIcon = NAV_ICONS[s.id];
                      const linkClass = `group relative flex min-h-[58px] items-center gap-3.5 rounded-2xl px-3 text-[21px] font-extrabold tracking-normal transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E88A1E]/60 min-[390px]:min-h-[62px] min-[390px]:text-[22px] ${
                        isActive
                          ? 'bg-[#E88A1E]/[0.10] text-white shadow-[0_0_28px_rgba(232,138,30,0.22),inset_0_1px_0_rgba(255,255,255,0.06)] ring-1 ring-inset ring-[#E88A1E]/35'
                          : 'text-white/95 hover:bg-white/[0.07] hover:text-white'
                      }`;
                      const iconTile = `flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                        isActive
                          ? 'border-[#E88A1E]/40 bg-[#E88A1E]/15 text-[#F5A54A] shadow-[0_0_18px_rgba(232,138,30,0.35)]'
                          : 'border-white/15 bg-white/[0.06] text-white/80 group-hover:text-white'
                      }`;
                      const linkContent = (
                        <>
                          <span className={iconTile}>
                            <NavIcon size={18} strokeWidth={2.1} aria-hidden />
                          </span>
                          <span className="min-w-0 flex-1">{navLabel[s.id]}</span>
                          {isActive && (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full bg-[#E88A1E] shadow-[0_0_12px_rgba(232,138,30,0.9)]"
                              aria-hidden
                            />
                          )}
                        </>
                      );

                      if (s.external) {
                        return (
                          <a
                            key={s.id}
                            href={s.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => handleMobileNavigate(s.href)}
                            className={linkClass}
                          >
                            {linkContent}
                          </a>
                        );
                      }

                      return (
                        <Link
                          key={s.id}
                          href={s.href}
                          onClick={() => handleMobileNavigate(s.href)}
                          aria-current={isActive ? 'page' : undefined}
                          className={linkClass}
                        >
                          {linkContent}
                        </Link>
                      );
                    })()}
                  </motion.div>
                );
              })}

              {/* Install the STEA VPN PWA straight from the hamburger menu. */}
              <motion.div variants={mobileNavItemVariants}>
                <button
                  type="button"
                  onClick={() => void handleInstallApp()}
                  className="group relative flex min-h-[58px] w-full items-center gap-3.5 rounded-2xl px-3 text-left text-[21px] font-extrabold tracking-normal text-white/95 transition-colors duration-200 hover:bg-white/[0.07] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E88A1E]/60 min-[390px]:min-h-[62px] min-[390px]:text-[22px]"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white/80 transition-colors group-hover:text-white">
                    <Download size={18} strokeWidth={2.1} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">{isZh ? '下载 App' : 'Download App'}</span>
                </button>
              </motion.div>

              {account ? (
                account.role === 'customer' ? (
                  <motion.div variants={mobileNavItemVariants}>
                    <button
                      type="button"
                      onClick={() => void handleLogout()}
                      disabled={loggingOut}
                      className={`${accountMobileLinkBaseClass} w-full text-left text-white/95 hover:bg-white/[0.07] hover:text-white disabled:opacity-60`}
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white/80 transition-colors group-hover:text-white">
                        <LogOut size={18} strokeWidth={2.1} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        {loggingOut ? '…' : (isZh ? '退出' : 'Log Out')}
                      </span>
                    </button>
                  </motion.div>
                ) : null
              ) : (
                <motion.div variants={mobileNavItemVariants}>
                  <Link
                    href="/login"
                    onClick={closeMenu}
                    aria-current={accountIsActive ? 'page' : undefined}
                    className={accountMobileLinkClass}
                  >
                    <span className={accountMobileIconClass}>
                      <UserCircle size={18} strokeWidth={2.1} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">{isZh ? '登录' : 'Sign In'}</span>
                    {accountIsActive && (
                      <span
                        className="h-2 w-2 shrink-0 rounded-full bg-[#E88A1E] shadow-[0_0_12px_rgba(232,138,30,0.9)]"
                        aria-hidden
                      />
                    )}
                  </Link>
                </motion.div>
              )}
            </motion.nav>

            {/* STEA_MOBILE_MENU_CTA_ONLY_FINAL */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 5 }}
              transition={{
                duration: prefersReducedMotion ? 0 : 0.22,
                delay: prefersReducedMotion ? 0 : 0.08,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="relative shrink-0 px-5 pb-[max(18px,env(safe-area-inset-bottom))] pt-3"
            >
              <Link
                href="/pricing"
                onClick={() => handleMobileNavigate('/pricing')}
                className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#E88A1E] px-4 py-3 text-[15px] font-extrabold text-white shadow-[0_16px_38px_rgba(232,138,30,0.30)] transition hover:bg-[#D07A16] active:scale-[0.985]"
              >
                <ShoppingCart size={17} aria-hidden />
                {t.nav.getVpn ?? 'Get VPN'}
              </Link>
            </motion.div>

            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      , document.body)}
    </>
  );
}
