'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Mail,
  MessageCircle,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { localizeGuideText } from '@/lib/i18n/guideChinese';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import GuideVideo from './GuideVideo';

export interface ClientGuideStep {
  title: string;
  body: string;
}

export interface ClientGuideData {
  slug: string;
  name: string;
  platform: string;
  appName: string;
  appIcon: string;
  downloadLabel: string;
  downloadHref: string;
  intro: string;
  steps: ClientGuideStep[];
}

const GENERIC_STEP_TITLE = /^STEP\s*\d+$/i;

const URL_PATTERN = /(https?:\/\/[^\s]+)/g;

function LinkedText({ text }: { text: string }) {
  const parts = text.split(URL_PATTERN);
  return (
    <>
      {parts.map((part, index) =>
        part.match(URL_PATTERN) ? (
          <a
            key={`${part}-${index}`}
            href={part}
            target="_blank"
            rel="noreferrer"
            className="text-blue-400 underline-offset-2 hover:underline"
          >
            {part}
          </a>
        ) : (
          <span key={`${part}-${index}`}>{part}</span>
        ),
      )}
    </>
  );
}

export default function ClientGuideLayout({ data }: { data: ClientGuideData }) {
  const { locale } = useTranslation();
  const contacts = [
    { icon: Mail, label: locale === 'zh-CN' ? '邮箱' : 'Email', value: 'kukumlangoni@gmail.com', href: 'mailto:kukumlangoni@gmail.com' },
    { icon: MessageCircle, label: 'WeChat', value: 'ixaiah-iBoY' },
    { icon: Phone, label: 'WhatsApp', value: '+86 197 1585 2043', href: 'https://wa.me/8619715852043' },
  ];

  return (
    <div className="min-h-screen bg-[#060913] text-white">
      <main className="pt-8 pb-16 md:pt-12 md:pb-20">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <Link
            href="/guide"
            className="mb-5 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-white/70 transition-colors hover:text-stea-primary"
          >
            <ArrowLeft size={14} />
            {localizeGuideText('All guides', locale)}
          </Link>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="relative mb-6 overflow-hidden rounded-2xl border border-white/10 bg-[#0d111c] p-6 shadow-stea-md md:mb-8 md:p-8"
          >
            <div
              className="pointer-events-none absolute inset-0 opacity-80"
              style={{
                background:
                  'radial-gradient(500px 260px at 90% -10%, rgba(232,138,30,0.10) 0%, transparent 60%)',
              }}
            />
            <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
              <div className={`flex h-20 w-20 flex-shrink-0 items-center justify-center rounded-[22px] shadow-stea-sm ${data.slug === 'ios' ? 'overflow-hidden' : 'border border-white/10 bg-[#070b12] p-2'}`}>
                <img
                  src={data.appIcon}
                  alt={`${data.appName} app icon`}
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-2 inline-flex items-center gap-1.5 rounded-md bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white/70">
                  {data.platform}
                </div>
                <h1 className="mb-1.5 text-[26px] font-bold leading-tight tracking-tighter text-white md:text-[32px]">
                  {locale === "zh-CN" ? `在 ${data.name} 上设置 STEA VPN` : `Set up STEA VPN on ${data.name}`}
                </h1>
                <p className="text-[14px] text-white/70 md:text-[15px]">
                  {localizeGuideText('Recommended app', locale)}:{' '}
                  <span className="font-semibold text-stea-primary">{data.appName}</span>
                </p>
                <p className="mt-3 text-[13.5px] leading-relaxed text-white/60">
                  {localizeGuideText(data.intro, locale)}
                </p>
              </div>
            </div>

            <div className="relative mt-6 border-t border-white/10 pt-6">
              <h2 className="mb-3 text-[13px] font-bold uppercase tracking-[0.16em] text-white/55">
                {localizeGuideText('Before you start', locale)}
              </h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {[
                  'Your STEA VPN access is active',
                  'Your subscription link is copied from the dashboard',
                ].map((t) => (
                  <li key={t} className="flex items-center gap-2.5 text-[13.5px] text-white/70">
                    <CheckCircle2
                      size={15}
                      strokeWidth={2.4}
                      className="flex-shrink-0 text-stea-connected"
                    />
                    <span>{localizeGuideText(t, locale)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.1 }}
            className="mb-6 rounded-2xl border border-white/10 bg-[#101522] p-5 shadow-stea-sm md:mb-8 md:p-6"
          >
            <div className="mb-4 flex items-center gap-3">
              <div className={`flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-2xl ${data.slug === 'ios' ? 'overflow-hidden' : 'border border-white/10 bg-[#070b12] p-2'}`}>
                <img
                  src={data.appIcon}
                  alt={`${data.appName} app icon`}
                  className="h-full w-full object-contain"
                />
              </div>
              <div>
                <h3 className="text-[16px] font-black text-white">
                  {locale === "zh-CN" ? `下载 ${data.appName}` : `Download ${data.appName}`}
                </h3>
                <p className="mt-1 text-sm text-white/55">
                  {localizeGuideText('Official client', locale)} · {data.platform}
                </p>
              </div>
            </div>
            <a
              href={data.downloadHref}
              target="_blank"
              rel="noreferrer"
              className="btn-stea stea-brand-gradient-to-r h-11 rounded-xl px-5 text-[13.5px] font-semibold text-white shadow-stea-sm hover:shadow-stea-md"
            >
              <Download size={14} />
              {locale === "zh-CN" ? `下载 ${data.name} 版` : `Download for ${data.name}`}
              <span className="ml-1 text-[11.5px] opacity-70">({data.downloadLabel})</span>
            </a>
          </motion.div>

          <GuideVideo client={data.slug} app={data.appName}/>

          <div className="mb-6 md:mb-8">
            <h2 className="mb-4 text-[18px] font-bold tracking-tight text-white md:text-[20px]">
              {localizeGuideText('Setup steps', locale)}
            </h2>
            <ol className="space-y-3">
              {data.steps.map((step, i) => {
                const hideTitle = GENERIC_STEP_TITLE.test(step.title.trim());
                return (
                  <motion.li
                    key={`${localizeGuideText(step.title, locale)}-${i}`}
                    initial={{ opacity: 0, y: 14 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, margin: '-40px' }}
                    transition={{ duration: 0.4, delay: Math.min(i * 0.03, 0.25) }}
                    className="flex gap-3 rounded-2xl border border-white/10 bg-[#0d111c] p-4 shadow-stea-sm md:p-5"
                  >
                    <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-stea-primary text-[13px] font-bold text-white">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      {!hideTitle && (
                        <p className="text-[14.5px] font-semibold leading-snug text-white">
                          {localizeGuideText(step.title, locale)}
                        </p>
                      )}
                      <p
                        className={`text-[13.5px] leading-relaxed text-white/70 ${
                          hideTitle ? '' : 'mt-1.5'
                        }`}
                      >
                        <LinkedText text={localizeGuideText(step.body, locale)} />
                      </p>
                    </div>
                  </motion.li>
                );
              })}
            </ol>
          </div>

          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] p-4 md:mb-8">
            <ShieldCheck size={17} className="mt-0.5 flex-shrink-0 text-stea-warning" />
            <p className="text-[12.5px] leading-relaxed text-amber-200/90">
              {localizeGuideText('Your subscription link and app profile are private VPN credentials. Do not share them with anyone.', locale)}
            </p>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="rounded-2xl border border-white/10 bg-[#101522] p-5 shadow-stea-sm md:p-6"
          >
            <h3 className="mb-1 text-[16px] font-bold text-white">
              {localizeGuideText('Need Help?', locale)}
            </h3>
            <p className="mb-4 text-[13.5px] text-white/70">
              {localizeGuideText('We respond within 24 hours — usually much faster.', locale)}
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              {contacts.map((c) => {
                const Icon = c.icon;
                const content = (
                  <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.035] p-3.5 transition-colors hover:border-stea-primary/40">
                    <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-stea-primary/10 text-stea-primary">
                      <Icon size={18} strokeWidth={2} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-bold uppercase tracking-wider text-white/40">
                        {c.label}
                      </div>
                      <div className="truncate text-[13.5px] font-semibold text-white">
                        {c.value}
                      </div>
                    </div>
                  </div>
                );
                return c.href ? (
                  <a key={c.label} href={c.href} className="block">
                    {content}
                  </a>
                ) : (
                  <div key={c.label}>{content}</div>
                );
              })}
            </div>
          </motion.div>

          <div className="mt-7 flex justify-start text-[12.5px] text-white/55 md:mt-8">
            <Link
              href="/guide"
              className="inline-flex items-center gap-1.5 font-semibold text-blue-400 underline-offset-2 hover:underline"
            >
              {localizeGuideText('← Back to Setup Guide overview', locale)}
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
