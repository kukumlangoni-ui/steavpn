'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  Globe,
  Gauge,
  Infinity as InfinityIcon,
  Zap,
  Wifi,
  MapPin,
  Sparkles,
} from 'lucide-react';
import { homeVariants, type SectionId } from '@/lib/animations';
import { useTranslation } from '@/lib/i18n/I18nProvider';

interface Props {
  navigate?: (s: SectionId) => void;
}

/* ---------------- Small helpers ---------------- */

function useCountUp(target: number, durationMs = 1400, start = false) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    if (!start) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(Math.round(target * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs, start]);
  return val;
}

/* ---------------- Hero slideshow ---------------- */
// CRITICAL: Use ONLY the user's actual generated images (no placeholder images).
// 5 generated JPGs, all exactly 1376x768 — displayed unmodified with
// object-contain and unoptimized to preserve full original quality.

const SLIDE_INTERVAL_MS = 4500;
const CROSSFADE_S = 0.9;

const slides = [
  {
    src: '/images/hero/slide-1.jpg',
    alt: 'Secure remote workspace protected by STEA VPN',
    badgeLabel: 'PROTECTED',
    badgeAccent: 'connected',
    width: 1376,
    height: 768,
  },
  {
    src: '/images/hero/slide-2.jpg',
    alt: 'Global VPN network shield and secure access',
    badgeLabel: 'GLOBAL REGIONS',
    badgeAccent: 'primary',
    width: 1376,
    height: 768,
  },
  {
    src: '/images/hero/slide-3.jpg',
    alt: 'Mobile VPN protection on every device',
    badgeLabel: 'MULTI-DEVICE PLANS',
    badgeAccent: 'warning',
    width: 1376,
    height: 768,
  },
  {
    src: '/images/hero/slide-4.jpg',
    alt: 'Encrypted cloud connection and privacy shield',
    badgeLabel: 'AES-256',
    badgeAccent: 'secure',
    width: 1376,
    height: 768,
  },
  {
    src: '/images/hero/slide-5.jpg',
    alt: 'Verified digital identity and secure profile',
    badgeLabel: '4K READY',
    badgeAccent: 'primary',
    width: 1376,
    height: 768,
  },
];

