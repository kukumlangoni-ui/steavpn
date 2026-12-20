'use client';

import { motion, useReducedMotion } from 'framer-motion';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  Smartphone,
  Laptop,
  Shield,
  Wifi,
  Signal,
  Lock,
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { localizeGuideText } from '@/lib/i18n/guideChinese';
import Flag from '@/components/Flag';

export default function DownloadBanner() {
  const { t, locale } = useTranslation();
  const shouldReduceMotion = useReducedMotion();
  const [hasMounted, setHasMounted] = useState(false);
  const [inView, setInView] = useState(false);
  const sectionRef = useRef<HTMLDivElement>(null);
  const showReveal = !hasMounted || inView || shouldReduceMotion;

  useEffect(() => {
    setHasMounted(true);

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setInView(true);
      return;
    }

    const section = sectionRef.current;
    if (!section) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;

        setInView(true);
        observer.disconnect();
      },
      { threshold: 0.18 }
    );

    observer.observe(section);

    return () => observer.disconnect();
  }, []);

  return (
    // STEA_PHONE_SPLIT_SCROLL_REVEAL
    <section
      ref={sectionRef}
      className="STEA_RESTORED_PHONE_CTA STEA_PHONE_SPLIT_SCROLL_REVEAL relative w-full overflow-hidden overflow-x-clip bg-[#070914] border-y border-white/[0.07] text-white"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(700px 500px at 14% 45%, rgba(59,130,246,0.08), transparent 68%), radial-gradient(760px 520px at 88% 30%, rgba(232,138,30,0.12), transparent 65%), linear-gradient(rgba(255,255,255,0.018) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.018) 1px, transparent 1px)',
          backgroundSize: 'auto, auto, 40px 40px, 40px 40px',
        }}
      />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-7 lg:gap-16 items-center">
          {/* LEFT: App mockup */}
          <div
            className={`relative flex justify-center order-2 lg:order-1 transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              showReveal
                ? 'opacity-100 translate-x-0 scale-100'
                : 'opacity-0 -translate-x-6 lg:-translate-x-20 scale-[0.97]'
            }`}
          >
            {/* Phone frame */}
            <motion.div
              animate={shouldReduceMotion || !inView ? undefined : { y: [0, -3, 0] }}
              transition={{ duration: 7, ease: 'easeInOut', repeat: Infinity }}
              className="relative w-[210px] sm:w-[250px] lg:w-[290px] h-[420px] sm:h-[500px] lg:h-[580px] bg-stea-text-primary rounded-[34px] lg:rounded-[40px] p-2.5 lg:p-3 shadow-stea-xl border-[5px] lg:border-[6px] border-stea-border/40"
            >
              {/* Screen */}
              <div className="w-full h-full bg-stea-bg-white rounded-[30px] overflow-hidden relative">
                {/* Status bar */}
                <div className="flex items-center justify-between px-5 pt-3 pb-2">
                  <span className="text-[10px] font-semibold text-stea-text-primary">9:41</span>
                  <div className="flex items-center gap-1">
                    <Signal size={12} className="text-stea-text-secondary" />
                    <Wifi size={12} className="text-stea-text-secondary" />
                    <div className="w-5 h-2.5 rounded-[3px] bg-stea-text-secondary" />
                  </div>
                </div>

                {/* App header */}
                <div className="flex items-center gap-2.5 px-4 pt-1">
                  <div className="w-9 h-9 rounded-xl bg-stea-primary/10 flex items-center justify-center overflow-hidden">
                    <Image
                      src="/steavpnlogo-ui.png"
                      alt="STEA VPN"
                      width={28}
                      height={28}
                      className="object-contain"
                    />
                  </div>
                  <span className="text-sm font-bold text-stea-text-primary">STEA VPN</span>
                </div>

                {/* Connection status card */}
                <div className="mx-4 mt-4 p-3.5 rounded-2xl bg-stea-connected/8 border border-stea-connected/20">
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-2.5 w-2.5">
                      {inView && (
                        <span className="motion-reduce:hidden animate-ping-slow absolute inline-flex h-full w-full rounded-full bg-stea-connected opacity-60" />
                      )}
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-stea-connected" />
                    </span>
                    <span className="text-xs font-bold tracking-wide text-stea-connected">
                      CONNECTED
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-2.5 text-[11px] text-stea-text-secondary">
                    <span>WireGuard · STEA</span>
                    <span className="font-semibold text-stea-connected">Privacy-protected</span>
                  </div>
                </div>

                {/* Server list */}
                <div className="mx-4 mt-3 space-y-2">
                  {[
                    { city: 'Singapore', code: 'SG', active: false },
                    { city: 'Tokyo', code: 'JP', active: false },
                    { city: 'Hong Kong', code: 'HK', active: true },
                    { city: 'New York', code: 'US', active: false },
                  ].map((s, index) => (
                    <motion.div
                      key={s.city}
                      animate={
                        shouldReduceMotion || !inView || !s.active
                          ? undefined
                          : {
                              x: [0, 2, 0],
                              boxShadow: [
                                '0 0 0 rgba(232,138,30,0)',
                                '0 0 18px rgba(232,138,30,0.16)',
                                '0 0 0 rgba(232,138,30,0)',
                              ],
                            }
                      }
                      transition={{ duration: 3.8, delay: index * 0.18, ease: 'easeInOut', repeat: Infinity }}
                      className={`flex items-center justify-between p-2.5 rounded-xl text-xs ${
                        s.active
                          ? 'bg-stea-primary/10 border border-stea-primary/20'
                          : 'bg-stea-bg-secondary'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Flag code={s.code} className="h-4 w-4" />
                        <span
                          className={`${
                            s.active ? 'font-semibold text-stea-text-primary' : 'text-stea-text-secondary'
                          }`}
                        >
                          {s.city}
                        </span>
                      </div>
                      <span
                        className={`font-medium ${
                          s.active ? 'text-stea-primary' : 'text-stea-text-light'
                        }`}
                      >
                        {s.code}
                      </span>
                    </motion.div>
                  ))}
                </div>

                {/* Quick stats */}
                <div className="absolute bottom-0 left-0 right-0 px-4 py-3 bg-stea-bg-secondary/80 backdrop-blur border-t border-stea-border-subtle">
                  <div className="flex items-center justify-between text-[10px] text-stea-text-secondary">
                    <span className="flex items-center gap-1">
                      <Lock size={9} />
                      AES-256
                    </span>
                    <span>Secure</span>
                    <span>WireGuard</span>
                  </div>
                </div>
              </div>
            </motion.div>

            {/* Floating badges */}
            <div
              className={`absolute -right-2 sm:right-0 top-8 bg-stea-primary text-white text-[10px] font-bold px-3 py-1.5 rounded-full shadow-stea-md transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                showReveal ? 'opacity-100 scale-100 delay-[280ms]' : 'opacity-0 scale-[0.86]'
              }`}
            >
              STEA
            </div>
            <div
              className={`absolute -left-2 sm:left-0 bottom-24 bg-[#171927]/90 border border-white/10 text-white/80 text-[10px] font-semibold px-3 py-1.5 rounded-full shadow-xl backdrop-blur-xl transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                showReveal ? 'opacity-100 scale-100 delay-[420ms]' : 'opacity-0 scale-[0.86]'
              }`}
            >
              {localizeGuideText('WireGuard Ready', locale)}
            </div>
          </div>

          {/* RIGHT: Content */}
          <div
            className={`order-1 lg:order-2 space-y-4 md:space-y-6 transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              showReveal
                ? 'opacity-100 translate-x-0 delay-[120ms]'
                : 'opacity-0 translate-x-6 lg:translate-x-20'
            }`}
          >
            {/* Badge */}
            <div className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 border border-stea-primary/25 bg-stea-primary/10 backdrop-blur-xl">
              <Smartphone size={14} className="text-stea-primary" />
              <span className="text-xs font-semibold text-stea-primary">{localizeGuideText('STEA VPN SETUP', locale)}</span>
            </div>

            {/* Headline */}
            <h2 className="text-2xl sm:text-3xl lg:text-[42px] font-bold text-white leading-[1.12] tracking-tight">
              {localizeGuideText('Set up STEA VPN', locale)}
              <br />
              <span className="text-stea-primary">{localizeGuideText('Secure access on your devices.', locale)}</span>
            </h2>

            {/* Description */}
            <p className="text-sm sm:text-base lg:text-lg text-white/58 max-w-md leading-relaxed">
              {localizeGuideText('Install the official WireGuard app, add your STEA VPN configuration, and connect in minutes.', locale)}
            </p>

            {/* Security signal */}
            <div className="flex flex-wrap gap-5">
              <div className="flex items-center gap-2">
                <Shield size={18} className="text-stea-connected" />
                <span className="text-sm font-semibold text-white">AES-256</span>
                <span className="text-sm text-white/48">· {localizeGuideText('Secure connection', locale)}</span>
              </div>
            </div>

            {/* Compatible-client setup entry points */}
            <div className="flex flex-wrap gap-3">
              <Link href="https://sites.stea.africa/"
                className="btn-stea flex items-center gap-3 px-5 py-3 rounded-xl border border-white/10 bg-white/[0.06] text-white hover:bg-white/[0.10] hover:border-stea-primary/35 transition-all duration-200 shadow-lg backdrop-blur-xl"
              >
                <Smartphone size={18} />
                  <div className="text-left">
                  <div className="text-[10px] opacity-70 leading-none">{localizeGuideText('Set up on', locale)}</div>
                  <div className="text-sm font-semibold leading-tight">iPhone</div>
                </div>
              </Link>
              <Link href="https://sites.stea.africa/"
                className="btn-stea flex items-center gap-3 px-5 py-3 rounded-xl border border-white/10 bg-white/[0.06] text-white hover:bg-white/[0.10] hover:border-stea-primary/35 transition-all duration-200 shadow-lg backdrop-blur-xl"
              >
                <Smartphone size={18} />
                <div className="text-left">
                  <div className="text-[10px] opacity-70 leading-none">{localizeGuideText('Set up on', locale)}</div>
                  <div className="text-sm font-semibold leading-tight">Android</div>
                </div>
              </Link>
              <Link href="https://sites.stea.africa/"
                className="btn-stea flex items-center gap-3 px-5 py-3 rounded-xl border border-white/10 bg-white/[0.06] text-white hover:bg-white/[0.10] hover:border-stea-primary/35 transition-all duration-200 shadow-lg backdrop-blur-xl"
              >
                <Laptop size={18} />
                <div className="text-left">
                  <div className="text-[10px] text-white/45 leading-none">{localizeGuideText('Set up on', locale)}</div>
                  <div className="text-sm font-semibold leading-tight">{localizeGuideText('Desktop', locale)}</div>
                </div>
              </Link>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <Link href="/pricing" className="inline-flex min-h-11 items-center rounded-xl bg-stea-primary px-5 py-2.5 text-sm font-bold text-white shadow-stea-sm hover:bg-stea-primary-hover">
                {localizeGuideText('Get STEA VPN', locale)}
              </Link>
              <Link href="/guide" className="inline-flex min-h-11 items-center rounded-xl border border-white/10 bg-white/[0.055] px-5 py-2.5 text-sm font-bold text-white hover:border-stea-primary/40 hover:bg-white/[0.09] hover:text-stea-primary">
                {localizeGuideText('Setup Guide', locale)}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
