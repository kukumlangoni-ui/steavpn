'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Wifi,
  MapPin,
  ArrowRight,
  UsersRound,
  Clock,
  Headphones,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  serversVariants,
  staggerContainer,
  cardItemVariants,
  type SectionId,
} from '@/lib/animations';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { useRouter } from 'next/navigation';
import Flag from '@/components/Flag';

interface Props {
  navigate?: (s: SectionId) => void;
}

type Server = {
  country: string;
  city: string;
  popular?: boolean;
  code: string;
  regionKey: string;
};

const servers: Server[] = [
  { country: 'Singapore', city: 'Singapore', popular: true, code: 'SG', regionKey: 'singapore' },
  { country: 'Japan', city: 'Tokyo', popular: true, code: 'JP', regionKey: 'tokyo' },
  { country: 'Hong Kong', city: 'Hong Kong', code: 'HK', regionKey: 'hongkong' },
  { country: 'Taiwan', city: 'Taipei', code: 'TW', regionKey: 'taiwan' },
  { country: 'South Korea', city: 'Seoul', code: 'KR', regionKey: 'seoul' },
  { country: 'UK', city: 'London', code: 'GB', regionKey: 'london' },
  { country: 'Germany', city: 'Frankfurt', code: 'DE', regionKey: 'frankfurt' },
  { country: 'USA', city: 'New York', code: 'US', regionKey: 'newyork' },
  { country: 'USA', city: 'Los Angeles', code: 'US', regionKey: 'losangeles' },
];

type LocationId = 'china' | 'usa' | 'europe' | 'asia';

const LOCATIONS: { id: LocationId; label: string; zhLabel: string; flagCode: string }[] = [
  { id: 'china', label: 'China', zhLabel: '中国', flagCode: 'CN' },
  { id: 'usa', label: 'USA', zhLabel: '美国', flagCode: 'US' },
  { id: 'europe', label: 'Europe', zhLabel: '欧洲', flagCode: 'EU' },
  { id: 'asia', label: 'Asia', zhLabel: '亚洲', flagCode: 'GLOBE' },
];

const RECOMMENDATIONS: Record<LocationId, string[]> = {
  china: ['singapore', 'tokyo', 'hongkong'],
  usa: ['newyork', 'losangeles'],
  europe: ['london', 'frankfurt'],
  asia: ['singapore', 'tokyo', 'taiwan'],
};