function ImageSlideshow() {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  // auto-rotate every 4.5s, pause when user hovers or taps
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!pausedRef.current) setI((prev) => (prev + 1) % slides.length);
    }, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, []);

  const goTo = (n: number) => setI(n);

  const active = slides[i];
  const badgeColor =
    active.badgeAccent === 'connected'
      ? 'text-stea-connected'
      : active.badgeAccent === 'secure'
        ? 'text-stea-secure'
        : active.badgeAccent === 'warning'
          ? 'text-stea-warning'
          : 'text-stea-primary';
  const badgeBg =
    active.badgeAccent === 'connected'
      ? 'bg-stea-connected/10 border-stea-connected/25'
      : active.badgeAccent === 'secure'
        ? 'bg-stea-secure/10 border-stea-secure/25'
        : active.badgeAccent === 'warning'
          ? 'bg-stea-warning/10 border-stea-warning/25'
          : 'bg-stea-primary/10 border-stea-primary/25';

  return (
    <div
      className="relative w-full"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => window.setTimeout(() => setPaused(false), 1500)}
    >
      {/* Orange glow behind image */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-6 sm:-inset-8 rounded-[3rem] bg-stea-primary/10 blur-3xl opacity-80 scale-110"
      />

      {/* Image frame — 16:9 container; object-contain keeps every image fully visible */}
      <div className="relative w-full aspect-video rounded-3xl overflow-hidden shadow-stea-xl border border-stea-border ring-1 ring-stea-primary/15 bg-stea-bg-secondary">
        <AnimatePresence mode="sync">
          <motion.div
            key={i}
            initial={{ opacity: 0, scale: 1.04 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: CROSSFADE_S, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-0 flex items-center justify-center p-1.5 sm:p-3"
          >
            <Image
              src={active.src}
              alt={active.alt}
              width={active.width}
              height={active.height}
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 80vw, 50vw"
              className="max-w-full max-h-full w-auto h-auto object-contain rounded-2xl crisp-image shadow-stea-md"
              priority
              unoptimized
            />
          </motion.div>
        </AnimatePresence>

        {/* Soft top/bottom gradient for badge readability */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(250,250,250,0.35) 0%, transparent 18%, transparent 75%, rgba(250,250,250,0.35) 100%)',
          }}
        />

        {/* Top-left status badge (dynamic per slide) */}
        <motion.div
          key={`badge-${i}`}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.12 }}
          className={`absolute top-3 sm:top-5 left-3 sm:left-5 inline-flex items-center gap-2 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl backdrop-blur-md bg-white/92 border shadow-stea-sm ${badgeBg}`}
        >
          <span className="relative flex w-2.5 h-2.5 flex-shrink-0">
            <span
              className={`absolute inline-flex w-full h-full rounded-full bg-current opacity-60 animate-ping-dot ${badgeColor}`}
            />
            <span
              className={`relative inline-flex w-2.5 h-2.5 rounded-full bg-current ${badgeColor}`}
            />
          </span>
          <span
            className={`text-[10.5px] sm:text-[11.5px] font-extrabold tracking-[0.12em] uppercase leading-none ${badgeColor}`}
          >
            {active.badgeLabel}
          </span>
        </motion.div>

      </div>

      {/* Dot indicators */}
      <div className="absolute -bottom-2 sm:bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/80 backdrop-blur border border-stea-border-subtle shadow-stea-sm">
        {slides.map((_, n) => (
          <button
            key={n}
            type="button"
            aria-label={`Go to slide ${n + 1}`}
            onClick={() => goTo(n)}
            className={`relative rounded-full transition-all duration-300 ${
              n === i
                ? 'bg-stea-primary w-7 h-2.5 shadow-[0_0_0_3px_rgba(232,138,30,0.12)]'
                : 'bg-stea-border w-2.5 h-2.5 hover:bg-stea-text-light'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

/* ---------------- Hero section ---------------- */

const rotatingLocations = ['China', 'Dubai', 'Japan', 'Europe', 'Anywhere'];

function RotatingLocationWord() {
  return (
    <span className="hero-location-rotator" aria-label={rotatingLocations.join(', ')}>
      {rotatingLocations.map((location, index) => (
        <span
          key={location}
          className="hero-location-word stea-hero-location-gradient"
          style={{ animationDelay: `${index * 2.2}s` }}
          aria-hidden="true"
        >
          {location}
        </span>
      ))}
    </span>
  );
}

function FloatingNodes() {
  // Deterministic network nodes scattered above hero foreground
  const nodes = useMemo(() => {
    const arr: { left: number; top: number; size: number; delay: number; dur: number }[] = [];
    let seed = 1776;
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
    for (let n = 0; n < 30; n++)
      arr.push({
        left: rand() * 100,
        top: rand() * 100,
        size: 2 + Math.floor(rand() * 4),
        delay: rand() * 4,
        dur: 6 + rand() * 6,
      });
    return arr;
  }, []);

  const lines: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      const dx = a.left - b.left;
      const dy = a.top - b.top;
      if (dx * dx + dy * dy < 70) {
        lines.push({ x1: a.left, y1: a.top, x2: b.left, y2: b.top });
      }
    }
  }

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg className="absolute inset-0 w-full h-full opacity-50" preserveAspectRatio="none" viewBox="0 0 100 100">
        {lines.map((l, idx) => (
          <line
            key={idx}
            x1={l.x1}
            y1={l.y1}
            x2={l.x2}
            y2={l.y2}
            stroke="rgba(232,138,30,0.18)"
            strokeWidth={0.08}
            strokeDasharray="0.6 0.8"
          />
        ))}
      </svg>
      {nodes.map((n, idx) => (
        <motion.span
          key={idx}
          className="absolute rounded-full bg-stea-primary/40"
          style={{
            left: `${n.left}%`,
            top: `${n.top}%`,
            width: n.size,
            height: n.size,
          }}
          animate={{
            x: [0, -14, 6, 10, -4, 0],
            y: [0, 10, -8, 4, 12, 0],
            opacity: [0.28, 0.55, 0.35, 0.6, 0.3, 0.28],
          }}
          transition={{
            duration: n.dur,
            delay: n.delay,
            ease: 'linear',
            repeat: Infinity,
            repeatType: 'loop',
          }}
        />
      ))}
    </div>
  );
}

export default function HomeSection(_props: Props) {
  const { t } = useTranslation();
  const [startCount, setStartCount] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setStartCount(true), 500);
    return () => window.clearTimeout(timer);
  }, []);

  const serversCount = useCountUp(12, 1400, startCount);

  const stats = [
    {
      icon: Globe,
      value: '12+',
      countTo: 12,
      suffix: '',
      label: t.hero.statsServers,
      accent: 'stea-connected',
    },
    {
      icon: InfinityIcon,
      value: '∞',
      countTo: 0,
      suffix: '',
      label: t.hero.statsDevices,
      accent: 'stea-primary',
    },
    {
      icon: Zap,
      value: '∞',
      countTo: 0,
      suffix: '',
      label: t.hero.statsSpeed,
      accent: 'stea-secure',
    },
  ];

  return (
    <>
      <motion.section
      id="home"
      variants={homeVariants}
      initial="initial"
      whileInView="animate"
      viewport={{ once: true }}
      className="stea-vpn-dark-hero relative w-full flex items-center overflow-hidden lg:min-h-[calc(100svh-64px)]"
    >
      {/* Animated gradient mesh background */}
      <div aria-hidden className="pointer-events-none absolute inset-0 stea-gradient-mesh" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(900px 560px at 12% 8%, rgba(232,138,30,0.10) 0%, transparent 55%), radial-gradient(700px 520px at 95% 100%, rgba(59,130,246,0.08) 0%, transparent 55%), radial-gradient(600px 420px at 55% 40%, rgba(99,102,241,0.05) 0%, transparent 60%)',
        }}
      />

      <FloatingNodes />

      <div className="relative w-full pt-4 sm:pt-5 lg:pt-10 pb-6 sm:pb-8 lg:pb-9 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-2 lg:gap-12 items-center">
            {/* LEFT: Text / stats / CTAs */}
            <motion.div
              initial={{ opacity: 0, y: 26 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="contents lg:relative lg:z-10 lg:block"
            >
              {/* Top "PROTECTED" pill */}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45 }}
                className="order-1 justify-self-start inline-flex items-center gap-2 glass-card px-3 py-1.5 rounded-full border-stea-border-subtle mb-0 lg:mb-4 shadow-stea-sm"
              >
                <span className="relative flex w-2 h-2 flex-shrink-0">
                  <span className="absolute inline-flex w-full h-full rounded-full bg-stea-connected opacity-70 animate-ping-dot" />
                  <span className="relative inline-flex w-2 h-2 rounded-full bg-stea-connected" />
                </span>
                <span className="text-[11.5px] font-extrabold tracking-[0.16em] uppercase text-stea-connected leading-none">
                  {t.hero.badge}
                </span>
                <span className="w-px h-3 bg-stea-border-subtle mx-0.5" />
                <span className="text-[11.5px] font-bold tracking-wider uppercase text-stea-text-secondary leading-none">
                  {t.hero.badgeEncryption}
                </span>
              </motion.div>

              {/* Headline */}
              <motion.h1
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                className="order-2 text-[42px] min-[390px]:text-[48px] sm:text-6xl lg:text-[84px] xl:text-[96px] font-extrabold leading-[0.9] tracking-tight mb-0 lg:mb-4 text-stea-text-primary"
              >
                The VPN built for
                <br />
                <RotatingLocationWord />
              </motion.h1>

              {/* Subtitle */}
              <motion.p
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.25 }}
                className="order-3 text-[14px] sm:text-[15.5px] md:text-[17px] text-stea-text-secondary leading-relaxed max-w-xl mb-0 lg:mb-5 line-clamp-3 sm:line-clamp-none"
              >
                {t.hero.subtitle}
              </motion.p>

              {/* 3 Stat cards */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.35 }}
                className="order-6 grid grid-cols-3 gap-2 md:gap-3 mb-0 lg:mb-5"
              >
                {stats.map((s) => {
                  const Icon = s.icon;
                  const display =
                    s.countTo > 0 && startCount ? (
                      <>
                        {serversCount}
                        {s.value === '12+' ? '+' : s.suffix}
                      </>
                    ) : (
                      s.value
                    );
                  return (
                    <div
                      key={s.label}
                      className="glass-card rounded-xl md:rounded-2xl px-2.5 py-2.5 md:px-4 md:py-4 border-stea-border-subtle shadow-stea-sm hover:shadow-stea-md hover:-translate-y-0.5 transition-all duration-300 min-w-0"
                    >
                      <div
                        className={`w-7 h-7 md:w-10 md:h-10 rounded-lg md:rounded-xl bg-${s.accent}/10 text-${s.accent} flex items-center justify-center mb-1.5 md:mb-2.5`}
                      >
                        <Icon size={16} strokeWidth={2} />
                      </div>
                      <div className="text-[15px] md:text-[22px] font-extrabold tracking-tight text-stea-text-primary leading-none mb-1 tabular-nums truncate">
                        {display}
                      </div>
                      <div className="text-[9.5px] sm:text-[10.5px] md:text-[12px] text-stea-text-secondary leading-tight line-clamp-2">
                        {s.label}
                      </div>
                    </div>
                  );
                })}
              </motion.div>

              {/* CTAs */}
              <motion.div
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.5, delay: 0.5 }}
                className="order-5 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 md:gap-3 mb-0 lg:mb-5"
              >
                <Link
                  href="/pricing"
                  className="btn-stea min-h-11 md:h-14 px-3 sm:px-6 md:px-8 rounded-stea-lg stea-primary-gradient text-white text-[13px] md:text-[15px] font-semibold shadow-stea-md hover:shadow-stea-lg hover:shadow-stea-glow text-center"
                >
                  {t.hero.ctaPrimary}
                  <ArrowRight size={15} />
                </Link>
                <Link
                  href="/trial"
                  className="btn-stea min-h-11 md:h-14 px-3 sm:px-5 md:px-7 rounded-stea-lg border border-white/[0.12] bg-white/[0.055] text-white hover:border-stea-primary/50 hover:bg-white/[0.09] text-[13px] md:text-[15px] font-semibold shadow-[0_12px_30px_rgba(0,0,0,0.18)] backdrop-blur-md text-center"
                >
                  {t.trial.cta}
                </Link>

              </motion.div>

              {/* Trust strip */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.5, delay: 0.65 }}
                className="order-7 flex flex-wrap items-center gap-1.5 text-[10px] sm:text-[11px] md:text-[13px]"
              >
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/70 backdrop-blur border border-stea-border-subtle text-stea-text-secondary font-medium">
                  <Sparkles size={12} className="text-stea-primary flex-shrink-0" />
                  {t.hero.trustUsers}
                </span>
                <span className="text-stea-text-light/80 hidden sm:inline">·</span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/70 backdrop-blur border border-stea-border-subtle text-stea-text-secondary font-medium">
                  <Gauge size={12} className="text-stea-connected flex-shrink-0" />
                  {t.hero.trustUptime}
                </span>
                <span className="text-stea-text-light/80 hidden sm:inline">·</span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/70 backdrop-blur border border-stea-border-subtle text-stea-text-secondary font-medium">
                  <Wifi size={12} className="text-stea-secure flex-shrink-0" />
                  {t.hero.trustLogs}
                </span>
              </motion.div>
            </motion.div>

            {/* RIGHT: Slideshow */}
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{
                duration: 0.75,
                delay: 0.2,
                ease: [0.22, 1, 0.36, 1],
              }}
                className="order-4 relative z-10 my-1 lg:my-0"
            >
              <div className="relative w-full">
                <ImageSlideshow />
              </div>
            </motion.div>
          </div>
        </div>
      </div>

      {/* Floating ConnectionStatus glass card — bottom right */}
      <motion.div
        initial={{ opacity: 0, y: 40, x: 20 }}
        animate={{ opacity: 1, y: 0, x: 0 }}
        transition={{
          duration: 0.6,
          delay: 1.0,
          ease: [0.22, 1, 0.36, 1],
        }}
        className="hidden md:block absolute bottom-8 md:bottom-12 lg:bottom-16 right-4 sm:right-6 lg:right-10 z-10 w-[290px]"
      >
        <div className="glass-card rounded-2xl p-3.5 border-stea-border-subtle shadow-stea-lg">
          <div className="flex items-center gap-3">
            <span className="relative flex w-3 h-3 flex-shrink-0">
              <span className="absolute inline-flex w-full h-full rounded-full bg-stea-connected opacity-60 animate-ping-slow" />
              <span className="relative inline-flex w-3 h-3 rounded-full bg-stea-connected" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-[13px] font-extrabold text-stea-connected leading-none">
                  {t.hero.connected}
                </span>
                <span className="text-[20px] leading-none" aria-hidden>
                  🇸🇬
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11.5px] text-stea-text-secondary">
                <MapPin size={11} className="flex-shrink-0" />
                <span className="truncate font-semibold">{t.download.singaporeCentral}</span>
                <span className="mx-0.5 w-px h-2.5 bg-stea-border inline-block" />
                <span className="font-bold text-stea-connected">{t.download.noLogs}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-stea-border-subtle">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-stea-text-primary">AES-256</span>
            </div>
            <div className="flex items-center gap-1.5 justify-end">
              <span className="text-[11px] font-bold text-stea-text-primary">{t.download.unlimited}</span>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Bottom gradient fade */}
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-14 md:h-16 bg-gradient-to-b from-transparent to-stea-bg-primary/60" />
    </motion.section>

    </>
  );
}
