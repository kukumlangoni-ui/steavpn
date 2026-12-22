'use client';

import LocalizedText from '@/components/i18n/LocalizedText';
import { motion } from 'framer-motion';
import Link from 'next/link';
import { Smartphone, Laptop, Monitor, Download, ArrowRight } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/I18nProvider';

export default function DownloadPage() {
  const { t, locale } = useTranslation();

  const setupPortal = 'https://sites.stea.africa/';
  const platforms = [
    { icon: Smartphone, name: 'iOS', desc: 'iPhone & iPad', href: setupPortal },
    { icon: Smartphone, name: 'Android', desc: locale==='zh-CN'?'全部 Android 设备':'All Android devices', href: setupPortal },
    { icon: Laptop, name: 'macOS', desc: locale==='zh-CN'?'Apple 芯片 Mac':'Apple Silicon Macs', href: setupPortal },
    { icon: Monitor, name: 'Windows', desc: 'Windows 10/11', href: setupPortal },
    { icon: Monitor, name: 'Linux', desc: locale==='zh-CN'?'全部发行版':'All distributions', href: setupPortal },
  ];

  return (
    <section className="relative min-h-[80vh] w-full flex items-center py-20 md:py-24 bg-stea-bg-primary overflow-hidden">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(900px 500px at 50% -10%, rgba(232,138,30,0.10) 0%, transparent 65%)',
        }}
      />
      <div className="relative w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center mb-10"
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-stea-primary/10 text-stea-primary text-[12.5px] font-bold mb-4">
            <Download size={13} />
            {t.nav.download}
          </div>
          <h1 className="text-[30px] sm:text-[36px] md:text-[44px] font-bold tracking-tight text-stea-text-primary mb-3">
            <LocalizedText en={"Choose your device"} zh={"选择您的设备"} />
          </h1>
          <p className="text-[15px] md:text-[17px] text-stea-text-secondary max-w-2xl mx-auto">
            <LocalizedText en={"Download the recommended client and follow the step-by-step setup guide."} zh={"下载推荐的客户端，按照步骤完成设置。"} />
          </p>
        </motion.div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 max-w-4xl mx-auto">
          {platforms.map((p, i) => {
            const Icon = p.icon;
            return (
              <motion.div
                key={p.name}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.4, delay: i * 0.08 }}
              >
                <Link
                  href={p.href}
                  className="group block rounded-2xl border border-white/10 bg-white/[0.045] backdrop-blur-xl p-5 card-hover"
                >
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-stea-primary/10 text-stea-primary">
                      <Icon size={20} />
                    </div>
                    <div>
                      <h3 className="font-bold text-stea-text-primary text-[16px]">{p.name}</h3>
                      <p className="text-[12px] text-stea-text-light">{p.desc}</p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-stea-primary group-hover:gap-2.5 transition-all">
                    {t.nav.guide}
                    <ArrowRight size={14} />
                  </span>
                </Link>
              </motion.div>
            );
          })}
        </div>

        <motion.div
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.4 }}
          className="text-center mt-10"
        >
          <Link
            href="/pricing"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-stea-primary text-white text-[14px] font-semibold shadow-stea-sm hover:bg-stea-primary-hover transition-all"
          >
            <LocalizedText en={"View Plans"} zh={"查看套餐"} />
            <ArrowRight size={15} />
          </Link>
        </motion.div>
      </div>
    </section>
  );
}
