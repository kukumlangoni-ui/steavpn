'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  RefreshCw,
} from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import SteaBrand from '@/components/stea/SteaBrand';
import { masterApiFetch } from '@/lib/masterApi';
import { formatMoney } from '@/lib/money';

type ConfirmState = 'checking' | 'processing' | 'success' | 'failed';

interface ReturnOrder {
  id?: number | string;
  order_number?: string;
  plan_name?: string;
  plan_code?: string;
  billing_period?: string;
  amount?: string | number;
  currency?: string;
  status?: string;
  payment_status?: string;
  max_devices_snapshot?: number | null;
}

function money(value?: string | number, currency?: string | null) {
  return formatMoney(Number(value || 0), String(currency || 'CNY').toUpperCase());
}

function cycleLabel(value?: string, t?: { pricing: { monthly: string; quarterly: string; yearly: string }; checkout: { subscription: string } }) {
  const normalized = String(value || '').toLowerCase();
  if (normalized === 'monthly') return t ? t.pricing.monthly : 'Monthly';
  if (normalized === 'quarterly') return t ? t.pricing.quarterly : 'Quarterly';
  if (normalized === 'yearly') return t ? t.pricing.yearly : 'Yearly';
  return value || (t ? t.checkout.subscription : 'Subscription');
}

/**
 * Tiny, elegant two-note success chime using the Web Audio API.
 * Two overlapping pure-tone notes with gentle envelopes:
 *   E5 (659.25 Hz) — quick, warm onset
 *   A5 (880.00 Hz) — slightly later release
 *
 * Total length ~320ms, peak gain 0.22.
 * Intentionally minimal, graceful failure (try/catch + autoplay ignore).
 * Respects reduceMotion: no hard-skip but keeps the chime short and quiet.
 */
function playSuccessChime(reduceMotion: boolean) {
  try {
    if (typeof window === 'undefined') return;
    const AC: typeof AudioContext | undefined =
      (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
        .AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;

    const ctx = new AC();

    // Close suspended contexts immediately after if they stall (autoplay guard).
    const maybeResume = ctx.resume ? Promise.resolve(ctx.resume()).catch(() => {}) : Promise.resolve();

    void maybeResume.then(() => {
      try {
        const now = ctx.currentTime;
        const master = ctx.createGain();
        master.gain.setValueAtTime(0.0001, now);
        master.connect(ctx.destination);

        const targetVol = reduceMotion ? 0.14 : 0.22;
        const note1 = 659.25; // E5
        const note2 = 880.0;  // A5
        const attack = 0.012;
        const hold   = 0.04;
        const release = reduceMotion ? 0.18 : 0.24;

        const notes: Array<[number, number, number]> = [
          [note1, now + 0.00, 0.160],
          [note2, now + 0.07, 0.320],
        ];

        master.gain.setValueAtTime(0.0001, now);
        master.gain.exponentialRampToValueAtTime(targetVol, now + attack);
        master.gain.setValueAtTime(targetVol, now + attack + hold);
        master.gain.exponentialRampToValueAtTime(
          0.0001,
          now + attack + hold + release + 0.16
        );

        for (const [freq, start, dur] of notes) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, start);
          g.gain.setValueAtTime(0.0001, start);
          g.gain.exponentialRampToValueAtTime(1.0, start + attack);
          g.gain.setValueAtTime(1.0, start + attack + hold);
          g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
          osc.connect(g).connect(master);
          osc.start(start);
          osc.stop(start + dur + 0.05);
        }

        // Clean up the AudioContext after it finishes.
        window.setTimeout(() => {
          try {
            void ctx.close();
          } catch {
            /* no-op */
          }
        }, 650);
      } catch {
        try {
          void ctx.close();
        } catch {
          /* no-op */
        }
      }
    });
  } catch {
    /* Graceful no-op: audio must never affect the page. */
  }
}

