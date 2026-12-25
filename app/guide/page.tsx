'use client';

import { localizeGuideText } from '@/lib/i18n/guideChinese';
import { useTranslation } from '@/lib/i18n/I18nProvider';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { ArrowRight, ShieldCheck, Video, ExternalLink } from 'lucide-react';
import { TUTORIAL_CHANNEL } from '@/lib/guide-videos';

const devices = [
  {
    slug: 'ios',
    name: 'iPhone / iPad',
    app: 'Clash Plus',
    line: 'Install from the App Store and add your subscription.',
  },
  {
    slug: 'android',
    name: 'Android',
    app: 'FlClash',
    line: 'Download the APK and import your subscription link.',
  },
  {
    slug: 'windows',
    name: 'Windows',
    app: 'Clash Verge Rev',
    line: 'Run the EXE installer and turn on Tun Mode.',
  },
  {
    slug: 'macos',
    name: 'Mac',
    app: 'Clash Verge Rev',
    line: 'Install the DMG and turn on Tun Mode.',
  },
  {
    slug: 'linux',
    name: 'Linux',
    app: 'Clash Verge Rev',
    line: 'Use the deb, rpm, or AppImage package.',
  },
];

export default function GuidePage() {
  const { locale } = useTranslation();
  return (
    <div className="min-h-screen bg-stea-bg-primary stea-dark-guide">
      <section className="relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(760px 420px at 50% -12%, rgba(232,138,30,0.12), transparent 66%), radial-gradient(520px 360px at 100% 46%, rgba(16,185,129,0.07), transparent 70%)',
          }}
        />

        <div className="relative mx-auto max-w-6xl px-4 pb-12 pt-8 sm:px-6 md:pb-16 md:pt-12 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="mx-auto mb-8 max-w-3xl text-center"
          >
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-stea-primary/10 px-3 py-1 text-[11.5px] font-bold uppercase tracking-[0.12em] text-stea-primary">
              <ShieldCheck size={12} />
              {localizeGuideText('Official clients', locale)}
            </div>

            <h1 className="text-[32px] font-extrabold leading-[1.05] tracking-tighter text-white sm:text-[40px] md:text-[48px]">
              {localizeGuideText('Set up STEA VPN', locale)}
            </h1>

            <p className="mx-auto mt-3 max-w-2xl text-[15px] leading-relaxed text-white/70 md:text-[17px]">
              {localizeGuideText('Pick your device. Follow a few short steps.', locale)}
            </p>
            <a href={TUTORIAL_CHANNEL} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-2 rounded-xl border border-orange-400/30 px-4 py-2 text-sm font-semibold text-orange-300"><Video size={17}/>{locale==='zh-CN'?'更多 YouTube 视频教程':'More tutorials on YouTube'}<ExternalLink size={14}/></a>
          </motion.div>

          <div className="grid gap-3.5 sm:grid-cols-2 md:gap-4 lg:grid-cols-5">
            {devices.map((device, index) => {
              return (
                <motion.article
                  key={device.slug}
                  id={device.slug}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: index * 0.05 }}
                  className="relative scroll-mt-24 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045] shadow-stea-sm backdrop-blur-xl transition-all hover:-translate-y-0.5 hover:shadow-stea-md"
                >
                  <div className="absolute inset-0 bg-gradient-to-br from-[#E88A1E]/10 via-transparent to-transparent" />
                  <div className="relative flex h-full flex-col p-5">
                    <div className={`mb-4 flex h-12 w-12 items-center justify-center rounded-[14px] ${device.slug === 'ios' ? 'overflow-hidden' : 'border border-white/10 bg-[#070b12] p-1.5'}`}>
                      <img
                        src={`/clients/${device.slug === 'ios' ? 'clash-plus' : device.slug}.webp`}
                        alt={`${device.app} app icon`}
                        className="h-full w-full object-contain"
                      />
                    </div>

                    <h2 className="text-[18px] font-bold tracking-tight text-white">
                      {device.name}
                    </h2>

                    <p className="mt-0.5 text-[12.5px] font-semibold text-stea-primary">
                      {device.app}
                    </p>

                    <p className="mt-2 min-h-10 text-[13px] leading-snug text-white/70">
                      {localizeGuideText(device.line, locale)}
                    </p>

                    <Link
                      href={`/guide/${device.slug}`}
                      className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#E88A1E] to-[#F59E0B] px-4 text-[13px] font-semibold text-white shadow-stea-sm"
                    >
                      {localizeGuideText('Setup', locale)}
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </motion.article>
              );
            })}
          </div>

          <p className="mx-auto mt-8 max-w-2xl text-center text-[12.5px] leading-relaxed text-white/45">
            {locale === "zh-CN" ? "订阅链接属于私人 VPN 凭据，请勿与任何人共享。" : "Your subscription link is a private VPN credential. Do not share it with anyone."}
          </p>
        </div>
      </section>
    </div>
  );
}
