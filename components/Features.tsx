'use client';

import { motion } from 'framer-motion';
import { MonitorPlay, Bot, Globe2, UsersRound } from 'lucide-react';

const features = [
  {
    icon: MonitorPlay,
    title: '4K Streaming Ready',
    desc: 'Designed for smooth 4K UHD streaming on Netflix, YouTube, Disney+, and local platforms.',
    accent: 'stea-primary',
  },
  {
    icon: Bot,
    title: 'Netflix, ChatGPT, Gemini',
    desc: 'Unlock global libraries and leading AI tools from anywhere in the world with region-optimized IPs.',
    accent: 'stea-secure',
  },
  {
    icon: Globe2,
    title: 'Servers Across Multiple Regions',
    desc: 'Premium exit points across Americas, Europe, Asia, and Africa — intelligent routing picks the closest available path.',
    accent: 'stea-connected',
  },
  {
    icon: UsersRound,
    title: 'Device Allowances',
    desc: 'Choose the plan that fits your phones, tablets, and computers, with every device receiving its own VPN profile.',
    accent: 'stea-primary',
  },
];

export default function Features() {
  return (
    <section id="features" className="py-20 md:py-24 bg-white border-y border-stea-border/60">
      <div className="mx-auto max-w-6xl px-5 md:px-8">
        <div className="text-center max-w-2xl mx-auto mb-12 md:mb-14">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-stea-secure/10 text-stea-secure text-[13px] font-semibold mb-5">
            <Bot size={14} />
            Everything you need
          </div>
          <h2 className="text-[32px] md:text-[42px] font-bold tracking-tighter text-stea-text-primary mb-4">
            Built for <span className="text-stea-primary">real people</span>.
          </h2>
          <p className="text-[16px] md:text-[17px] text-stea-text-secondary">
            Premium features at an everyday price.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
          {features.map((f, i) => {
            const Icon = f.icon;
            return (
              <motion.div
                key={f.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-30px' }}
                transition={{ duration: 0.5, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
                className="rounded-2xl bg-stea-bg-white border border-stea-border p-6 md:p-7 card-hover"
              >
                <div
                  className={`w-12 h-12 rounded-xl mb-5 flex items-center justify-center bg-${f.accent}/10 text-${f.accent}`}
                >
                  <Icon size={22} strokeWidth={2} />
                </div>
                <h3 className="text-[17px] font-bold text-stea-text-primary mb-2 tracking-tight">
                  {f.title}
                </h3>
                <p className="text-[14px] leading-relaxed text-stea-text-secondary">{f.desc}</p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
