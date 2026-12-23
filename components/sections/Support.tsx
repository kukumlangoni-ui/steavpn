'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Mail,
  MessageCircle,
  Smartphone,
  CheckCircle2,
  Sparkles,
  User,
  FileText,
  ArrowRight,
  ExternalLink,
  Copy,
} from 'lucide-react';
import { supportVariants, staggerContainer, cardItemVariants, hashFromSection, type SectionId } from '@/lib/animations';
import {PLANS,validPreferences,getCountryName} from '@/lib/plan-finder';
import {deviceLabels,durationLabels,connectionLabels,allowanceLabels} from '@/components/plan-finder/copy';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { localizeGuideText } from '@/lib/i18n/guideChinese';
import { useRouter } from 'next/navigation';

interface Props {
  navigate?: (s: SectionId) => void;
}

type ContactPreference = 'whatsapp' | 'email';

const schema = z.object({
  name: z
    .string()
    .min(2, { message: 'Name must be at least 2 characters.' })
    .max(60, { message: 'Name is too long.' }),
  email: z
    .string()
    .min(1, { message: 'Email is required.' })
    .email({ message: 'Please enter a valid email address.' }),
  message: z
    .string()
    .min(8, { message: 'Message should be at least 8 characters.' })
    .max(2000, { message: 'Message is too long.' }),
});

type FormValues = z.infer<typeof schema>;

/* ---------------- Contact channels (exact values from spec) ---------------- */

const WA_NUMBER_RAW = '8619715852043';
const WA_DISPLAY = '+86 197 1585 2043';
const WECHAT_ID = 'ixaiah-iBoY';
const EMAIL = 'ixaiahhanx@gmail.com';

function waLink(name: string, email: string, message: string) {
  const text =
    `Hello STEA VPN, I need help with:\n\n` +
    `Name: ${name}\n` +
    `Email: ${email}\n` +
    `Message: ${message}`;
  return `https://wa.me/${WA_NUMBER_RAW}?text=${encodeURIComponent(text)}`;
}

function mailtoLink(name: string, email: string, message: string) {
  const subject = `STEA VPN Support Request - ${name}`;
  const body = `Name: ${name}\nEmail: ${email}\nMessage: ${message}`;
  const params = new URLSearchParams({
    subject,
    body,
  });
  return `mailto:${EMAIL}?${params.toString()}`;
}

