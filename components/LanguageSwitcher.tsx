'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Globe } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { type Locale } from '@/lib/i18n/config';

const publicLocales = [
  { code: 'en', label: 'English', shortLabel: 'EN' },
  { code: 'zh-CN', label: '简体中文', shortLabel: '中文' },
] as const;

export default function LanguageSwitcher() {
  const { locale, setLocale } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  const isZh = locale === 'zh-CN';
  const activeCode = isZh ? 'zh-CN' : 'en';

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const select = (next: Locale) => {
    if (next !== locale) {
      setLocale(next);
    }
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm font-semibold text-white/90 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={isZh ? '切换语言' : 'Change language'}
      >
        <Globe size={15} className="text-[#E88A1E]" />

        <span className="inline font-bold sm:hidden">
          {isZh ? '中文' : 'EN'}
        </span>
        <span className="hidden font-bold sm:inline">
          {isZh ? '中文' : 'English'}
        </span>

        <ChevronDown
          size={14}
          className={`text-white/60 transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -5, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -5, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 top-full z-[100] mt-2 w-48 overflow-hidden rounded-xl border border-white/12 bg-[#0c0f1d] p-1.5 shadow-2xl backdrop-blur-xl"
            role="listbox"
          >
            {publicLocales.map((option) => {
              const active =
                option.code === activeCode || (option.code === 'zh-CN' && isZh);

              return (
                <button
                  type="button"
                  key={option.code}
                  onClick={() => select(option.code as Locale)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${
                    active
                      ? 'bg-[#E88A1E]/15 font-bold text-[#E88A1E]'
                      : 'text-white/80 hover:bg-white/[0.07] hover:text-white'
                  }`}
                  role="option"
                  aria-selected={active}
                >
                  <span className="font-medium">{option.label}</span>

                  {active && (
                    <span className="ml-auto h-2 w-2 rounded-full bg-[#E88A1E] shadow-[0_0_8px_rgba(232,138,30,0.8)]" />
                  )}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
