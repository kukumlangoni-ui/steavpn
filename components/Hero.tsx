'use client';

/**
 * STEA VPN Hero — refined product hero.
 *
 * Composition preserved from the original: status pill → heading → supporting
 * copy → CTA → connection-status card. Only the visual layer is elevated:
 *   - brand gradient now uses the centralized `.stea-brand-*` utilities
 *   - a very low-opacity S watermark (≤4% alpha) anchors the family identity
 *     without harming readability
 *   - motion stagger is tightened using the family easing curve
 *   - the "CONNECTED" status badge uses the shared semantic SteaStatusBadge
 *     (semantic green = state, never brand)
 */

import Link from 'next/link';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Shield } from 'lucide-react';
import SteaMark from '@/components/stea/SteaMark';
import { SteaStatusBadge } from '@/components/stea/SteaStatus';

export default function Hero() {
  const reduce = useReducedMotion();
  const ease = reduce ? undefined : ([0.22, 1, 0.36, 1] as const);

  return (
    <section className="relative pt-16 md:pt-24 pb-14 md:pb-20 overflow-hidden">
      {/* Atmosphere */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse 700px 400px at 50% 0%, rgba(232,138,30,0.10) 0%, transparent 60%)',
        }}
      />
      {/* Family signature: low-opacity S watermark — only noticed carefully */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none flex items-center justify-center"
      >
        <SteaMark
          size={720}
          variant="bare"
          decorative
          className="stea-mark-watermark"
          style={{ opacity: 0.04, maxWidth: '90vw', maxHeight: '90vh' }}
        />
      </div>

      <div className="relative mx-auto max-w-5xl px-5 md:px-8 text-center">
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease }}
          className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-stea-border shadow-stea-sm mb-7"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-stea-success" />
          <span className="text-[13px] font-semibold text-stea-text-secondary">
            <span className="text-stea-primary">Multi-region</span> global servers · 4K streaming ready
          </span>
        </motion.div>

        <motion.h1
          initial={reduce ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.05, ease }}
          className="text-[44px] sm:text-[56px] md:text-[68px] font-bold leading-[1.05] tracking-tighter text-stea-text-primary mb-6"
        >
          Secure. Private.
          <br />
          <span className="stea-brand-text-gradient">STEA VPN.</span>
        </motion.h1>

        <motion.p
          initial={reduce ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.12, ease }}
          className="text-[17px] md:text-[19px] leading-relaxed text-stea-text-secondary max-w-2xl mx-auto mb-10"
        >
          Fast, private, and affordable VPN for everyone.
          Servers across multiple regions, clear device allowances, and 4K streaming ready.
        </motion.p>

        <motion.div
          initial={reduce ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2, ease }}
          className="flex justify-center"
        >
          <Link
            href="/pricing"
            className="btn-stea stea-arrow-host h-14 px-8 rounded-stea-lg stea-brand-gradient-to-r text-white text-[16px] font-semibold shadow-stea-md hover:shadow-stea-lg hover:shadow-stea-glow"
          >
            Get Started
            <ArrowRight size={17} className="stea-arrow" />
          </Link>
        </motion.div>

        {/* Connection-status card */}
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 22, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.28, ease }}
          className="relative mx-auto mt-14 md:mt-16 max-w-3xl"
        >
          <div className="relative rounded-3xl bg-white border border-stea-border shadow-stea-xl p-5 md:p-7">
            <div className="flex items-center gap-1.5 mb-4">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FF5F57]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#FEBC2E]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#28C840]" />
            </div>
            <div className="rounded-2xl bg-stea-bg-secondary p-6 md:p-8 flex flex-col md:flex-row items-center justify-center gap-6 md:gap-10">
              <div className="relative">
                <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-stea-success to-green-400 flex items-center justify-center shadow-stea-glow">
                  <Shield size={36} className="text-white" strokeWidth={2.2} />
                </div>
                <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-white border-2 border-white flex items-center justify-center">
                  <span className="w-2.5 h-2.5 rounded-full bg-stea-success" />
                </span>
              </div>
              <div className="text-center md:text-left">
                <SteaStatusBadge kind="connected" className="mb-2" />
                <h3 className="text-[20px] font-bold text-stea-text-primary mb-1">
                  Connection secured
                </h3>
                <p className="text-[14px] text-stea-text-secondary">
                  AES-256 · Global servers · Clash
                </p>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
