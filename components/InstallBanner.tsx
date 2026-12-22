'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { Download, X } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/I18nProvider';

const BANNER_DURATION_MS = 6500;
const PWA_SESSION_KEY = 'stea_pwa_prompt_shown';

export default function InstallBanner() {
  const { t, locale } = useTranslation();
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      try { e.preventDefault(); } catch (_) {}
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  useEffect(() => {
    // Keep the auth window and customer portal distraction-free.
    const path = pathname ?? '';
    if (path === '/' || path === '/pricing' || path === '/pricing/' || path.startsWith('/dashboard') || path.startsWith('/login') || path.startsWith('/admin')) { setVisible(false); return; }

    try {
      const isStandalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        ('standalone' in navigator && !!(navigator as any).standalone);

      if (isStandalone) return;

      if (window.sessionStorage.getItem(PWA_SESSION_KEY) === '1') {
        return;
      }
    } catch (_) {
      /* sessionStorage / standalone detection unavailable */
    }

    const t0 = window.setTimeout(() => {
      try {
        window.sessionStorage.setItem(PWA_SESSION_KEY, '1');
      } catch (_) {
        /* ignore storage failures */
      }

      setVisible(true);
    }, 1200);

    return () => window.clearTimeout(t0);
  }, [pathname]);

  useEffect(() => {
    if (!visible) return;
    setProgress(0);
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const elapsed = now - start;
      const p = Math.min(100, (elapsed / BANNER_DURATION_MS) * 100);
      setProgress(p);
      if (elapsed < BANNER_DURATION_MS) raf = requestAnimationFrame(tick);
      else setVisible(false);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [visible]);

  const handleInstall = async (e: React.MouseEvent) => {
    try {
      e.preventDefault();
      if (deferredPrompt) {
        await (deferredPrompt as any).prompt?.();
        const choice = await (deferredPrompt as any).userChoice;
        if (choice && choice.outcome === 'accepted') {
          setDeferredPrompt(null);
          setVisible(false);
        }
      }
    } catch (_) { setVisible(false); }
  };

  return (
    <div
      data-stea-install-banner
      className={`fixed left-0 right-0 z-[55] flex justify-center pointer-events-none transition-all duration-300 ease-out will-change-transform ${
        visible
          ? 'top-[74px] md:top-[88px] opacity-100 translate-y-0'
          : 'top-[60px] md:top-[72px] opacity-0 -translate-y-3 pointer-events-none invisible'
      }`}
      aria-hidden={!visible}
    >
      <div className={`pointer-events-auto mx-3 sm:mx-4 max-w-3xl w-full transition-opacity duration-300 ${visible ? 'opacity-100' : 'opacity-0'}`}>
        <div className="relative overflow-hidden rounded-b-2xl rounded-t-md bg-white/96 backdrop-blur-xl border border-stea-border shadow-stea-md">
          <div className="flex items-center justify-between gap-3 px-3 sm:px-4 py-2.5">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="hidden sm:flex flex-shrink-0 w-[34px] h-[58px] bg-stea-text-primary rounded-[10px] p-[3px] shadow-sm border border-stea-border/40">
                <div className="w-full h-full bg-stea-bg-white rounded-[7px] overflow-hidden flex flex-col">
                  <div className="h-1.5 bg-stea-bg-secondary w-full" />
                  <div className="flex-1 p-1 space-y-1">
                    <div className="w-3 h-3 rounded bg-stea-primary/15 flex items-center justify-center mx-auto">
                      <Image src="/steavpnlogo-ui.png" alt="" width={10} height={10} className="object-contain" />
                    </div>
                    <div className="h-1 w-full rounded bg-stea-connected/30" />
                    <div className="h-1 w-4/5 rounded bg-stea-bg-secondary" />
                    <div className="h-1 w-full rounded bg-stea-bg-secondary" />
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-stea-primary/10 flex items-center justify-center overflow-hidden flex-shrink-0">
                  <Image src="/steavpnlogo-ui.png" alt="STEA VPN" width={26} height={26} className="object-contain" />
                </div>
                <div className="min-w-0">
                  <p className="text-[12.5px] sm:text-[13.5px] font-semibold text-stea-text-primary leading-tight truncate">
                    {t.installBanner.title}
                  </p>
                  <p className="text-[10.5px] sm:text-xs text-stea-text-light leading-tight truncate">
                    {locale === 'zh-CN' ? '将 STEA VPN 网站添加到主屏幕' : 'Add the STEA VPN website to your home screen'}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                onClick={handleInstall}
                type="button"
                className="btn-stea h-8 px-2.5 sm:px-3 rounded-lg bg-stea-primary text-white text-[11.5px] sm:text-xs font-semibold shadow-stea-sm hover:bg-stea-primary-hover whitespace-nowrap"
              >
                <Download size={12} />
                <span className="hidden sm:inline">{t.installBanner.cta}</span>
                <span className="sm:hidden">{t.installBanner.ctaMobile}</span>
              </button>
              <button
                onClick={() => setVisible(false)}
                type="button"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-stea-text-light hover:bg-stea-bg-secondary hover:text-stea-text-primary transition-colors"
                aria-label="Dismiss"
              >
                <X size={14} />
              </button>
            </div>
          </div>
          <div className="h-[3px] w-full bg-stea-bg-secondary">
            <div
              className="h-full stea-brand-gradient-to-r transition-[width] duration-100 ease-linear"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
