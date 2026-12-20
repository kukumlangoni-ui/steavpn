'use client';

import Link from 'next/link';
import { useTranslation } from '@/lib/i18n/I18nProvider';

export default function PrivacyPage() {
  const { t } = useTranslation();
  const privacy = t.privacy;

  return (
    <main className="min-h-screen bg-[#070914] text-white">
      <section className="mx-auto w-full max-w-5xl px-5 py-16 sm:px-8 sm:py-20 lg:px-10">
        <div className="mx-auto max-w-3xl">
          <div className="mb-10">
            <p className="text-xs font-black uppercase tracking-[0.22em] text-stea-primary">
              {privacy.eyebrow}
            </p>

            <h1 className="mt-4 text-4xl font-black tracking-tight text-white sm:text-5xl">
              {privacy.title}
            </h1>

            <p className="mt-5 max-w-2xl text-base leading-7 text-white/65 sm:text-lg">
              {privacy.intro}
            </p>

            <p className="mt-4 text-sm text-white/40">
              {privacy.lastUpdated}
            </p>
          </div>

          <div className="space-y-4">
            {privacy.sections.map((section: { title: string; body: string }, index: number) => (
              <section
                key={`${section.title}-${index}`}
                className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 sm:p-6"
              >
                <h2 className="text-lg font-black tracking-tight text-white sm:text-xl">
                  {section.title}
                </h2>

                <p className="mt-3 text-sm leading-7 text-white/60 sm:text-[15px]">
                  {section.body}
                </p>
              </section>
            ))}
          </div>

          <section className="mt-8 rounded-2xl border border-stea-primary/20 bg-stea-primary/[0.05] p-5 sm:p-6">
            <h2 className="text-lg font-black text-white">
              {privacy.contactTitle}
            </h2>

            <p className="mt-3 text-sm leading-7 text-white/60 sm:text-[15px]">
              {privacy.contactBody}
            </p>

            <Link
              href="/support"
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.05] px-5 text-sm font-bold text-white transition hover:bg-white/[0.08]"
            >
              {t.nav.support}
            </Link>
          </section>
        </div>
      </section>
    </main>
  );
}