export default function ServersSection(_props: Props) {
  const { t, locale } = useTranslation();
  const router = useRouter();
  const isZh = locale === 'zh-CN';
  const [userLocation, setUserLocation] = useState<LocationId | null>(null);

  const copy = {
    where: isZh ? '您在哪里？' : 'Where are you located?',
    whereHint: isZh ? '选择地区以查看地理位置示例，并非测速结果。' : 'Select your region to highlight nearby examples, not measured fastest servers.',
    best: isZh ? '地区示例' : 'Region example',
    fastest: (names: string) =>
      isZh ? `可咨询的地区示例：${names}` : `Examples to ask about: ${names}`,
  };

  const recommendedKeys = userLocation ? RECOMMENDATIONS[userLocation] : null;
  const recommendedNames = recommendedKeys
    ? servers
        .filter((s) => recommendedKeys.includes(s.regionKey))
        .map((s) => t.servers.regions[s.regionKey as keyof typeof t.servers.regions])
        .join(' · ')
    : '';

  const trust = [
    {
      icon: UsersRound,
      label: t.servers.trust.users,
      accent: 'text-stea-primary',
      bgAccent: 'bg-stea-primary/10',
    },
    {
      icon: Clock,
      label: t.servers.trust.uptime,
      accent: 'text-stea-secure',
      bgAccent: 'bg-stea-secure/10',
    },
    {
      icon: Headphones,
      label: t.servers.trust.support,
      accent: 'text-stea-warning',
      bgAccent: 'bg-stea-warning/10',
    },
    {
      icon: ShieldCheck,
      label: t.servers.trust.noLogs,
      accent: 'text-stea-connected',
      bgAccent: 'bg-stea-connected/10',
    },
  ];

  return (
    <motion.section
      id="servers"
      variants={serversVariants}
      initial="initial"
      whileInView="animate"
      viewport={{ once: true }}
      className="relative w-full bg-gradient-to-b from-stea-bg-primary via-white to-stea-bg-primary overflow-hidden stea-dark-servers"
    >
      {/* soft background accents */}
      <div
        className="pointer-events-none absolute inset-0 opacity-80"
        aria-hidden
        style={{
          background:
            'radial-gradient(700px 480px at 50% 0%, rgba(34,197,94,0.06) 0%, transparent 60%), radial-gradient(500px 400px at 0% 70%, rgba(232,138,30,0.07) 0%, transparent 60%)',
        }}
      />

      <div className="relative w-full pt-5 sm:pt-6 md:pt-7 pb-7 md:pb-9 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl">
          {/* Header */}
          <div className="text-center max-w-2xl mx-auto mb-5 md:mb-6">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full glass-card text-stea-connected text-[12.5px] font-bold mb-4 border-stea-border-subtle"
            >
              <Wifi size={13} />
              {t.servers.eyebrow}
            </motion.div>
            <motion.h1
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.05 }}
              className="text-display-h2 text-stea-text-primary mb-3"
            >
              {t.servers.headerTitle}
            </motion.h1>
            <motion.p
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.1 }}
              className="text-[15px] md:text-[17px] text-stea-text-secondary mb-4"
            >
              {t.servers.headerSubtitle}
            </motion.p>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5, delay: 0.18 }}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-stea-border text-[12.5px] text-stea-text-secondary shadow-stea-sm"
            >
              <MapPin size={13} className="text-stea-primary" />
              {t.servers.serversCount}
            </motion.div>
          </div>

          {/* Smart location toggle */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="mb-5 md:mb-6"
          >
            <div className="rounded-2xl bg-white border border-stea-border shadow-stea-sm p-4 md:p-5">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-[15px] md:text-[16px] font-bold text-stea-text-primary">
                    <MapPin size={16} className="text-stea-primary" />
                    {copy.where}
                  </div>
                  <p className="mt-0.5 text-[12.5px] text-stea-text-light">{copy.whereHint}</p>
                </div>
                <div
                  role="group"
                  aria-label={isZh ? "您在哪里？" : "Where are you located?"}
                  className="flex flex-wrap gap-2"
                >
                  {LOCATIONS.map((loc) => {
                    const active = userLocation === loc.id;
                    return (
                      <button
                        key={loc.id}
                        type="button"
                        data-location={loc.id}
                        aria-pressed={active}
                        onClick={() => setUserLocation(active ? null : loc.id)}
                        className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3.5 text-[13px] font-bold transition-all ${
                          active
                            ? 'border-stea-primary bg-stea-primary text-white shadow-stea-md'
                            : 'border-stea-border bg-white text-stea-text-secondary hover:border-stea-primary/50 hover:text-stea-text-primary'
                        }`}
                      >
                        <Flag code={loc.flagCode} className="h-4 w-4" />
                        {isZh ? loc.zhLabel : loc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div aria-live="polite" className="min-h-[18px]">
                {userLocation && recommendedNames ? (
                  <p className="mt-3 text-[12.5px] font-semibold text-stea-primary">
                    {copy.fastest(recommendedNames)}
                  </p>
                ) : null}
              </div>
            </div>
          </motion.div>

          {/* Global server cards grid */}
          <motion.div
            variants={staggerContainer}
            initial="initial"
            whileInView="animate"
            viewport={{ once: true }}
            className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4 mb-6 md:mb-7"
          >
            {servers.map((s) => {
              const isRecommended = Boolean(recommendedKeys?.includes(s.regionKey));
              const dimmed = Boolean(recommendedKeys) && !isRecommended;
              return (
                <motion.div
                  key={`${s.code}-${s.city}`}
                  data-server={s.regionKey}
                  variants={{
                    ...cardItemVariants,
                    hidden: { opacity: 0, scale: 0.95, y: 12 },
                    show: {
                      opacity: 1,
                      scale: 1,
                      y: 0,
                      transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] },
                    },
                  }}
                  className={`relative rounded-2xl bg-white border p-4 md:p-5 card-hover overflow-hidden transition-all ${
                    isRecommended
                      ? 'border-stea-primary ring-2 ring-stea-primary/50 shadow-[0_0_28px_rgba(232,138,30,0.35)]'
                      : 'border-stea-border shadow-stea-sm'
                  } ${dimmed ? 'opacity-50' : ''}`}
                >
                  {/* Popular badge */}
                  {false && s.popular && !isRecommended && (
                    <div className="absolute top-3 right-3">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full stea-primary-gradient text-white text-[10.5px] font-extrabold tracking-wide shadow-stea-sm">
                        {t.servers.popular}
                      </span>
                    </div>
                  )}

                  {isRecommended && (
                    <span
                      data-best-server
                      className="mb-2 inline-flex items-center gap-1 rounded-full stea-primary-gradient px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wide text-white shadow-[0_0_18px_rgba(232,138,30,0.55)]"
                    >
                      <Sparkles size={10} aria-hidden />
                      {copy.best}
                    </span>
                  )}

                  {/* Flag + city */}
                  <div className="flex items-center gap-3 mb-3">
                    <Flag code={s.code} className="h-[30px] w-[30px] md:h-[34px] md:w-[34px]" />
                    <div className="min-w-0">
                      <div className="text-[14.5px] md:text-[15.5px] font-bold text-stea-text-primary leading-tight truncate">
                        {t.servers.regions[s.regionKey as keyof typeof t.servers.regions]}
                      </div>
                      <div className="text-[12px] text-stea-text-light truncate">
                        {s.city}
                      </div>
                    </div>
                  </div>

                  {/* Location identifier. Live status/latency belongs to monitoring data. */}
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-stea-text-light">{isZh ? "可用性待确认" : "Availability to confirm"}</span>
                    <span className="text-[10.5px] font-bold tracking-wider uppercase text-stea-text-light">
                      STEA-{s.code}
                    </span>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>

          {/* Trust badges row */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }}
            transition={{ duration: 0.55 }}
            className="mb-6 md:mb-7"
          >
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
              {trust.map((tr) => {
                const Icon = tr.icon;
                return (
                  <div
                    key={tr.label}
                    className="glass-card rounded-2xl px-4 py-4 md:px-5 md:py-5 flex items-center gap-3 border-stea-border-subtle"
                  >
                    <div
                      className={`w-10 h-10 md:w-11 md:h-11 rounded-xl ${tr.bgAccent} ${tr.accent} flex items-center justify-center flex-shrink-0`}
                    >
                      <Icon size={18} strokeWidth={2} />
                    </div>
                    <div className="text-[13px] md:text-[14px] font-bold text-stea-text-primary leading-tight">
                      {tr.label}
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>

          {/* CTA */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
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
              {t.servers.cta}
              <ArrowRight size={16} />
            </button>
          </motion.div>
        </div>
      </div>
    </motion.section>
  );
}
