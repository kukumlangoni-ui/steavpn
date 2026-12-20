'use client';

import Link from 'next/link';
import { ArrowLeft, ExternalLink } from 'lucide-react';

import { useTranslation } from '@/lib/i18n/I18nProvider';

export default function TermsPage() {
  const { t } = useTranslation();
  const terms = t.terms;

  return (
    <main className="min-h-screen bg-[#070914] text-white">
      <section className="mx-auto w-full max-w-5xl px-4 pb-20 pt-28 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl">
          <div className="mb-8">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-semibold text-white/55 transition hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              STEA VPN
            </Link>
          </div>

          <header className="mb-10">
            <p className="text-xs font-black uppercase tracking-[0.28em] text-stea-primary">
              {terms.eyebrow}
            </p>

            <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
              {terms.title}
            </h1>

            <p className="mt-4 text-base leading-7 text-white/62">
              {terms.intro}
            </p>

            <p className="mt-4 text-xs font-semibold text-white/35">
              {terms.lastUpdated}
            </p>
          </header>

          <div className="space-y-5">
            {terms.sections.map((section: { title: string; body: string }, index: number) => (
              <article
                key={`${section.title}-${index}`}
                className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-5 sm:p-6"
              >
                <h2 className="text-lg font-black tracking-tight text-white">
                  {section.title}
                </h2>

                <p className="mt-3 text-sm leading-7 text-white/58">
                  {section.body}
                </p>
              </article>
            ))}
          </div>

          <section className="mt-8 rounded-2xl border border-stea-primary/20 bg-stea-primary/[0.05] p-5 sm:p-6">
            <h2 className="text-lg font-black text-white">
              {terms.contactTitle}
            </h2>

            <p className="mt-2 text-sm leading-7 text-white/58">
              {terms.contactBody}
            </p>

            <Link
              href="/support"
              className="mt-5 inline-flex items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.055] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-white/[0.09]"
            >
              {t.support.cta}
              <ExternalLink className="h-4 w-4" />
            </Link>
          </section>
        </div>
      </section>
    </main>
  );
}
