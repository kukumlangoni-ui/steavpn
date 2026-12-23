'use client';

import { useEffect, useMemo, useState, useRef } from 'react';
import { motion } from 'framer-motion';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/I18nProvider';

export default function PremiumGlobeHero() {
  const { t, locale } = useTranslation();
  const countries = useMemo<Array<{ flag: string; name: string }>>(() => (t.hero?.countries && Array.isArray(t.hero.countries)
    ? t.hero.countries
    : [
        { flag: '🇨🇳', name: 'China' },
        { flag: '🇦🇪', name: 'Dubai' },
        { flag: '🇯🇵', name: 'Japan' },
        { flag: '🇪🇺', name: 'Europe' },
        { flag: '🌍', name: 'Anywhere' },
      ]), [t.hero?.countries]);
  const [activeCountry, setActiveCountry] = useState(0);
  const [hasHydrated, setHasHydrated] = useState(false);
  const heroRef=useRef<HTMLElement>(null);
  const [visible,setVisible]=useState(true);
  useEffect(()=>{const el=heroRef.current;if(!el||!('IntersectionObserver' in window))return;const observer=new IntersectionObserver(entries=>setVisible(entries[0].isIntersecting));observer.observe(el);return()=>observer.disconnect();},[]);
  const [reducedMotion, setReducedMotion] = useState(false);
  // Key locale change so rotating countries remount names without stale English.
  const active = countries[activeCountry % countries.length] ?? countries[0] ?? { flag: '🌍', name: 'Anywhere' };

  useEffect(() => {
    setHasHydrated(true);
    setActiveCountry(0);

    const rmQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(rmQuery.matches);
    if (rmQuery.matches || !visible) return;

    let interval: number | undefined;
    const firstTransition = window.setTimeout(() => {
      setActiveCountry((index) => (index + 1) % countries.length);
      interval = window.setInterval(() => {
        setActiveCountry((index) => (index + 1) % countries.length);
      }, 3000);
    }, 1500);

    return () => {
      window.clearTimeout(firstTransition);
      if (interval) window.clearInterval(interval);
    };
  }, [locale,countries.length,visible]);

  // Animated globe transition props respecting prefers-reduced-motion.
  const earthFloat = reducedMotion || !visible
    ? {}
    : {
        y: [0, -10, 0],
        scale: [1, 1.018, 1],
      };

  return (
    <section
      id="home" ref={heroRef}
      className="STEA_PREMIUM_GLOBE_HERO relative isolate overflow-hidden bg-[#050713] text-white"
      style={{ minHeight: 'calc(100svh - 56px)' }}
    >
      <div
        aria-hidden
        className="stea-globe-atmosphere pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(760px 520px at 72% 46%, rgba(232,138,30,0.16), transparent 64%), radial-gradient(580px 420px at 10% 12%, rgba(239,68,68,0.09), transparent 62%), linear-gradient(180deg, #070916 0%, #050713 56%, #070914 100%)',
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent"
      />

      {/* Globe gradient mask: fades decorative globe AWAY from hero copy
          so it visually bleeds into the right/bottom, never INTO text. */}
      <div
        aria-hidden
        className="stea-globe-mask pointer-events-none absolute inset-0 z-[5] hidden lg:block"
        style={{
          background:
            'linear-gradient(100deg, #050713 0%, #050713 28%, rgba(5,7,19,0.72) 50%, rgba(5,7,19,0.28) 72%, rgba(5,7,19,0.05) 100%)',
          WebkitMaskImage:
            'radial-gradient(80% 100% at 10% 30%, black 35%, rgba(0,0,0,0.45) 65%, transparent 85%)',
          maskImage:
            'radial-gradient(80% 100% at 10% 30%, black 35%, rgba(0,0,0,0.45) 65%, transparent 85%)',
        }}
      />

      {/* STEA_HERO_LAYOUT_FINAL_FIX */}
      {/* STEA_HERO_RELOAD_FIRST_PAINT_FIX */}
      {/* STEA_MOBILE_HERO_FIRST_SCREEN */}
      <div
        className="relative mx-auto grid max-w-7xl grid-cols-1 items-center gap-3 px-4 pb-4 pt-5 sm:gap-6 sm:px-6 sm:py-8 md:py-10 lg:grid-cols-[42%_14%_44%] lg:gap-4 lg:px-8 lg:py-14"
        style={{ minHeight: 'calc(100svh - 56px)' }}
      >
        {/* Copy + primary CTA. Always the top layer. */}
        <div className="relative z-20 mx-auto w-full max-w-[620px] text-center lg:mx-0 lg:text-left">
          <p className="mb-3 text-[10px] font-bold uppercase tracking-[.2em] text-orange-200 sm:text-xs">
            {locale === 'zh-CN' ? '为你的旅程而连接' : 'Connectivity, on your terms'}
          </p>
          <h1 className="font-extrabold leading-[1.02] tracking-[-.055em] text-white text-[clamp(36px,8.7vw,58px)] lg:text-[clamp(52px,5.8vw,80px)]">
            <span className="block">{locale === 'zh-CN' ? '你的世界。' : 'Your world.'}</span>
            <span className="block bg-gradient-to-r from-[#ff4d2e] via-[#ff7a1a] to-[#ffc247] bg-clip-text text-transparent">{locale === 'zh-CN' ? '你的 VPN。' : 'Your VPN.'}</span>
          </h1>

          <div className="mt-4 flex min-h-10 flex-wrap items-center justify-center gap-2 text-sm font-semibold text-white/75 sm:mt-6 sm:text-base lg:justify-start">
            <span>{locale === 'zh-CN' ? '查找目的地套餐' : 'Find plans for'}</span>
            <motion.span
              key={active.name}
              initial={hasHydrated && !reducedMotion ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="inline-flex items-center gap-2 rounded-full border border-orange-300/25 bg-orange-300/[0.07] px-3 py-2 text-sm font-bold text-orange-200 sm:text-base"
            >
              <span aria-hidden>{active.flag}</span><span>{active.name}</span>
            </motion.span>
          </div>

          <p className="mt-2 text-sm font-semibold text-white sm:mt-4 sm:text-xl">
            {locale==='zh-CN'?'旅行、学习、生活和工作。':'Travel, study, live and work.'}
          </p>
          <p className="mt-1 text-xs leading-5 text-white/72 sm:mt-2 sm:text-base sm:leading-7">
            {locale==='zh-CN'?'按目的地、设备、使用期限和流量找到适合你的 VPN 套餐。各地区可用性需确认。':'Find a VPN plan for your destination, device, time and data needs. Local availability must be confirmed.'}
          </p>

          <div className="mt-4 flex flex-wrap justify-center gap-2 sm:mt-8 sm:gap-3 lg:justify-start">
            <Link
              href="/vpn-for-china/"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-stea-primary/30 bg-stea-primary/10 px-4 py-2.5 text-sm font-bold text-stea-primary transition hover:bg-stea-primary/15 sm:min-h-12 sm:px-5 sm:py-3"
            >
              {t.hero.ctaVpnForChina}
            </Link>

            <a
              href="#plan-finder"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-stea-primary px-4 py-2.5 text-sm font-bold text-white shadow-[0_18px_40px_rgba(232,138,30,0.25)] transition hover:bg-stea-primary-hover sm:min-h-12 sm:px-6 sm:py-3"
            >
              {locale==='zh-CN'?'查找我的套餐':'Find my VPN'}
              <ArrowRight size={16} />
            </a>

            <Link
              href="/pricing/?browse=1"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/15 bg-white/[0.045] px-4 py-2.5 text-sm font-bold text-white transition hover:border-white/28 hover:bg-white/[0.08] sm:min-h-12 sm:px-6 sm:py-3"
            >
              {t.hero.ctaViewPlansPlain}
            </Link>
          </div>
        </div>

        {/* Location chips column */}
        <div className="relative z-20 flex items-center justify-center lg:justify-self-center">
          <div className="grid w-full max-w-[360px] grid-cols-3 gap-1.5 sm:max-w-none sm:grid-cols-5 sm:gap-2 lg:w-[142px] lg:grid-cols-1 lg:space-y-0">
            {countries.map((location, index) => {
              const isActive = activeCountry === index;
              return (
                <motion.div
                  key={location.name}
                  animate={{
                    opacity: isActive ? 1 : 0.42,
                    x: isActive ? 0 : -4,
                  }}
                  transition={{ duration: reducedMotion ? 0 : 0.35 }}
                  className={`stea-hero-location-chip flex min-w-0 items-center gap-1.5 rounded-lg border-l px-2 py-1.5 text-[11px] font-semibold min-[375px]:gap-2 min-[375px]:px-2.5 min-[375px]:text-xs sm:rounded-none sm:px-3 sm:py-2 sm:text-sm ${
                    isActive
                      ? 'border-stea-primary bg-white/[0.055] text-white sm:bg-transparent'
                      : 'border-white/10 text-white/55'
                  }`}
                >
                  <span className="shrink-0" aria-hidden>{location.flag}</span>
                  <span className="min-w-0 truncate lg:overflow-visible">{location.name}</span>
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* Globe + services stack. Decorative → pointer events disabled. */}
        <div className="relative z-0 mx-auto flex w-full max-w-[620px] flex-col items-center justify-center lg:max-w-none pointer-events-none select-none stea-earth-frame">
          {/* STEA_MOBILE_HERO_EAGER_ASSETS */}
          {/* Mobile: shrink globe aggressively so it sits BELOW copy & chips,
              never overlapping the headline or CTA area. */}
          <motion.img
            src="/earth-optimized.png"
            alt="STEA VPN global access globe"
            loading="eager"
            fetchPriority="high"
            decoding="async"
            aria-hidden="true"
            className="pointer-events-none select-none relative h-auto max-w-none
              w-[170px]
              min-[340px]:w-[195px]
              min-[375px]:w-[220px]
              min-[390px]:w-[252px]
              min-[430px]:w-[260px]
              sm:w-[360px]
              md:w-[440px]
              lg:w-[520px]
              xl:w-[560px]
              object-contain
              opacity-[0.92]
              max-[430px]:mt-2
              max-[430px]:opacity-[0.98] stea-earth-no-crop"
            animate={earthFloat}
            transition={{
              duration: 7,
              ease: 'easeInOut',
              repeat: reducedMotion || !visible ? 0 : Infinity,
            }}
          />
          {/* The original transparent artwork stays unchanged. Only near-white
              wordmark ink in the upper row is adapted for the light theme;
              saturated brand colors and the lower-row icons are preserved. */}
          <svg width="0" height="0" aria-hidden="true" className="absolute pointer-events-none">
            <defs>
              <filter id="stea-light-logo-ink" x="0" y="0" width="1" height="1" primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
                <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .2126 .7152 .0722 0 0" result="luminance"/>
                <feComponentTransfer in="luminance" result="nearWhite">
                  <feFuncA type="discrete" tableValues="0 0 0 0 0 0 0 0 1 1"/>
                </feComponentTransfer>
                <feComposite in="nearWhite" in2="SourceAlpha" operator="in" result="whiteInk"/>
                <feFlood x="0" y="0" width="1" height=".46" floodColor="#242124" result="upperInk"/>
                <feComposite in="upperInk" in2="whiteInk" operator="in" result="darkInk"/>
                <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="darkInk"/></feMerge>
              </filter>
            </defs>
          </svg>
          <img
            src="/social-optimized.png"
            alt="Illustrative social and streaming app icons"
            loading="eager"
            fetchPriority="high"
            decoding="async"
            aria-hidden="true"
            className="stea-hero-app-icons pointer-events-none select-none mt-0 h-auto w-[min(92vw,360px)] object-contain sm:mt-3 sm:w-[520px] sm:max-w-[520px] lg:mt-4 lg:w-[560px] lg:max-w-[600px] xl:w-[600px]"
          />
          <p className="mt-2 max-w-[340px] text-center text-[10px] leading-4 text-white/60 sm:max-w-[450px]">{locale==='zh-CN'?'图标仅为应用示例，不代表合作关系或保证访问。':'App icons are illustrative; no affiliation or access guarantee.'}</p>
        </div>
      </div>
    </section>
  );
}