export default function SupportSection(_props: Props) {
  const { t, locale } = useTranslation();
  const router = useRouter();
  const [sent, setSent] = useState<null | ContactPreference>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const channels = [
    {
      key: 'email' as const,
      icon: Mail,
      label: t.support.channels.email.label,
      value: EMAIL,
      description: t.support.channels.email.description,
      response: '~24h',
      accent: '#E88A1E',
      href: `mailto:${EMAIL}?subject=${encodeURIComponent('STEA VPN Support')}`,
      cta: t.support.channels.email.cta,
      fast: false,
    },
    {
      key: 'wechat' as const,
      icon: MessageCircle,
      label: t.support.channels.wechat.label,
      value: WECHAT_ID,
      description: t.support.channels.wechat.description,
      response: '~4h',
      accent: '#22C55E',
      cta: t.support.channels.wechat.cta,
      fast: true,
      copyable: WECHAT_ID,
    },
    {
      key: 'whatsapp' as const,
      icon: Smartphone,
      label: t.support.channels.whatsapp.label,
      value: WA_DISPLAY,
      description: t.support.channels.whatsapp.description,
      response: '~2h',
      accent: '#3B82F6',
      href: `https://wa.me/${WA_NUMBER_RAW}`,
      cta: t.support.channels.whatsapp.cta,
      fast: true,
      highlight: true,
    },
  ];

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      email: '',
      message: '',
    },
  });

  useEffect(() => {
    const params=new URLSearchParams(window.location.search);
    const requested=PLANS.find(p=>p.id===params.get('plan')&&p.status==='manual');
    if (params.get('purchase')==='manual'&&requested&&!getValues('message')) {
      setValue('message',locale==='zh-CN'?`您好，我想购买 ${requested.zhTitle}。请确认最新价格、可用性和直接付款方式。`:`Hello STEA VPN, I want to order ${requested.title}. Please confirm the current price, availability and direct payment method.`);
    } else if (new URLSearchParams(window.location.search).get('plan') === 'android-app-monthly' && !getValues('message')) {
      setValue('message', locale === 'zh-CN' ? '您好，我想咨询安卓应用一个月账户。请确认价格、有效期、流量和设备支持。' : 'Hello STEA VPN, I would like to request a one-month Android app login. Please confirm price, validity, data allowance and device support.');
    } else if (new URLSearchParams(window.location.search).get('plan') === 'guided-match' && !getValues('message')) {
      try {
        const prefs:unknown=JSON.parse(sessionStorage.getItem('stea-plan-finder')||'null');
        if(validPreferences(prefs)) {
          const detail=[getCountryName(prefs.country,locale),deviceLabels[prefs.device][locale],String(prefs.devices),durationLabels[prefs.duration][locale],connectionLabels[prefs.connection][locale],allowanceLabels[prefs.allowance][locale],prefs.budget?'¥'+prefs.budget:''].filter(Boolean).join(' · ');
          setValue('message',(locale==='zh-CN'?'您好，请帮我确认符合以下需求的套餐：':'Hello STEA VPN, please confirm an option for my preferences: ')+detail);
        }
      } catch {}
    }
  }, [getValues, setValue, locale]);

  const copyId = (value: string, key: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard
      .writeText(value)
      .then(() => {
        setCopied(key);
        window.setTimeout(() => setCopied(null), 1800);
      })
      .catch(() => {});
  };

  const submitVia = async (values: FormValues, pref: ContactPreference) => {
    const url = pref === 'whatsapp'
      ? waLink(values.name, values.email, values.message)
      : mailtoLink(values.name, values.email, values.message);

    try {
      window.open(url, pref === 'whatsapp' ? '_blank' : '_self');
    } catch {
      window.location.href = url;
    }

    setSent(pref);
    reset();
    window.setTimeout(() => setSent(null), 5000);
  };

  return (
    <motion.section
      id="support"
      variants={supportVariants}
      initial="initial"
      whileInView="animate"
      viewport={{ once: true }}
      className="relative pb-16 md:pb-20 w-full bg-[#07070A] overflow-hidden stea-dark-support"
    >
      {/* decorative soft gradients */}
      <div
        className="pointer-events-none absolute inset-0 opacity-100"
        aria-hidden
        style={{
          background:
            'radial-gradient(600px 460px at 10% 0%, rgba(232,138,30,0.08) 0%, transparent 60%), radial-gradient(600px 420px at 100% 85%, rgba(34,197,94,0.07) 0%, transparent 60%)',
        }}
      />

      <div className="relative w-full pt-5 sm:pt-6 md:pt-7 pb-7 md:pb-9 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1220px]">
          {/* ----- Header ----- */}
          <div className="text-center max-w-2xl mx-auto mb-5 md:mb-4">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.04] border border-white/10 text-[#E88A1E] text-[12.5px] font-bold mb-4"
            >
              <Sparkles size={13} />
              {t.support.eyebrow}
            </motion.div>
            <motion.h1
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.05 }}
              className="text-display-h2 text-white mb-3"
            >
              {t.support.title}{' '}
              <span className="stea-brand-text-gradient-tri">
                {t.support.titleAccent}
              </span>
            </motion.h1>
            <motion.p
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.1 }}
              className="text-[15px] md:text-[17px] text-white/55"
            >
              {t.support.subtitle}
            </motion.p>
          </div>

          {/* STEA_COMPACT_SUPPORT_WORKSPACE */}
          <motion.div
            variants={staggerContainer}
            initial="initial"
            whileInView="animate"
            viewport={{ once: true }}
            className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.39fr)_minmax(0,0.61fr)] gap-4 max-w-[1220px] mx-auto"
          >
            <motion.aside
              variants={cardItemVariants}
              className="rounded-2xl bg-white/[0.03] border border-white/10 shadow-[0_18px_55px_rgba(0,0,0,0.20)] p-4 sm:p-5 md:p-6 backdrop-blur-xl"
            >
              <div className="flex items-center justify-between gap-3 mb-4">
                <h3 className="text-[19px] md:text-[21px] font-extrabold text-white leading-tight">
                  {localizeGuideText('Quick Contact', locale)}
                </h3>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#22C55E]/10 border border-[#22C55E]/20">
                  <span className="relative flex w-2 h-2">
                    <span className="absolute inline-flex w-full h-full rounded-full bg-[#22C55E] opacity-60 animate-ping-dot" />
                    <span className="relative inline-flex w-2 h-2 rounded-full bg-[#22C55E]" />
                  </span>
                  <span className="text-[10.5px] font-extrabold tracking-wider uppercase text-[#22C55E] leading-none">
                    {t.support.online}
                  </span>
                </span>
              </div>

              <div className="space-y-3">
                {channels.map((c) => {
                  const Icon = c.icon;
                  const isWechat = c.key === 'wechat';
                  const Wrapper: any = c.href ? motion.a : motion.div;
                  const wrapperProps = c.href
                    ? {
                        href: c.href,
                        target: c.key === 'whatsapp' ? '_blank' : undefined,
                        rel: c.key === 'whatsapp' ? 'noopener noreferrer' : undefined,
                      }
                    : {};

                  return (
                    <Wrapper
                      key={c.key}
                      {...wrapperProps}
                      className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.035] p-3 transition-all duration-300 hover:-translate-y-0.5 hover:border-[#E88A1E]/35 hover:bg-white/[0.055]"
                    >
                      <div
                        className="w-11 h-11 rounded-[12px] flex items-center justify-center flex-shrink-0"
                        style={{ backgroundColor: `${c.accent}14`, color: c.accent }}
                      >
                        <Icon size={20} strokeWidth={2.1} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-[12px] uppercase tracking-[0.13em] font-extrabold text-white/45">
                            {c.label}
                          </span>
                          {c.fast ? (
                            <span className="rounded-full bg-[#22C55E]/10 border border-[#22C55E]/20 px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wider text-[#22C55E]">
                              {localizeGuideText('Fast', locale)}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[14px] md:text-[15px] font-bold text-white leading-snug break-all">
                          {c.value}
                        </div>
                      </div>
                      {isWechat ? (
                        <button
                          type="button"
                          onClick={() => copyId(c.copyable!, c.key)}
                          className={`h-10 px-3 rounded-[12px] inline-flex items-center justify-center gap-1.5 text-[12px] font-bold transition-all border flex-shrink-0 ${
                            copied === c.key
                              ? 'bg-[#22C55E] text-white border-[#22C55E]'
                              : 'bg-white/[0.045] text-white/75 border-white/10 hover:border-[#E88A1E]/40 hover:text-[#E88A1E]'
                          }`}
                          title={copied === c.key ? t.support.channels.wechat.copied : t.support.channels.wechat.copyId}
                        >
                          {copied === c.key ? (
                            <>
                              <CheckCircle2 size={13} strokeWidth={2.4} />
                              <span className="hidden sm:inline">{t.support.channels.wechat.copied}</span>
                            </>
                          ) : (
                            <>
                              <Copy size={12.5} />
                              <span className="hidden sm:inline">{t.support.channels.wechat.copyId}</span>
                            </>
                          )}
                        </button>
                      ) : (
                        <span
                          className={`h-10 px-3 rounded-[12px] inline-flex items-center justify-center gap-1.5 text-[12px] font-bold border transition-colors flex-shrink-0 ${
                            c.highlight
                              ? 'bg-[#E88A1E] text-white border-[#E88A1E] group-hover:bg-[#D07A16] group-hover:border-[#D07A16]'
                              : 'bg-white/[0.045] text-[#E88A1E] border-[#E88A1E]/40 group-hover:bg-[#E88A1E]/10'
                          }`}
                        >
                          <span className="hidden sm:inline">{c.cta}</span>
                          <ExternalLink size={12.5} />
                        </span>
                      )}
                    </Wrapper>
                  );
                })}
              </div>

              <p className="mt-3 text-[12px] leading-relaxed text-white/45">
                {localizeGuideText('Fastest replies during business hours · GMT+8', locale)}
              </p>
            </motion.aside>

            <motion.div
              variants={cardItemVariants}
              className="rounded-2xl bg-white/[0.03] border border-white/10 shadow-[0_18px_55px_rgba(0,0,0,0.20)] overflow-hidden backdrop-blur-xl"
            >
              <div className="p-4 sm:p-5 md:p-6 w-full">
                <div className="mb-4">
                  <h3 className="text-[21px] md:text-[24px] font-extrabold leading-tight mb-1.5 text-white">
                    {localizeGuideText('Send us a message', locale)}
                  </h3>
                  <p className="text-[13.5px] md:text-[14px] text-white/55 leading-relaxed">
                    {localizeGuideText("Tell us what you need and choose how you'd like us to reply.", locale)}
                  </p>
                </div>

              <AnimatePresence mode="wait">
                {sent ? (
                  <motion.div
                    key="success"
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                    className="rounded-[12px] bg-[#22C55E]/10 border border-[#22C55E]/25 p-6 md:p-7 text-center"
                  >
                    <motion.div
                      initial={{ scale: 0.7, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ delay: 0.1, type: 'spring', stiffness: 260, damping: 18 }}
                      className="mx-auto w-14 h-14 rounded-[12px] bg-[#22C55E] flex items-center justify-center mb-4 shadow-[0_0_0_6px_rgba(34,197,94,0.12)]"
                    >
                      <CheckCircle2 size={28} className="text-white" strokeWidth={2.5} />
                    </motion.div>
                    <h4 className="text-[19px] md:text-[20px] font-bold text-white mb-1.5">
                      {sent === 'whatsapp'
                        ? t.support.form.openingWhatsapp
                        : t.support.form.openingEmail}
                    </h4>
                    <p className="text-[13.5px] md:text-[14px] text-white/55 max-w-sm mx-auto leading-relaxed">
                      {sent === 'whatsapp'
                        ? t.support.form.whatsappDesc
                        : t.support.form.emailDesc}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        router.push('/');
                      }}
                      className="mt-4 h-12 px-6 rounded-[12px] bg-[#E88A1E] text-white text-[14px] font-semibold shadow-[0_4px_12px_rgba(0,0,0,0.06)] hover:bg-[#D07A16] inline-flex items-center gap-1.5"
                    >
                      {t.support.form.backHome}
                      <ArrowRight size={14} />
                    </button>
                  </motion.div>
                ) : (
                  <motion.form
                    key="form"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.3 }}
                    className="space-y-3"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {/* Name */}
                      <div>
                        <label className="block text-[13px] font-semibold text-white mb-1.5">
                          {t.support.form.name}
                        </label>
                        <div className="relative">
                          <User
                            size={15}
                            strokeWidth={2}
                            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35"
                          />
                          <input
                            {...register('name')}
                            placeholder={t.support.form.namePlaceholder}
                            className={`w-full h-11 rounded-[12px] bg-white/[0.045] border pl-10 pr-3.5 text-[14px] text-white placeholder:text-white/35 focus:outline-none transition-all ${
                              errors.name
                                ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-400/20'
                                : 'border-white/10 focus:border-[#E88A1E] focus:ring-2 focus:ring-[#E88A1E]/20'
                            }`}
                          />
                        </div>
                        {errors.name && (
                          <p className="mt-1.5 text-[12px] text-red-400 font-medium">
                            {errors.name.message}
                          </p>
                        )}
                      </div>

                      {/* Email */}
                      <div>
                        <label className="block text-[13px] font-semibold text-white mb-1.5">
                          {t.support.form.email}
                        </label>
                        <div className="relative">
                          <Mail
                            size={15}
                            strokeWidth={2}
                            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35"
                          />
                          <input
                            type="email"
                            {...register('email')}
                            placeholder={t.support.form.emailPlaceholder}
                            className={`w-full h-11 rounded-[12px] bg-white/[0.045] border pl-10 pr-3.5 text-[14px] text-white placeholder:text-white/35 focus:outline-none transition-all ${
                              errors.email
                                ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-400/20'
                                : 'border-white/10 focus:border-[#E88A1E] focus:ring-2 focus:ring-[#E88A1E]/20'
                            }`}
                          />
                        </div>
                        {errors.email && (
                          <p className="mt-1.5 text-[12px] text-red-400 font-medium">
                            {errors.email.message}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Message */}
                    <div>
                      <label className="block text-[13px] font-semibold text-white mb-1.5">
                        {t.support.form.message}
                      </label>
                      <div className="relative">
                        <FileText
                          size={15}
                          strokeWidth={2}
                          className="absolute left-3.5 top-3.5 text-white/35"
                        />
                        <textarea
                          rows={3}
                          {...register('message')}
                          placeholder={t.support.form.messagePlaceholder}
                          className={`w-full min-h-[84px] rounded-[12px] bg-white/[0.045] border pl-10 pr-3.5 py-3.5 text-[14px] text-white placeholder:text-white/35 focus:outline-none transition-all resize-none ${
                            errors.message
                              ? 'border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-400/20'
                              : 'border-white/10 focus:border-[#E88A1E] focus:ring-2 focus:ring-[#E88A1E]/20'
                          }`}
                        />
                      </div>
                      {errors.message && (
                        <p className="mt-1.5 text-[12px] text-red-400 font-medium">
                          {errors.message.message}
                        </p>
                      )}
                    </div>

                    {/* Submit Buttons - Two options side by side */}
                    <div className="pt-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={handleSubmit((v) => submitVia(v, 'email'))}
                        className="h-11 rounded-[12px] bg-white/[0.045] border border-[#E88A1E]/45 text-[#E88A1E] text-[14px] font-semibold hover:bg-[#E88A1E]/10 transition-colors inline-flex items-center justify-center gap-1.5"
                      >
                        {t.support.form.submitEmail}
                        <Mail size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={handleSubmit((v) => submitVia(v, 'whatsapp'))}
                        className="h-11 rounded-[12px] bg-[#E88A1E] text-white text-[14px] font-semibold hover:bg-[#D07A16] transition-colors inline-flex items-center justify-center gap-1.5 shadow-[0_10px_28px_rgba(232,138,30,0.22)]"
                      >
                        {t.support.form.submitWhatsApp}
                        <Smartphone size={15} />
                      </button>
                    </div>
                    <p className="text-[10.5px] leading-relaxed text-white/40 text-center pt-0.5">
                      {t.support.form.privacy}
                    </p>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>
            </motion.div>
          </motion.div>
        </div>
      </div>
    </motion.section>
  );
}