function StripeReturnInner() {
  const steaSuccessSoundPlayedRef = useRef(false);
  const { t } = useTranslation();

  const search = useSearchParams();
  const orderId = search?.get('order') || '';
  const reduceMotion = useReducedMotion();

  const [state, setState] = useState<ConfirmState>('checking');
  const [message, setMessage] = useState('');
  const [order, setOrder] = useState<ReturnOrder | null>(null);

  // Celebration run-once guards.
  const successCelebratedRef = useRef(false);
  const chimePlayedRef = useRef(false);
  const stopPollRef = useRef(false);

  useEffect(() => {
    if (!orderId) {
      setState('failed');
      setMessage(t.common.errorGeneric);
      return;
    }

    let stopped = false;
    let attempts = 0;
    let timer: number | undefined;
    stopPollRef.current = false;

    const poll = async () => {
      attempts += 1;

      try {
        const res = await masterApiFetch(
          `/api/orders/${encodeURIComponent(orderId)}`
        );

        const data = await res.json().catch(() => ({}));

        if (stopped || stopPollRef.current) return;

        if (!res.ok || !data?.order) {
          setState('failed');
          setMessage(data?.error || t.common.errorGeneric);
          return;
        }

        const currentOrder = data.order as ReturnOrder;
        const payment = data.payment;

        setOrder(currentOrder);

        if (
          currentOrder.status === 'approved' &&
          currentOrder.payment_status === 'verified'
        ) {
          setState('success');
          setMessage(t.checkout.confirmed);
          stopPollRef.current = true;
          return;
        }

        if (payment?.external_payment_status === 'requires_payment_method') {
          setState('failed');
          setMessage(t.checkout.failed + ' ' + t.checkout.tryAgain);
          stopPollRef.current = true;
          return;
        }

        if (payment?.external_payment_status === 'canceled') {
          setState('failed');
          setMessage(t.checkout.failed + ' ' + t.stripeReturn.retryPayment);
          stopPollRef.current = true;
          return;
        }

        setState('processing');
        setMessage(t.checkout.processing + ' ' + t.checkout.processingWait);

        if (attempts < 40) {
          timer = window.setTimeout(poll, attempts < 8 ? 1500 : 3000);
        }
      } catch {
        if (stopped || stopPollRef.current) return;

        setState('processing');
        setMessage(t.checkout.processing + ' ' + t.stripeReturn.processingWait);

        if (attempts < 40) {
          timer = window.setTimeout(poll, 3000);
        }
      }
    };

    void poll();

    return () => {
      stopped = true;

      if (timer) {
        window.clearTimeout(timer);
      }
    };
  }, [orderId]);


  const playSteaSuccessChime = () => {
    if (typeof window === 'undefined' || steaSuccessSoundPlayedRef.current) return;

    steaSuccessSoundPlayedRef.current = true;

    try {
      const AudioContextCtor =
        window.AudioContext ||
        (window as typeof window & {
          webkitAudioContext?: typeof AudioContext;
        }).webkitAudioContext;

      if (!AudioContextCtor) return;

      const ctx = new AudioContextCtor();
      const master = ctx.createGain();

      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + 0.015);
      master.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.62);
      master.connect(ctx.destination);

      const makeTone = (
        frequency: number,
        start: number,
        duration: number,
        volume: number
      ) => {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();

        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(frequency, ctx.currentTime + start);

        gain.gain.setValueAtTime(0.0001, ctx.currentTime + start);
        gain.gain.exponentialRampToValueAtTime(
          volume,
          ctx.currentTime + start + 0.018
        );
        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          ctx.currentTime + start + duration
        );

        oscillator.connect(gain);
        gain.connect(master);

        oscillator.start(ctx.currentTime + start);
        oscillator.stop(ctx.currentTime + start + duration + 0.03);
      };

      // Original STEA success signature:
      // bright first note + slightly higher confirming note.
      makeTone(659.25, 0.00, 0.30, 0.72); // E5
      makeTone(880.00, 0.16, 0.40, 0.88); // A5

      window.setTimeout(() => {
        void ctx.close().catch(() => {});
      }, 900);
    } catch {
      // Audio is optional. Never affect payment-success UX.
    }
  };

  useEffect(() => {
    if (state !== 'success') return;

    void Promise.resolve().then(() => {
      playSteaSuccessChime();
    });
  }, [state]);

  const success = state === 'success';
  const failed = state === 'failed';
  const processing = !success && !failed;

  // Trigger chime + set celebrated ref ONCE when we transition into success.
  useEffect(() => {
    if (!success) return;
    if (successCelebratedRef.current) return;
    successCelebratedRef.current = true;

    // Defer chime very slightly so animations start first.
    const t = window.setTimeout(() => {
      if (chimePlayedRef.current) return;
      chimePlayedRef.current = true;
      playSuccessChime(Boolean(reduceMotion));
    }, reduceMotion ? 0 : 120);

    return () => {
      window.clearTimeout(t);
    };
    // Intentionally fire only on the state-transition into success.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [success]);

  const retryHref =
    order?.plan_code && order?.billing_period
      ? `/checkout/${encodeURIComponent(order.plan_code)}?cycle=${encodeURIComponent(
          order.billing_period
        )}`
      : '/pricing';

  // 16 visible particles: 12 green + 2 orange sparks + 1 soft green + 1 soft white.
  // Deterministic static placements (no runtime random) for SSR/StrictMode stability.
  // Two shapes: 'dot' (round) and 'dash' (small glowing line with rotation).
  const particles = useMemo(() => {
    type Shape = 'dot' | 'dash';
    type P = {
      x: number;
      y: number;
      distance: number;
      size: number;
      dashLen?: number;
      color: string;
      glow: string;
      delay: number;
      duration: number;
      rotate: number;
      shape: Shape;
    };
    const green1 = '#34D399';
    const green2 = '#6EE7B7';
    const orange = '#F7941D';
    const soft = '#D1FAE5';
    const white = '#F5F5F7';

    const palette: Array<{ color: string; glow: string }> = [
      { color: green1, glow: 'rgba(52,211,153,0.9)' },
      { color: green2, glow: 'rgba(110,231,183,0.9)' },
      { color: green1, glow: 'rgba(52,211,153,0.9)' },
      { color: green2, glow: 'rgba(110,231,183,0.9)' },
      { color: green1, glow: 'rgba(52,211,153,0.9)' },
      { color: green2, glow: 'rgba(110,231,183,0.9)' },
      { color: green1, glow: 'rgba(52,211,153,0.9)' },
      { color: soft,   glow: 'rgba(209,250,229,0.85)' },
      { color: green1, glow: 'rgba(52,211,153,0.9)' },
      { color: green2, glow: 'rgba(110,231,183,0.9)' },
      { color: green1, glow: 'rgba(52,211,153,0.9)' },
      { color: orange, glow: 'rgba(247,148,29,0.95)' },
      { color: green2, glow: 'rgba(110,231,183,0.9)' },
      { color: orange, glow: 'rgba(247,148,29,0.95)' },
      { color: green1, glow: 'rgba(52,211,153,0.9)' },
      { color: white,  glow: 'rgba(245,245,247,0.85)' },
    ];

    // [angle 0..1, ring factor, size, dashLen or 0 for dot, delay]
    const placements: Array<[number, number, number, number, number]> = [
      [0.00, 1.00, 4, 12, 0.06], // dash right
      [0.06, 1.20, 5, 0,  0.12], // dot
      [0.12, 0.95, 3, 10, 0.18], // dash
      [0.19, 1.40, 6, 0,  0.22], // dot
      [0.25, 1.05, 4, 0,  0.14], // dot
      [0.32, 1.30, 3, 12, 0.26], // dash
      [0.38, 1.50, 5, 0,  0.30], // dot
      [0.44, 1.15, 4, 14, 0.10], // dash top-right
      [0.50, 1.45, 6, 0,  0.34], // dot
      [0.56, 1.10, 3, 12, 0.20], // dash
      [0.62, 1.40, 4, 0,  0.28], // dot
      [0.69, 1.25, 5, 0,  0.16], // dot (orange)
      [0.75, 1.00, 4, 10, 0.22], // dash
      [0.81, 1.35, 5, 0,  0.32], // dot (orange)
      [0.88, 1.15, 3, 0,  0.18], // dot
      [0.94, 1.05, 4, 11, 0.08], // dash bottom-right
    ];

    return placements.map<P>(([a, r, size, dashLen, delay], i) => {
      const angle = a * Math.PI * 2;
      const R = 48 + r * 16;
      const dist = 36 + r * 20 + (i % 3) * 6; // 36–75px
      return {
        x: 64 + Math.cos(angle) * R - size / 2,
        y: 64 + Math.sin(angle) * R - size / 2,
        distance: dist,
        size,
        dashLen: dashLen || undefined,
        color: palette[i].color,
        glow: palette[i].glow,
        delay,
        duration: 0.55 + (i % 5) * 0.09, // 550–900ms
        rotate: (i % 2 === 0 ? 1 : -1) * (12 + (i * 5) % 30),
        shape: dashLen > 0 ? 'dash' : 'dot',
      };
    });
  }, []);

  const staggerBase = reduceMotion ? 0 : 0.08; // 70–100ms

  return (
    <div className="min-h-screen bg-[#070914] text-white">
      <Header />

      <main className="stea-success-page px-3 sm:px-4 md:px-6">
        {/* Subtle background blooms: green center + faint STEA orange upper-right */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 22%, rgba(34,197,94,0.09), rgba(34,197,94,0) 42%), radial-gradient(circle at 82% 10%, rgba(247,148,29,0.07), rgba(247,148,29,0) 36%)',
          }}
        />

        <motion.div
          initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.30, ease: [0.22, 1, 0.36, 1] }}
          className="stea-success-shell mx-auto w-full overflow-hidden border border-white/10 bg-[#0B0E16] text-center shadow-[0_28px_90px_rgba(2,6,23,0.34)]"
        >
          {/* Card-internal subtle bloom to keep the icon visually centered */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 50% 30%, rgba(34,197,94,0.07), rgba(34,197,94,0) 45%), radial-gradient(circle at 100% 0%, rgba(247,148,29,0.07), rgba(247,148,29,0) 46%)',
            }}
          />

          <div className="relative">
            <div className="mx-auto mb-5 flex w-fit">
              <SteaBrand
                size={22}
                textPx={12}
                href={null}
              />
            </div>

            {success && (
              <div className="relative mx-auto mb-5 h-32 w-32">
                {/* A) BACK GLOW: large green radial, expand softly, peak ~500ms, settle */}
                {!reduceMotion && (
                  <motion.span
                    aria-hidden
                    initial={{ opacity: 0, scale: 0.7 }}
                    animate={{
                      opacity: [0, 1, 0.55],
                      scale:   [0.7, 1.08, 1.0],
                    }}
                    transition={{
                      duration: 1.1,
                      ease: [0.22, 1, 0.36, 1],
                      times: [0, 0.45, 1],
                    }}
                    className="pointer-events-none absolute left-1/2 top-1/2 h-[220px] w-[220px] -translate-x-1/2 -translate-y-1/2 rounded-full"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(34,197,94,0.42) 0%, rgba(34,197,94,0.14) 46%, rgba(34,197,94,0) 74%)',
                    }}
                  />
                )}

                {/* D) RIPPLE rings: two thin expanding circles, stagger 120ms */}
                {!reduceMotion && [0, 0.12].map((delay, idx) => (
                  <motion.span
                    key={`ripple-${idx}`}
                    aria-hidden
                    initial={{ opacity: 0, scale: 0.45 }}
                    animate={{
                      opacity: [0, 0.55, 0],
                      scale:   [0.45, 1.35 + idx * 0.08, 1.7 + idx * 0.1],
                    }}
                    transition={{
                      duration: 0.95,
                      delay,
                      ease: 'easeOut',
                    }}
                    className="pointer-events-none absolute inset-0 rounded-full border border-emerald-400/35"
                  />
                ))}

                {/* 16 visible particles (dots + dashes) */}
                {!reduceMotion && particles.map((p, i) => (
                  <motion.span
                    key={`particle-${i}`}
                    aria-hidden
                    initial={{ opacity: 0, scale: 0 }}
                    animate={{
                      opacity: [0, 1, 0],
                      scale:   [0, 1, 0],
                      x: Math.cos((i / particles.length) * Math.PI * 2) * p.distance,
                      y: Math.sin((i / particles.length) * Math.PI * 2) * p.distance,
                      rotate: p.rotate,
                    }}
                    transition={{
                      duration: p.duration,
                      delay: p.delay,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    style={
                      p.shape === 'dash'
                        ? {
                            position: 'absolute',
                            left: `${p.x - (p.dashLen ?? 0) / 2}px`,
                            top:  `${p.y - p.size / 2}px`,
                            width:  `${p.dashLen ?? 10}px`,
                            height: `${p.size}px`,
                            borderRadius: '9999px',
                            background: p.color,
                            transformOrigin: 'center center',
                            boxShadow: `0 0 ${p.size * 2.6}px ${p.glow}`,
                          }
                        : {
                            position: 'absolute',
                            left: `${p.x}px`,
                            top:  `${p.y}px`,
                            width:  `${p.size}px`,
                            height: `${p.size}px`,
                            borderRadius: '9999px',
                            background: p.color,
                            transformOrigin: 'center center',
                            boxShadow: `0 0 ${p.size * 2.4}px ${p.glow}`,
                          }
                    }
                  />
                ))}

                {/* B) SUCCESS RING: outer green ring, spring 0.55 -> 1.12 -> settle to 1 */}
                <motion.div
                  initial={reduceMotion ? { scale: 1, opacity: 1 } : { scale: 0.55, opacity: 0 }}
                  animate={
                    reduceMotion
                      ? { scale: 1, opacity: 1 }
                      : { scale: [0.55, 1.12, 1.0], opacity: [0, 1, 1] }
                  }
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : {
                          duration: 0.85,
                          ease: [0.22, 1, 0.36, 1],
                          times: [0, 0.52, 1],
                        }
                  }
                  className="absolute inset-0 rounded-full border-2 border-emerald-400/40"
                />

                {/* C) INNER CHECK: main green circle with spring scale, check draws in */}
                <motion.div
                  initial={
                    reduceMotion
                      ? { opacity: 1, scale: 1 }
                      : { opacity: 0, scale: 0.4 }
                  }
                  animate={
                    reduceMotion
                      ? { opacity: 1, scale: 1 }
                      : { opacity: [0, 1, 1], scale: [0.4, 1.08, 1.0] }
                  }
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : {
                          scale: {
                            type: 'spring',
                            stiffness: 260,
                            damping: 16,
                            mass: 0.95,
                          },
                          opacity: { duration: 0.22, ease: 'easeOut' },
                        }
                  }
                  className="absolute inset-2.5 flex items-center justify-center rounded-full border border-stea-connected/25 bg-stea-connected/14 text-stea-connected shadow-[0_0_68px_rgba(34,197,94,0.28)]"
                >
                  <motion.div
                    initial={reduceMotion ? { opacity: 1, pathLength: 1 } : { opacity: 0, pathLength: 0 }}
                    animate={{ opacity: 1, pathLength: 1 }}
                    transition={
                      reduceMotion
                        ? { duration: 0 }
                        : { duration: 0.5, delay: 0.16, ease: 'easeOut' }
                    }
                  >
                    <CheckCircle2 size={44} strokeWidth={2.4} />
                  </motion.div>
                </motion.div>
              </div>
            )}

            {processing && (
              <div className="relative mx-auto mb-5 h-20 w-20">
                <motion.div
                  animate={reduceMotion ? undefined : { rotate: 360 }}
                  transition={
                    reduceMotion
                      ? undefined
                      : { duration: 2.2, repeat: Infinity, ease: 'linear' }
                  }
                  className="absolute inset-0 rounded-full border border-white/[0.08] border-t-[#F7941D] border-r-[#F7941D]/40"
                />
                <div className="absolute inset-[10px] flex items-center justify-center rounded-full bg-[#F7941D]/[0.08] text-[#F7941D]">
                  <Clock size={26} strokeWidth={2} />
                </div>
              </div>
            )}

            {failed && (
              <div className="mx-auto mb-5 flex h-[72px] w-[72px] items-center justify-center rounded-[22px] border border-[#F7941D]/18 bg-[#F7941D]/[0.08] text-[#F7941D]">
                <RefreshCw size={28} strokeWidth={2} />
              </div>
            )}

            {/* 1. Eyebrow */}
            <motion.div
              initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.26, delay: reduceMotion ? 0 : staggerBase * 1, ease: 'easeOut' }}
              className={`text-[11px] font-extrabold uppercase tracking-[0.28em] ${
                success
                  ? 'text-stea-connected'
                  : failed
                    ? 'text-[#F7941D]'
                    : 'text-[#F7941D]'
              }`}
            >
              {success
                ? t.checkout.confirmed.toUpperCase()
                : failed
                  ? t.checkout.statusLabel.toUpperCase()
                  : t.checkout.confirming.toUpperCase()}
            </motion.div>

            {/* 2. H1 rises 8px and fades in; must remain BRIGHT white */}
            <motion.h1
              initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.30, delay: reduceMotion ? 0 : staggerBase * 2, ease: [0.22, 1, 0.36, 1] }}
              className="mt-3 text-[26px] font-bold tracking-tight text-white md:text-[32px]"
            >
              {success
                ? t.checkout.successLong
                : failed
                  ? t.checkout.needsAction
                  : t.checkout.confirming}
            </motion.h1>

            {/* 3. Thank-you / sub-copy */}
            <motion.p
              initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, delay: reduceMotion ? 0 : staggerBase * 3, ease: [0.22, 1, 0.36, 1] }}
              className="mx-auto mt-2 max-w-lg text-[13.5px] leading-6 text-white/54 md:text-[14.5px]"
            >
              {success
                ? t.checkout.stripeProcessingSecurely + ' ' + t.checkout.confirmed + '.'
                : message}
            </motion.p>

            {/* 4. Purchase summary card */}
            {success && order && (
              <motion.div
                initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.32, delay: reduceMotion ? 0 : staggerBase * 4, ease: [0.22, 1, 0.36, 1] }}
                className="mx-auto mt-5 max-w-[500px] rounded-[20px] border border-white/[0.10] bg-[#0D1019] p-4 text-left sm:p-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-[16px] font-bold leading-tight text-white">
                      {order.plan_name || 'STEA VPN'}
                    </div>

                    <div className="mt-1 text-[13px] text-white/50">
                      {cycleLabel(order.billing_period, t)} billing
                      {Number(order.max_devices_snapshot || 0) > 0
                        ? ` ${t.checkout.billingSep} ${order.max_devices_snapshot} ${
                            Number(order.max_devices_snapshot) > 1 ? t.checkout.devicePlural : t.checkout.deviceSingle
                          }`
                        : ''}
                    </div>
                  </div>

                  <div className="flex-shrink-0 text-[24px] font-bold leading-none text-white">
                    {money(order.amount, order.currency)}
                  </div>
                </div>

                <div className="my-4 h-px bg-white/10" />

                <div className="space-y-2 text-[13px] text-white/60">
                  <span className="flex items-center gap-2">
                    <Check size={13.5} className="text-stea-connected flex-shrink-0" strokeWidth={2.7} />
                    {t.checkout.confirmed}
                  </span>

                  <span className="flex items-center gap-2">
                    <Check size={13.5} className="text-stea-connected flex-shrink-0" strokeWidth={2.7} />
                    {t.checkout.instantActivation}
                  </span>

                  <span className="flex items-center gap-2">
                    <Check size={13.5} className="text-stea-connected flex-shrink-0" strokeWidth={2.7} />
                    {t.checkout.secureCheckout}
                  </span>
                </div>
              </motion.div>
            )}

            {processing && (
              <div className="mx-auto mt-5 max-w-[500px] rounded-[16px] border border-white/[0.08] bg-white/[0.022] p-3.5 text-left sm:p-4">
                <p className="text-[12.5px] leading-5 text-white/48">
                  {t.stripeReturn.processingWait}
                </p>
              </div>
            )}

            {/* 5. CTA buttons */}
            <motion.div
              initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.30, delay: reduceMotion ? 0 : staggerBase * 5, ease: [0.22, 1, 0.36, 1] }}
              className="mt-6 grid gap-3 sm:grid-cols-2"
            >
              {success ? (
                <>
                  <Link
                    href="/dashboard"
                    className="group inline-flex h-12 min-h-[48px] items-center justify-center gap-2 rounded-[15px] bg-gradient-to-r from-[#F7941D] to-[#F06B0D] px-5 text-[14px] font-semibold text-white shadow-[0_16px_40px_rgba(247,148,29,0.20)] transition hover:-translate-y-[1.5px] hover:shadow-[0_22px_54px_rgba(247,148,29,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7941D]/60 motion-reduce:transform-none"
                  >
                    {t.stripeReturn.goDashboard}
                    <ArrowRight
                      size={15}
                      className="transition-transform duration-200 group-hover:translate-x-[3px] motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
                    />
                  </Link>

                  <Link
                    href={`/dashboard/order?id=${encodeURIComponent(orderId)}`}
                    className="inline-flex h-12 min-h-[48px] items-center justify-center rounded-[15px] border border-white/[0.10] bg-white/[0.03] px-5 text-[14px] font-semibold text-white transition hover:border-[#F7941D]/35 hover:text-[#F7941D]"
                  >
                    {t.stripeReturn.openOrder}
                  </Link>
                </>
              ) : failed ? (
                <>
                  <Link
                    href={retryHref}
                    className="group inline-flex h-12 min-h-[48px] items-center justify-center gap-2 rounded-[15px] bg-gradient-to-r from-[#F7941D] to-[#F06B0D] px-5 text-[14px] font-semibold text-white shadow-[0_16px_40px_rgba(247,148,29,0.20)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7941D]/60"
                  >
                    {t.stripeReturn.retryPayment}
                    <ArrowRight size={15} />
                  </Link>

                  <Link
                    href="/dashboard"
                    className="inline-flex h-12 min-h-[48px] items-center justify-center rounded-[15px] border border-white/[0.10] bg-white/[0.03] px-5 text-[14px] font-semibold text-white transition hover:border-[#F7941D]/35 hover:text-[#F7941D]"
                  >
                    {t.stripeReturn.goDashboard}
                  </Link>
                </>
              ) : (
                <Link
                  href="/dashboard"
                  className="sm:col-span-2 inline-flex h-11 min-h-[44px] items-center justify-center rounded-[15px] border border-white/[0.08] bg-white/[0.022] px-5 text-[13px] font-semibold text-white/58 transition hover:text-white"
                >
                  {t.checkout.returnDashboard}
                </Link>
              )}
            </motion.div>

            {success && (
              <motion.div
                initial={reduceMotion ? { opacity: 1 } : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.26, delay: reduceMotion ? 0 : staggerBase * 6 }}
                className="mt-4 text-[12px] text-white/36"
              >
                {(t.download && t.download.title) || (t.support && t.support.title) || 'Download VPN apps'}
              </motion.div>
            )}
          </div>
        </motion.div>
      </main>

      <Footer />
    </div>
  );
}

export default function StripeReturnPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#070914]" />}>
      <StripeReturnInner />
    </Suspense>
  );
}
