'use client';

import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ChevronDown, ArrowRight } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { type SectionId } from '@/lib/animations';
import { useRouter } from 'next/navigation';

interface Props {
  navigate?: (s: SectionId) => void;
}

export default function FAQSection(_props: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const shouldReduceMotion = useReducedMotion();
  const [open, setOpen] = useState<number | null>(0);

  // STEA_COMPACT_ANIMATED_FAQ — content comes from i18n dictionary.
  const faqs = Array.isArray(t.faq?.questions)
    ? t.faq.questions
    : [
        {
          question: 'What payment methods do you accept?',
          answer: 'We accept cards and Stripe-supported methods; see the FAQ dictionary for localized copy.',
        },
      ];

  return (
    <motion.section
      id="faq"
      initial={shouldReduceMotion ? false : { opacity: 0, y: 18 }}
      whileInView={shouldReduceMotion ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="relative w-full bg-[#080a12] text-white"
    >
      <div className="w-full px-4 py-7 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
        <div className="mx-auto max-w-[900px]">
          <div className="mb-4 text-center sm:mb-5">
            <h2 className="mb-1.5 text-[27px] font-bold leading-tight text-white sm:text-[34px] md:text-[38px]">
              {t.faq.title}
            </h2>
            <p className="text-[14px] font-medium text-white/58 sm:text-[15px]">
              {t.faq.headerSubtitle}
            </p>
          </div>

          <motion.div
            initial={shouldReduceMotion ? false : 'hidden'}
            whileInView={shouldReduceMotion ? undefined : 'show'}
            viewport={{ once: true }}
            variants={{
              hidden: {},
              show: { transition: { staggerChildren: 0.06, delayChildren: 0.08 } },
            }}
            className="mb-4 space-y-2.5 sm:mb-5"
          >
            {faqs.map((f: { question: string; answer: string }, i: number) => {
              const isOpen = open === i;
              return (
                <motion.div
                  key={f.question}
                  variants={{
                    hidden: { opacity: 0, y: 10 },
                    show: {
                      opacity: 1,
                      y: 0,
                      transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] },
                    },
                  }}
                  whileHover={shouldReduceMotion ? undefined : { y: -2 }}
                  className={`overflow-hidden rounded-[17px] border transition-colors duration-200 ${
                    isOpen
                      ? 'border-stea-primary/55 bg-white/[0.065] shadow-[0_14px_36px_rgba(0,0,0,0.22)]'
                      : 'border-white/[0.09] bg-white/[0.04] hover:border-stea-primary/30'
                  }`}
                >
                  <button
                    onClick={() => setOpen(isOpen ? null : i)}
                    className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left sm:min-h-[68px] sm:px-5"
                    aria-expanded={isOpen}
                  >
                    <span
                      className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] border text-[12px] font-bold ${
                        isOpen
                          ? 'border-stea-primary/45 bg-stea-primary/12 text-stea-primary'
                          : 'border-white/[0.08] bg-white/[0.045] text-white/52'
                      }`}
                    >
                      {i + 1}
                    </span>

                    <h3 className="flex-1 pr-1 text-[14.5px] font-semibold leading-snug text-white sm:text-[16px]">
                      {f.question}
                    </h3>

                    <motion.span
                      animate={{ rotate: isOpen ? 180 : 0 }}
                      transition={
                        shouldReduceMotion
                          ? { duration: 0 }
                          : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
                      }
                      className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] ${
                        isOpen
                          ? 'text-stea-primary'
                          : 'text-white/48'
                      }`}
                    >
                      <ChevronDown size={16} strokeWidth={2.3} />
                    </motion.span>
                  </button>

                  <div
                    className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${
                      isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                    }`}
                  >
                    <div className="min-h-0 overflow-hidden">
                      <div className="pb-4 pl-[60px] pr-5 pt-0 sm:pl-[72px] sm:pr-6">
                        <div className="border-t border-white/[0.08] pt-3">
                          <p className="max-w-2xl text-[13.5px] leading-6 text-white/62 sm:text-[14px]">
                            {f.answer}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>

          <motion.div
            initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
            whileInView={shouldReduceMotion ? undefined : { opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.35, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="text-center"
          >
            <button
              onClick={() => {
                router.push('/support');
              }}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.055] px-4 text-[13.5px] font-semibold text-white transition hover:-translate-y-px hover:border-stea-primary/45 hover:text-stea-primary motion-reduce:transition-none motion-reduce:hover:translate-y-0"
            >
              {t.faq.cta}
              <ArrowRight size={14} />
            </button>
          </motion.div>
        </div>
      </div>
    </motion.section>
  );
}
