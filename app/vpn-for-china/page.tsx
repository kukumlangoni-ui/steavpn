import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Globe2,
  ShieldCheck,
  Smartphone,
  Zap,
  WalletCards,
  Wifi,
} from 'lucide-react';
import { basePublicMeta } from '@/lib/seo';

const SITE = 'https://steavpn.stea.africa';

export const metadata: Metadata = basePublicMeta({
  title: 'VPN for China — Setup & Connection Guide',
  description:
    'Set up STEA VPN to connect through regions nearby China using WireGuard. Includes setup guidance and recommended server regions for travel and study use cases.',
  path: '/vpn-for-china/',
  keywords: [
    'VPN for China',
    'China VPN setup',
    'WireGuard China',
    'VPN for study abroad',
    'VPN for travel in Asia',
    'VPN setup guide',
  ],
});

const benefits = [
  {
    icon: Zap,
    title: 'Fast everyday connections',
    body:
      'STEA VPN is designed for browsing, communication, development work, AI tools, streaming and other everyday internet use.',
  },
  {
    icon: WalletCards,
    title: 'Affordable plans',
    body:
      'Start with low-cost monthly plans instead of paying for an expensive long-term subscription before you know what fits you.',
  },
  {
    icon: ShieldCheck,
    title: 'Modern WireGuard connection',
    body:
      'Your STEA VPN account provides a WireGuard configuration you can use with the official WireGuard app on supported devices.',
  },
  {
    icon: Smartphone,
    title: 'Works across your devices',
    body:
      'Use STEA VPN on iPhone, Android, Windows, macOS and Linux with step-by-step setup guides.',
  },
];

const audience = [
  {
    title: 'Students in China',
    body:
      'Useful for students who need a simple VPN for study, communication, coding, research and international services.',
  },
  {
    title: 'Travelers and visitors',
    body:
      'A practical option for people visiting China who want a straightforward VPN setup before or during their trip.',
  },
  {
    title: 'Developers and remote workers',
    body:
      'Built for people who regularly use international developer tools, cloud platforms, collaboration services and AI products.',
  },
  {
    title: 'Everyday users',
    body:
      'Simple enough for users who just want to connect without spending time managing complicated VPN settings.',
  },
];

const faqs = [
  {
    q: 'Is STEA VPN made for users in China?',
    a:
      'China is one of STEA VPN’s main target markets. The product is designed to provide a simple, affordable VPN experience with WireGuard-based setup and multiple server locations.',
  },
  {
    q: 'Is STEA VPN cheap?',
    a:
      'STEA VPN offers low-cost plans including smaller monthly options, so users can start with a lower commitment and move to a larger plan when needed.',
  },
  {
    q: 'Which devices can I use?',
    a:
      'STEA VPN provides setup guidance for iPhone, iPad, Android, Windows, macOS and Linux.',
  },
  {
    q: 'How do I connect?',
    a:
      'After getting access, open your STEA VPN dashboard, add your device and use the provided WireGuard QR code or configuration file with the official WireGuard app.',
  },
  {
    q: 'Can I choose different server locations?',
    a:
      'STEA VPN provides multiple server locations. Available locations and routing may change as the network grows and is optimized.',
  },
  {
    q: 'Does STEA VPN guarantee access to every website or service?',
    a:
      'No VPN should promise permanent access to every website or service. Internet conditions, platforms and network restrictions can change. STEA VPN focuses on providing a reliable VPN service and continuing to improve its network.',
  },
];

