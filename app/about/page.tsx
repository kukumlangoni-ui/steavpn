'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { Shield, Globe, Zap, Users, ArrowRight } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/I18nProvider';

export default function AboutPage() {
  const { t } = useTranslation();

  const stats = [
    { icon: Globe, value: '12+', label: 'Server Locations' },
    { icon: Zap, value: '10Gbps', label: 'Backbone' },
    { icon: Shield, value: 'AES-256', label: 'Encryption' },
    { icon: Users, value: '∞', label: 'Device Allowances' },
  ];

  return (
    <section className="relative min-h-[80vh] w-full py-20 md:py-24 bg-stea-bg-primary overflow-hidden">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(900px 500px at 50% -10%, rgba(232,138,30,0.08) 0%, transparent 65%)',
        }}
      />
      <div className="relative w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center mb-12"
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-stea-primary/10 text-stea-primary text-[12.5px] font-bold mb-4">
            About STEA VPN
          </div>
          <h1 className="text-[30px] sm:text-[36px] md:text-[44px] font-bold tracking-tight text-stea-text-primary mb-4">
            Secure. Private. Fast.
          </h1>
          <p className="text-[15px] md:text-[17px] text-stea-text-secondary max-w-2xl mx-auto leading-relaxed">
            STEA VPN is built for everyone who needs a fast, private, and affordable VPN.
            With servers across multiple regions worldwide, clear device allowances, and 4K streaming-ready speeds,
            we make internet freedom accessible to all.
          </p>
        </motion.div>

        {/* Stats grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-12">
          {stats.map((s, i) => {
            const Icon = s.icon;
            return (
              <motion.div
                key={s.label}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.4, delay: i * 0.08 }}
                className="rounded-2xl border border-white/10 bg-white/[0.045] backdrop-blur-xl p-5 text-center"
              >
                <div className="w-10 h-10 rounded-xl mx-auto mb-3 flex items-center justify-center bg-stea-primary/10 text-stea-primary">
                  <Icon size={20} />
                </div>
                <div className="text-[24px] font-bold text-stea-text-primary">{s.value}</div>
                <div className="text-[12px] text-stea-text-light font-medium">{s.label}</div>
              </motion.div>
            );
          })}
        </div>

        {/* Mission */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="rounded-3xl border border-white/10 bg-white/[0.045] backdrop-blur-xl p-8 mb-8"
        >
          <h2 className="text-[22px] font-bold text-stea-text-primary mb-3">Our Mission</h2>
          <p className="text-[14.5px] text-stea-text-secondary leading-relaxed">
            We believe internet privacy is a right, not a luxury. That's why STEA VPN offers
            premium-grade encryption, global server access, and streaming-optimized speeds at
            honest prices. No hidden fees, no data logging, no compromises.
          </p>
        </motion.div>

        {/* CTA */}
        <div className="flex flex-col items-center justify-center gap-3 text-center sm:flex-row">
          <Link
            href="/vpn-for-china/"
            className="inline-flex items-center justify-center rounded-2xl border border-stea-primary/30 bg-stea-primary/10 px-6 py-3.5 text-[14px] font-bold text-stea-primary transition-all hover:bg-stea-primary/15"
          >
            VPN for China
          </Link>

          <Link
            href="/pricing"
            className="inline-flex items-center gap-2 px-7 py-3.5 rounded-2xl stea-brand-gradient-to-r text-white text-[15px] font-bold shadow-stea-md hover:shadow-stea-lg transition-all"
          >
            Get Started
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </section>
  );
}
