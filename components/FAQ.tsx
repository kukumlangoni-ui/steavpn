'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, HelpCircle } from 'lucide-react';

const faqs = [
  {
    q: 'What payment methods do you accept?',
    a: 'STEA VPN uses secure online checkout. Available payment methods are provided securely based on your device, account and region, including supported cards, wallets and local payment options.',
  },
  {
    q: 'Can I change my plan later?',
    a: 'Yes. You can upgrade or downgrade at any time from your account dashboard. Upgrades activate immediately with prorated billing, and downgrades apply at the start of your next billing cycle.',
  },
  {
    q: 'Is there a refund policy?',
    a: 'We offer a 7-day money-back guarantee for first-time purchases. If STEA VPN does not work for you within the first week, contact support and we will refund 100% — no questions asked.',
  },
  {
    q: 'Can I use this on multiple devices?',
    a: 'Your device allowance depends on your STEA VPN plan. Each registered device receives its own secure WireGuard connection.',
  },
  {
    q: 'What server locations are available?',
    a: 'We operate premium VPN servers across North America, Europe, and Asia-Pacific — with nodes in Singapore, Tokyo, Hong Kong, Taiwan, Seoul, London, Frankfurt, New York, and Los Angeles. New nodes are added as the network grows.',
  },
  {
    q: 'How fast will I receive my subscription after payment?',
    a: 'Eligible subscriptions activate automatically after the online payment is securely verified.',
  },
];

export default function FAQ() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section id="faq" className="py-20 md:py-24 bg-stea-bg-primary">
      <div className="mx-auto max-w-3xl px-5 md:px-8">
        <div className="text-center mb-10 md:mb-12">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-stea-primary/10 text-stea-primary text-[13px] font-semibold mb-5">
            <HelpCircle size={14} />
            FAQ
          </div>
          <h2 className="text-[32px] md:text-[42px] font-bold tracking-tighter text-stea-text-primary mb-4">
            Questions, answered.
          </h2>
          <p className="text-[16px] text-stea-text-secondary">
            Can&apos;t find it here? Our team replies within 10 minutes.
          </p>
        </div>

        <div className="space-y-3">
          {faqs.map((f, i) => {
            const isOpen = open === i;
            return (
              <motion.div
                key={f.q}
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: i * 0.03 }}
                className={`rounded-2xl border transition-all overflow-hidden ${
                  isOpen
                    ? 'bg-white border-stea-primary/40 shadow-stea-md'
                    : 'bg-white border-stea-border hover:border-stea-primary/30 shadow-stea-sm'
                }`}
              >
                <button
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="w-full flex items-center gap-4 p-5 md:p-6 text-left"
                >
                  <span
                    className={`inline-flex items-center justify-center w-8 h-8 rounded-lg flex-shrink-0 ${
                      isOpen
                        ? 'bg-stea-primary text-white'
                        : 'bg-stea-bg-secondary text-stea-text-secondary'
                    }`}
                  >
                    <span className="text-[13px] font-bold">{i + 1}</span>
                  </span>

                  <h3 className="flex-1 text-[15.5px] md:text-[16.5px] font-semibold text-stea-text-primary leading-snug pr-2">
                    {f.q}
                  </h3>

                  <motion.span
                    animate={{ rotate: isOpen ? 180 : 0 }}
                    transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                    className={`flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center ${
                      isOpen
                        ? 'bg-stea-primary text-white'
                        : 'bg-stea-bg-secondary text-stea-text-secondary'
                    }`}
                  >
                    <ChevronDown size={16} strokeWidth={2.3} />
                  </motion.span>
                </button>

                <AnimatePresence>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <div className="px-5 md:px-6 pb-6 pl-[84px] md:pl-[88px] pr-6">
                        <div className="pt-1 border-t border-stea-border-subtle" />
                        <p className="mt-4 text-[14.5px] md:text-[15px] leading-relaxed text-stea-text-secondary">
                          {f.a}
                        </p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
