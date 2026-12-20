'use client';

import { motion } from 'framer-motion';
import {
  MonitorPlay,
  Unlock,
  Globe2,
  UsersRound,
  ArrowRight,
  Globe,
  GraduationCap,
  BookOpen,
  Sparkles,
} from 'lucide-react';
import {
  featuresVariants,
  cardItemVariants,
  staggerContainer,
  type SectionId,
} from '@/lib/animations';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { useRouter } from 'next/navigation';

interface Props {
  navigate?: (s: SectionId) => void;
}

export default function FeaturesSection(_props: Props) {
  const { t } = useTranslation();
  const router = useRouter();

  const features = [
    {
      icon: MonitorPlay,
      title: t.features.card1.title,
      desc: t.features.card1.description,
      accent: 'stea-primary',
      gradient: 'from-[#E88A1E]/15 via-[#F59E0B]/10 to-transparent',
    },
    {
      icon: Unlock,
      title: t.features.card2.title,
      desc: t.features.card2.description,
      accent: 'stea-secure',
      gradient: 'from-[#3B82F6]/15 via-[#6366F1]/10 to-transparent',
    },
    {
      icon: Globe2,
      title: t.features.card3.title,
      desc: t.features.card3.description,
      accent: 'stea-connected',
      gradient: 'from-[#22C55E]/15 via-[#4ade80]/10 to-transparent',
    },
    {
      icon: UsersRound,
      title: t.features.card4.title,
      desc: t.features.card4.description,
      accent: 'stea-warning',
      gradient: 'from-[#F59E0B]/15 via-[#E88A1E]/10 to-transparent',
    },
  ];

  const ecosystem = [
    {
      icon: Globe,
      name: t.features.ecosystemProducts[0].name,
      desc: t.features.ecosystemProducts[0].desc,
      accent: 'text-stea-primary',
      bgAccent: 'bg-stea-primary/10',
    },
    {
      icon: GraduationCap,
      name: t.features.ecosystemProducts[1].name,
      desc: t.features.ecosystemProducts[1].desc,
      accent: 'text-stea-secure',
      bgAccent: 'bg-stea-secure/10',
    },
    {
      icon: BookOpen,
      name: t.features.ecosystemProducts[2].name,
      desc: t.features.ecosystemProducts[2].desc,
      accent: 'text-stea-connected',
      bgAccent: 'bg-stea-connected/10',
    },
    {
      icon: Sparkles,
      name: t.features.ecosystemProducts[3].name,
      desc: t.features.ecosystemProducts[3].desc,
      accent: 'text-stea-warning',
      bgAccent: 'bg-stea-warning/10',
    },
  ];

  return (
    <motion.section
      id="features"
      variants={featuresVariants}
      initial="initial"
      whileInView="animate"
      viewport={{ once: true }}
      className="relative w-full bg-gradient-to-b from-stea-bg-primary via-white to-stea-bg-primary overflow-hidden stea-dark-features"
    >
      {/* soft background accents */}
      <div
        className="pointer-events-none absolute inset-0 opacity-80"
        aria-hidden
        style={{
          background:
            'radial-gradient(600px 420px at 90% 10%, rgba(232,138,30,0.08) 0%, transparent 60%), radial-gradient(500px 400px at 10% 90%, rgba(59,130,246,0.07) 0%, transparent 60%)',
        }}
      />

      <div className="relative w-full pt-5 sm:pt-6 md:pt-7 pb-7 md:pb-9 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          {/* Header */}
          <div className="text-center max-w-2xl mx-auto mb-5 md:mb-6">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full glass-card text-stea-primary text-[12.5px] font-bold mb-3 border-stea-border-subtle"
            >
              <Sparkles size={13} />
              {t.features.eyebrow}
            </motion.div>
            <motion.h2
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.05 }}
              className="text-display-h2 text-stea-text-primary mb-2.5"
            >
              {t.features.title}
            </motion.h2>
            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.1 }}
              className="text-[15px] md:text-[17px] text-stea-text-secondary"
            >
              {t.features.subtitle}
            </motion.p>
          </div>

          {/* 2x2 glassmorphism grid */}
          <motion.div
            variants={staggerContainer}
            initial="initial"
            whileInView="animate"
            viewport={{ once: true }}
            className="grid sm:grid-cols-2 gap-4 md:gap-4 mb-7 md:mb-8"
          >
            {features.map((f) => {
              const Icon = f.icon;
              return (
                <motion.div
                  key={f.title}
                  variants={cardItemVariants}
                  className={`relative rounded-3xl overflow-hidden border border-stea-border card-hover group`}
                >
                  {/* subtle gradient backdrop in card */}
                  <div
                    className={`absolute inset-0 bg-gradient-to-br ${f.gradient}`}
                    aria-hidden
                  />
                  <div className="relative glass-card h-full rounded-3xl p-5 md:p-6 border-transparent">
                    <div
                      className={`w-12 h-12 rounded-2xl mb-4 flex items-center justify-center bg-${f.accent}/10 text-${f.accent} group-hover:scale-110 transition-transform duration-300 shadow-stea-sm`}
                    >
                      <Icon size={22} strokeWidth={2} />
                    </div>
                    <h3 className="text-[18px] font-bold text-stea-text-primary mb-1.5 tracking-tight">
                      {f.title}
                    </h3>
                    <p className="text-[14px] text-stea-text-secondary leading-relaxed">
                      {f.desc}
                    </p>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>

          {/* STEA Ecosystem section */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }}
            transition={{ duration: 0.55 }}
            className="mb-7 md:mb-8"
          >
            <div className="flex items-end justify-between mb-4 md:mb-5 gap-4 flex-wrap">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stea-primary/10 text-stea-primary text-[11.5px] font-bold mb-2.5">
                  <Globe size={11} />
                  {t.features.ecosystem.eyebrow}
                </div>
                <h3 className="text-[24px] md:text-[28px] font-bold tracking-tighter text-stea-text-primary">
                  {t.features.ecosystem.title}
                </h3>
                <p className="text-[14px] md:text-[15px] text-stea-text-secondary mt-1">
                  {t.features.ecosystem.desc}
                </p>
              </div>
            </div>

            <motion.div
              variants={staggerContainer}
              initial="initial"
              whileInView="animate"
              viewport={{ once: true, margin: '-60px' }}
              className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4"
            >
              {ecosystem.map((p) => {
                const Icon = p.icon;
                return (
                  <motion.div
                    key={p.name}
                    variants={cardItemVariants}
                    className="rounded-2xl bg-white border border-stea-border shadow-stea-sm p-4 md:p-5 card-hover cursor-default"
                  >
                    <div
                      className={`w-10 h-10 rounded-xl ${p.bgAccent} ${p.accent} flex items-center justify-center mb-3`}
                    >
                      <Icon size={18} strokeWidth={2} />
                    </div>
                    <div className="text-[14.5px] font-bold text-stea-text-primary tracking-tight mb-0.5">
                      {p.name}
                    </div>
                    <div className="text-[12.5px] text-stea-text-secondary leading-snug">
                      {p.desc}
                    </div>
                  </motion.div>
                );
              })}
            </motion.div>
          </motion.div>

          {/* CTA */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.15 }}
            className="text-center"
          >
            <button
              onClick={() => {
                router.push('/pricing');
              }}
              className="btn-stea h-12 sm:h-14 px-7 sm:px-8 rounded-stea-lg stea-primary-gradient text-white text-[15px] font-semibold shadow-stea-md hover:shadow-stea-lg hover:shadow-stea-glow"
            >
              {t.features.ecosystem.cta}
              <ArrowRight size={16} />
            </button>
          </motion.div>
        </div>
      </div>
    </motion.section>
  );
}