export default function VpnForChinaPage() {
  const softwareSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'STEA VPN',
    applicationCategory: 'SecurityApplication',
    operatingSystem: 'Windows, macOS, Linux, Android, iOS',
    url: SITE,
    description:
      'Affordable VPN service with WireGuard setup and multiple server locations, designed for global users with a strong focus on users in China.',
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: 'CNY',
      lowPrice: '9',
      offerCount: '3',
      url: `${SITE}/pricing/`,
    },
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  };

  return (
    <main className="min-h-screen bg-[#070816] text-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(softwareSchema),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(faqSchema),
        }}
      />

      <section className="relative overflow-hidden border-b border-white/10">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(900px 560px at 50% -5%, rgba(232,138,30,.16), transparent 65%), radial-gradient(700px 460px at 90% 40%, rgba(59,130,246,.07), transparent 70%)',
          }}
        />

        <div className="relative mx-auto max-w-6xl px-5 pb-20 pt-24 sm:px-7 lg:px-8 lg:pb-28 lg:pt-32">
          <div className="mx-auto max-w-4xl text-center">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#E88A1E]/25 bg-[#E88A1E]/10 px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.12em] text-[#F5A742]">
              <Globe2 className="h-4 w-4" />
              Built with China users in mind
            </div>

            <h1 className="text-4xl font-black leading-[1.05] tracking-tight text-white sm:text-5xl md:text-6xl lg:text-[68px]">
              A fast and affordable
              <span className="block bg-gradient-to-r from-[#E88A1E] via-[#F59E0B] to-[#FBBF24] bg-clip-text text-transparent">
                VPN for China
              </span>
            </h1>

            <p className="mx-auto mt-6 max-w-3xl text-base leading-7 text-white/65 sm:text-lg sm:leading-8">
              STEA VPN is built for people who want a simple VPN in China
              without paying premium prices. Connect with WireGuard, choose
              flexible plans, and use STEA VPN across your everyday devices.
            </p>

            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <Link
                href="/pricing/"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#E88A1E] to-[#F59E0B] px-6 text-sm font-bold text-white shadow-[0_14px_40px_rgba(232,138,30,.22)] transition hover:-translate-y-0.5"
              >
                See VPN plans
                <ArrowRight className="h-4 w-4" />
              </Link>

              <Link
                href="/guide/"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.045] px-6 text-sm font-bold text-white transition hover:border-[#E88A1E]/35 hover:bg-white/[0.07]"
              >
                View setup guide
              </Link>
            </div>

            <div className="mt-7 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-white/50 sm:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                Monthly plans from ¥9
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                WireGuard setup
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                Multiple devices
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-7 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-black uppercase tracking-[0.16em] text-[#E88A1E]">
            Why STEA VPN
          </p>
          <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
            VPN service designed to stay simple
          </h2>
          <p className="mt-4 text-base leading-7 text-white/55">
            Many users do not need complicated VPN dashboards or expensive
            subscriptions. STEA VPN focuses on the parts that matter most:
            clear pricing, straightforward setup and reliable everyday use.
          </p>
        </div>

        <div className="mt-12 grid gap-4 md:grid-cols-2">
          {benefits.map(({ icon: Icon, title, body }) => (
            <article
              key={title}
              className="rounded-2xl border border-white/10 bg-white/[0.035] p-6 shadow-[0_16px_50px_rgba(0,0,0,.18)]"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E88A1E]/20 bg-[#E88A1E]/10 text-[#F59E0B]">
                <Icon className="h-5 w-5" />
              </div>

              <h3 className="mt-5 text-xl font-bold text-white">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-white/55">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[0.018]">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-7 lg:px-8 lg:py-24">
          <div className="grid gap-10 lg:grid-cols-[1.05fr_.95fr] lg:items-center">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.16em] text-[#E88A1E]">
                China-focused value
              </p>

              <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
                Cheap VPN pricing without a long commitment
              </h2>

              <p className="mt-5 text-base leading-7 text-white/60">
                If you are comparing VPNs for China, price matters. STEA VPN
                lets you start small instead of forcing you into an expensive
                annual plan.
              </p>

              <div className="mt-7 space-y-3">
                {[
                  '200GB monthly plan from ¥9',
                  '500GB monthly plan from ¥19',
                  '1000GB monthly plan from ¥35',
                  'CNY and USD pricing available',
                ].map((item) => (
                  <div
                    key={item}
                    className="flex items-center gap-3 text-sm text-white/70"
                  >
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>

              <Link
                href="/pricing/"
                className="mt-8 inline-flex items-center gap-2 text-sm font-bold text-[#F5A742] transition hover:text-[#FFB95D]"
              >
                Compare all plans
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="rounded-3xl border border-white/10 bg-[#0B0D1A] p-6 shadow-[0_28px_80px_rgba(0,0,0,.35)] sm:p-8">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
                  <Wifi className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">
                    Simple connection flow
                  </p>
                  <p className="text-xs text-white/45">
                    From account to connected device
                  </p>
                </div>
              </div>

              <ol className="mt-7 space-y-5">
                {[
                  ['1', 'Choose a plan', 'Select the plan and currency that fit you.'],
                  ['2', 'Create your account', 'Your STEA dashboard manages your VPN access.'],
                  ['3', 'Add your device', 'Register the phone, tablet or computer you want to use.'],
                  ['4', 'Connect with WireGuard', 'Scan the QR code or import your STEA configuration.'],
                ].map(([n, title, body]) => (
                  <li key={n} className="flex gap-4">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E88A1E]/30 bg-[#E88A1E]/10 text-xs font-black text-[#F5A742]">
                      {n}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-white">{title}</p>
                      <p className="mt-1 text-xs leading-5 text-white/45">{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-7 lg:px-8 lg:py-24">
        <div className="max-w-3xl">
          <p className="text-xs font-black uppercase tracking-[0.16em] text-[#E88A1E]">
            Who is it for?
          </p>

          <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
            A practical VPN for people living, studying or traveling in China
          </h2>
        </div>

        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {audience.map((item) => (
            <article
              key={item.title}
              className="rounded-2xl border border-white/10 bg-white/[0.03] p-6"
            >
              <h3 className="text-lg font-bold text-white">{item.title}</h3>
              <p className="mt-2 text-sm leading-6 text-white/55">{item.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[0.018]">
        <div className="mx-auto max-w-4xl px-5 py-16 sm:px-7 lg:px-8 lg:py-24">
          <p className="text-xs font-black uppercase tracking-[0.16em] text-[#E88A1E]">
            Helpful information
          </p>

          <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
            What to know before choosing a VPN for China
          </h2>

          <div className="mt-8 space-y-5 text-sm leading-7 text-white/60 sm:text-base">
            <p>
              VPN performance can vary by network, city, internet provider,
              server load and current network conditions. A VPN that works
              well for one user may behave differently on another connection.
            </p>

            <p>
              For that reason, STEA VPN focuses on flexible plans and multiple
              server locations rather than claiming that one server or route
              will permanently work best for everyone.
            </p>

            <p>
              When possible, install your VPN client and save your setup
              information before traveling. If a connection is slow, trying
              another available server can often improve performance.
            </p>
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/servers/"
              className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-white transition hover:border-[#E88A1E]/35"
            >
              View server locations
            </Link>

            <Link
              href="/guide/"
              className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-white transition hover:border-[#E88A1E]/35"
            >
              Setup guides
            </Link>

            <Link
              href="/faq/"
              className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-white transition hover:border-[#E88A1E]/35"
            >
              Read FAQ
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-5 py-16 sm:px-7 lg:px-8 lg:py-24">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-[#E88A1E]">
          VPN for China FAQ
        </p>

        <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
          Common questions
        </h2>

        <div className="mt-8 space-y-3">
          {faqs.map((item) => (
            <details
              key={item.q}
              className="group rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 open:bg-white/[0.045]"
            >
              <summary className="cursor-pointer list-none pr-4 text-sm font-bold text-white sm:text-base">
                {item.q}
              </summary>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-white/55">
                {item.a}
              </p>
            </details>
          ))}
        </div>
      </section>

      <section className="px-5 pb-24 sm:px-7 lg:px-8">
        <div className="mx-auto max-w-5xl overflow-hidden rounded-3xl border border-[#E88A1E]/20 bg-gradient-to-br from-[#E88A1E]/12 via-white/[0.035] to-transparent p-7 text-center shadow-[0_28px_90px_rgba(0,0,0,.28)] sm:p-10">
          <h2 className="text-3xl font-black tracking-tight text-white">
            Ready to try STEA VPN?
          </h2>

          <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-white/55 sm:text-base">
            Start with an affordable monthly plan and choose the bandwidth
            that matches how you use the internet.
          </p>

          <Link
            href="/pricing/"
            className="mt-7 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#E88A1E] to-[#F59E0B] px-6 text-sm font-bold text-white shadow-[0_14px_40px_rgba(232,138,30,.22)]"
          >
            View STEA VPN pricing
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </main>
  );
}