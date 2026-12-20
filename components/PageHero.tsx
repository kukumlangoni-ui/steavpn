'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/I18nProvider';

interface PageHeroCta {
  label: string;
  href: string;
  variant?: 'primary' | 'secondary';
  icon?: LucideIcon;
}

interface PageHeroProps {
  icon: LucideIcon;
  eyebrow?: string;
  title: string;
  description: string;
  ctas?: PageHeroCta[];
  accent?: string; // tailwind gradient/color override
}

export default function PageHero({
  icon: Icon,
  eyebrow,
  title,
  description,
  ctas = [],
  accent = 'from-[#E88A1E]/15 via-[#F59E0B]/8 to-transparent',
}: PageHeroProps) {
  return (
    <section
      className="relative overflow-hidden border-b border-stea-border bg-stea-bg-primary"
      aria-labelledby="page-hero-title"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(900px 480px at 50% -10%, rgba(232,138,30,0.10) 0%, transparent 65%)`,
        }}
      />
      <motion.div
        aria-hidden
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className={`pointer-events-none absolute inset-x-0 -top-1 h-64 bg-gradient-to-b ${accent}`}
      />
      <div className="relative mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 pt-10 sm:pt-14 md:pt-20 pb-10 sm:pb-14 md:pb-16 text-center">
        {eyebrow && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="mb-4 inline-flex items-center gap-2 rounded-full border border-stea-primary/20 bg-stea-primary/10 px-3 py-1 text-[12.5px] font-bold text-stea-primary"
          >
            <Icon size={13} strokeWidth={2.4} />
            {eyebrow}
          </motion.div>
        )}
        {!eyebrow && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5 }}
            aria-hidden
            className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-stea-primary/10 text-stea-primary"
          >
            <Icon size={20} strokeWidth={2.2} />
          </motion.div>
        )}
        <motion.h1
          id="page-hero-title"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="text-[28px] sm:text-[34px] md:text-[44px] font-bold tracking-tight text-stea-text-primary leading-[1.08]"
        >
          {title}
        </motion.h1>
        <motion.p
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto mt-3 md:mt-4 max-w-2xl text-[14.5px] sm:text-[16px] md:text-[18px] leading-relaxed text-stea-text-secondary"
        >
          {description}
        </motion.p>
        {ctas.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.15 }}
            className="mt-6 md:mt-8 flex flex-wrap items-center justify-center gap-3"
          >
            {ctas.map((c, i) => {
              const IconCta = c.icon;
              const base =
                c.variant === 'secondary'
                  ? 'min-h-11 rounded-xl border border-stea-border bg-white px-5 py-2.5 font-semibold text-stea-text-primary hover:bg-stea-bg-secondary'
                  : 'min-h-11 rounded-xl bg-stea-primary px-5 py-2.5 font-bold text-white hover:bg-stea-primary-hover shadow-stea-sm';
              return (
                <Link
                  key={c.href + i}
                  href={c.href}
                  className={`inline-flex items-center gap-2 whitespace-nowrap ${base}`}
                >
                  {IconCta ? <IconCta size={16} /> : null}
                  {c.label}
                  {i === 0 ? <ArrowRight size={15} /> : null}
                </Link>
              );
            })}
          </motion.div>
        )}
      </div>
    </section>
  );
}
