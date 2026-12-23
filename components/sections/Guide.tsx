'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Download,
  Laptop,
  Link2,
  MonitorPlay,
  Power,
  ShieldCheck,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { guideVariants, cardItemVariants, staggerContainer, type SectionId } from '@/lib/animations';
import { localizeGuideText } from '@/lib/i18n/guideChinese';
import { useTranslation } from '@/lib/i18n/I18nProvider';

interface Props {
  navigate: (id: SectionId) => void;
}

const steps = [
  { n: 1, title: 'Install your client', desc: 'Use the recommended app for your device.', icon: Download },
  { n: 2, title: 'Add your subscription', desc: 'Paste the subscription link from your dashboard.', icon: Link2 },
  { n: 3, title: 'Connect', desc: 'Turn on Tun Mode and verify your VPN connection.', icon: Power },
];

const setupPortal = 'https://sites.stea.africa/';

const devices = [
  { label: 'iPhone & iPad', href: setupPortal, icon: Smartphone, desc: 'Clash Plus · App Store' },
  { label: 'Android', href: setupPortal, icon: Smartphone, desc: 'FlClash · APK download' },
  { label: 'Windows', href: setupPortal, icon: MonitorPlay, desc: 'Clash Verge Rev · EXE' },
  { label: 'Mac', href: setupPortal, icon: Laptop, desc: 'Clash Verge Rev · DMG' },
  { label: 'Linux', href: setupPortal, icon: Terminal, desc: 'Clash Verge Rev · deb / rpm / AppImage' },
];

export default function GuideSection(_props: Props) {
  const { locale } = useTranslation();
  const privacyNote =
    'Your subscription link is a private VPN credential. Do not share it.';
  return (
    <motion.section
      id="guide"
      variants={guideVariants}
      initial="initial"
      whileInView="animate"
      viewport={{ once: true }}
      className="relative pb-16 md:pb-20 w-full bg-gradient-to-b from-stea-bg-primary via-white to-stea-bg-primary overflow-hidden"
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          background:
            'radial-gradient(680px 420px at 90% 10%, rgba(232,138,30,0.07) 0%, transparent 60%), radial-gradient(580px 420px at -10% 100%, rgba(0,119,182,0.07) 0%, transparent 60%)',
        }}
      />

      <div className="relative w-full px-5 sm:px-8 lg:px-12 py-16 md:py-20">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-8 md:mb-10">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-stea-bg-secondary text-[11px] font-bold text-stea-text-light tracking-[0.14em] uppercase mb-3">
                <BookOpen size={10.5} />
                {localizeGuideText('Setup guide', locale)}
              </div>
              <h2 className="text-[34px] md:text-[42px] font-extrabold tracking-tighter leading-[1.05] text-stea-text-primary mb-3">
                {localizeGuideText('Set up STEA VPN', locale)}{' '}
                <span className="text-stea-primary">in minutes</span>
              </h2>
              <p className="text-[15px] md:text-[16px] text-stea-text-secondary leading-relaxed">
                {localizeGuideText(
                  'Install the recommended app for your device, then paste your subscription link from your STEA dashboard.',
                  locale
                )}
              </p>
            </div>
            <Link
              href="/guide"
              className="btn-stea h-11 px-5 w-fit rounded-xl text-[13.5px] font-semibold bg-white border border-stea-border text-stea-text-primary hover:border-stea-primary/40 hover:text-stea-primary"
            >
              {localizeGuideText('View all device guides', locale)}
              <ArrowRight size={15} />
            </Link>
          </div>

          <motion.div
            variants={staggerContainer}
            initial="initial"
            whileInView="animate"
            viewport={{ once: true, margin: '-60px' }}
            className="grid md:grid-cols-3 gap-3.5 md:gap-4 mb-8 md:mb-10"
          >
            {steps.map((s) => {
              const Icon = s.icon;
              return (
                <motion.div
                  key={s.n}
                  variants={cardItemVariants}
                  className="relative rounded-2xl p-5 bg-white border border-stea-border shadow-stea-sm"
                >
                  <div className="flex items-center gap-3 mb-2.5">
                    <div className="w-10 h-10 rounded-xl bg-stea-primary/10 text-stea-primary border border-stea-primary/20 flex items-center justify-center flex-shrink-0">
                      <Icon size={18} strokeWidth={2.2} />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-md bg-stea-bg-secondary text-[11.5px] font-bold text-stea-text-primary flex items-center justify-center">
                        {s.n}
                      </span>
                      <h3 className="text-[15px] font-bold text-stea-text-primary">
                        {localizeGuideText(s.title, locale)}
                      </h3>
                    </div>
                  </div>
                  <p className="text-[13px] text-stea-text-secondary leading-relaxed">
                    {localizeGuideText(s.desc, locale)}
                  </p>
                </motion.div>
              );
            })}
          </motion.div>

          <motion.div
            variants={staggerContainer}
            initial="initial"
            whileInView="animate"
            viewport={{ once: true, margin: '-60px' }}
            className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4 md:gap-5"
          >
            {devices.map((device, i) => {
              const Icon = device.icon;
              return (
                <motion.article
                  key={device.label}
                  variants={cardItemVariants}
                  transition={{ delay: i * 0.05 }}
                  className="relative rounded-3xl bg-white border border-stea-border shadow-stea-md overflow-hidden hover:shadow-stea-lg transition-shadow"
                >
                  <div className="h-1.5 w-full bg-gradient-to-r from-[#E88A1E] via-[#F59E0B] to-[#FBBF24]" />
                  <div className="p-5">
                    <div className="w-11 h-11 rounded-2xl bg-stea-primary/10 text-stea-primary flex items-center justify-center mb-4">
                      <Icon size={20} />
                    </div>
                    <h3 className="text-[17px] font-extrabold tracking-tight text-stea-text-primary">
                      {localizeGuideText(device.label, locale)}
                    </h3>
                    <p className="mt-2 text-[13px] text-stea-text-secondary leading-relaxed">
                      {localizeGuideText(device.desc, locale)}
                    </p>
                    <Link
                      href={device.href}
                      className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-bold text-stea-primary"
                    >
                      {localizeGuideText('Open setup', locale)}
                      <ArrowRight size={13} />
                    </Link>
                  </div>
                </motion.article>
              );
            })}
          </motion.div>

          <div className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
            <ShieldCheck size={17} className="text-stea-primary flex-shrink-0 mt-0.5" />
            <p className="text-[12.5px] leading-relaxed text-amber-900">
              {localizeGuideText(privacyNote, locale)}
            </p>
          </div>
        </div>
      </div>
    </motion.section>
  );
}
