import LocalizedText from '@/components/i18n/LocalizedText';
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

const chinaCopy: Record<string, string> = {
  "Fast everyday connections": "快速日常连接",
  "STEA VPN is designed for browsing, communication, development work, AI tools, streaming and other everyday internet use.": "STEA VPN 适用于浏览、沟通、开发工作、AI 工具、流媒体及其他日常网络需求。",
  "Affordable plans": "实惠套餐",
  "Start with low-cost monthly plans instead of paying for an expensive long-term subscription before you know what fits you.": "在确认适合的方案之前，先从低成本月度套餐开始，无需支付昂贵的长期订阅。",
  "Compatible client setup": "兼容客户端设置",
  "Current plans are delivered manually as subscription links. Check the client and device compatibility before ordering.": "当前套餐以订阅链接形式人工交付。下单前请确认客户端和设备兼容性。",
  "Setup guides for your devices": "设备设置指南",
  "Explore setup guides for iPhone, Android, Windows, macOS and Linux. Availability depends on your plan.": "查看 iPhone、Android、Windows、macOS 和 Linux 设置指南。可用性取决于您的套餐。",
  "Students in China": "在中国留学的学生",
  "Useful for students who need a simple VPN for study, communication, coding, research and international services.": "适合需要简单 VPN 进行学习、沟通、编程、研究及访问国际服务的学生。",
  "Travelers and visitors": "旅行者与访客",
  "A practical option for people visiting China who want a straightforward VPN setup before or during their trip.": "适合希望在访华前或旅行期间简单设置 VPN 的用户。",
  "Developers and remote workers": "开发人员与远程工作者",
  "Built for people who regularly use international developer tools, cloud platforms, collaboration services and AI products.": "适合经常使用国际开发工具、云平台、协作服务及 AI 产品的用户。",
  "Everyday users": "日常用户",
  "Simple enough for users who just want to connect without spending time managing complicated VPN settings.": "无需花费时间管理复杂 VPN 设置，即可简单连接。",
  "Is STEA VPN made for users in China?": "STEA VPN 是否适合中国用户？",
  "Travelers and students can compare plan options. Actual availability, connectivity and applicable local requirements must be confirmed before purchasing.": "旅行者和学生可以比较套餐选项。购买前必须确认实际可用性、连接状况及适用的当地要求。",
  "Is STEA VPN cheap?": "STEA VPN 价格实惠吗？",
  "STEA VPN offers low-cost plans including smaller monthly options, so users can start with a lower commitment and move to a larger plan when needed.": "STEA VPN 提供低成本套餐，包括小额月度选项，用户可以低成本起步，并按需升级。",
  "Which devices can I use?": "支持哪些设备？",
  "STEA VPN provides setup guidance for iPhone, iPad, Android, Windows, macOS and Linux.": "STEA VPN 提供 iPhone、iPad、Android、Windows、macOS 和 Linux 的设置指南。",
  "How do I connect?": "如何连接？",
  "After staff confirm and deliver your access, open your dashboard for the subscription link or manual app instructions and follow your device guide.": "工作人员确认并交付访问权限后，请打开控制面板获取订阅链接或应用操作说明，并按照设备指南连接。",
  "Can I choose different server locations?": "可以选择不同的服务器地区吗？",
  "Locations depend on the supplier and plan. Confirm available locations with support before purchasing.": "可用地区取决于供应商和套餐。购买前请向客服确认。",
  "Does STEA VPN guarantee access to every website or service?": "STEA VPN 是否保证访问所有网站或服务？",
  "No VPN should promise permanent access to every website or service. Internet conditions, platforms and network restrictions can change. STEA VPN focuses on providing a reliable VPN service and continuing to improve its network.": "任何 VPN 都不应承诺永久访问所有网站或服务。网络状况、平台和限制均可能变化。STEA VPN 致力于提供可靠服务并持续改善网络。",
  "60GB monthly plan from ¥5.99": "60GB 月度套餐低至 ¥5.99",
  "250GB monthly plan from ¥9.99": "250GB 月度套餐低至 ¥9.99",
  "500GB monthly plan from ¥14.99": "500GB 月度套餐低至 ¥14.99",
  "CNY and USD pricing available": "支持人民币和美元定价",
  "Choose a plan": "选择套餐",
  "Select the plan and currency that fit you.": "选择适合您的套餐和币种。",
  "Create your account": "创建账户",
  "Your STEA dashboard manages your VPN access.": "在 STEA 控制面板管理您的 VPN 访问权限。",
  "Wait for activation": "等待激活",
  "Our team confirms and delivers access.": "我们的团队确认并交付访问权限。",
  "Connect": "连接",
  "Follow the compatible app or subscription-link guide.": "按照兼容应用或订阅链接指南进行连接。"
};

const SITE = 'https://steavpn.stea.africa';

export const metadata: Metadata = basePublicMeta({
  title: 'VPN for China — Setup & Connection Guide',
  description:
    'Set up STEA VPN to connect through regions nearby China with a compatible client. Compare options for travel and study, and confirm local requirements before buying.',
  path: '/vpn-for-china/',
  keywords: [
    'VPN for China',
    'China VPN setup',
    'VPN client setup',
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
    title: 'Compatible client setup',
    body:
      'Current plans are delivered manually as subscription links. Check the client and device compatibility before ordering.',
  },
  {
    icon: Smartphone,
    title: 'Setup guides for your devices',
    body:
      'Explore setup guides for iPhone, Android, Windows, macOS and Linux. Availability depends on your plan.',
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
      'Travelers and students can compare plan options. Actual availability, connectivity and applicable local requirements must be confirmed before purchasing.',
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
      'After staff confirm and deliver your access, open your dashboard for the subscription link or manual app instructions and follow your device guide.',
  },
  {
    q: 'Can I choose different server locations?',
    a:
      'Locations depend on the supplier and plan. Confirm available locations with support before purchasing.',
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
      'Compare existing manual VPN plans and setup guides; confirm your device and local availability before buying.',
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: 'CNY',
      lowPrice: '5.99',
      offerCount: '8',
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
              <LocalizedText en={"Travel and study planning"} zh={"旅行与留学规划"} />
            </div>

            <h1 className="text-4xl font-black leading-[1.05] tracking-tight text-white sm:text-5xl md:text-6xl lg:text-[68px]">
              <LocalizedText en={"Find a suitable"} zh={"查找适合您的"} />
              <span className="block bg-gradient-to-r from-[#E88A1E] via-[#F59E0B] to-[#FBBF24] bg-clip-text text-transparent">
                <LocalizedText en={"VPN for China"} zh={"适用于中国的 VPN"} />
              </span>
            </h1>

            <p className="mx-auto mt-6 max-w-3xl text-base leading-7 text-white/65 sm:text-lg sm:leading-8">
              <LocalizedText en={"Compare plan options for a visit, study or longer stay. Confirm local requirements, availability and compatible clients before buying."} zh={"比较短期访问、留学或长期居留的套餐。购买前请确认当地要求、可用性及客户端兼容性。"} />
            </p>

            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <Link
                href="/pricing/?use=travel"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#E88A1E] to-[#F59E0B] px-6 text-sm font-bold text-white shadow-[0_14px_40px_rgba(232,138,30,.22)] transition hover:-translate-y-0.5"
              >
                <LocalizedText en={"See VPN plans"} zh={"查看 VPN 套餐"} />
                <ArrowRight className="h-4 w-4" />
              </Link>

              <Link
                href="/guide/"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.045] px-6 text-sm font-bold text-white transition hover:border-[#E88A1E]/35 hover:bg-white/[0.07]"
              >
                <LocalizedText en={"View setup guide"} zh={"查看设置指南"} />
              </Link>
            </div>

            <div className="mt-7 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-white/50 sm:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <LocalizedText en={"Monthly plans from ¥5.99"} zh={"月度套餐低至 ¥5.99"} />
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <LocalizedText en={"Client setup guides"} zh={"客户端设置指南"} />
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <LocalizedText en={"Check device compatibility"} zh={"确认设备兼容性"} />
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-7 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-black uppercase tracking-[0.16em] text-[#E88A1E]">
            <LocalizedText en={"Why STEA VPN"} zh={"为什么选择 STEA VPN"} />
          </p>
          <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
            <LocalizedText en={"VPN service designed to stay simple"} zh={"简单易用的 VPN 服务"} />
          </h2>
          <p className="mt-4 text-base leading-7 text-white/55">
            <LocalizedText en={"Many users do not need complicated VPN dashboards or expensive subscriptions. STEA VPN focuses on the parts that matter most: clear pricing, straightforward setup and reliable everyday use."} zh={"许多用户并不需要复杂的控制面板或昂贵的订阅。STEA VPN 专注于透明定价、简便设置及可靠的日常使用。"} />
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

              <h3 className="mt-5 text-xl font-bold text-white"><LocalizedText en={title} zh={chinaCopy[title] || title} /></h3>
              <p className="mt-2 text-sm leading-6 text-white/55"><LocalizedText en={body} zh={chinaCopy[body] || body} /></p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[0.018]">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-7 lg:px-8 lg:py-24">
          <div className="grid gap-10 lg:grid-cols-[1.05fr_.95fr] lg:items-center">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.16em] text-[#E88A1E]">
                <LocalizedText en={"China-focused value"} zh={"面向中国用户的实用方案"} />
              </p>

              <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
                <LocalizedText en={"Cheap VPN pricing without a long commitment"} zh={"无需长期承诺的实惠 VPN"} />
              </h2>

              <p className="mt-5 text-base leading-7 text-white/60">
                <LocalizedText en={"If you are comparing VPNs for China, price matters. STEA VPN lets you start small instead of forcing you into an expensive annual plan."} zh={"比较中国 VPN 时，价格是重要因素。STEA VPN 支持低成本起步，无需先购买昂贵的年度套餐。"} />
              </p>

              <div className="mt-7 space-y-3">
                {[
                  '60GB monthly plan from ¥5.99',
                  '250GB monthly plan from ¥9.99',
                  '500GB monthly plan from ¥14.99',
                  'CNY and USD pricing available',
                ].map((item) => (
                  <div
                    key={item}
                    className="flex items-center gap-3 text-sm text-white/70"
                  >
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                    <span><LocalizedText en={item} zh={chinaCopy[item] || item} /></span>
                  </div>
                ))}
              </div>

              <Link
                href="/pricing/?use=travel"
                className="mt-8 inline-flex items-center gap-2 text-sm font-bold text-[#F5A742] transition hover:text-[#FFB95D]"
              >
                <LocalizedText en={"Compare all plans"} zh={"比较全部套餐"} />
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
                    <LocalizedText en={"Simple connection flow"} zh={"简单连接流程"} />
                  </p>
                  <p className="text-xs text-white/45">
                    <LocalizedText en={"From account to connected device"} zh={"从注册账户到连接设备"} />
                  </p>
                </div>
              </div>

              <ol className="mt-7 space-y-5">
                {[
                  ['1', 'Choose a plan', 'Select the plan and currency that fit you.'],
                  ['2', 'Create your account', 'Your STEA dashboard manages your VPN access.'],
                  ['3', 'Wait for activation', 'Our team confirms and delivers access.'],
                  ['4', 'Connect', 'Follow the compatible app or subscription-link guide.'],
                ].map(([n, title, body]) => (
                  <li key={n} className="flex gap-4">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E88A1E]/30 bg-[#E88A1E]/10 text-xs font-black text-[#F5A742]">
                      {n}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-white"><LocalizedText en={title} zh={chinaCopy[title] || title} /></p>
                      <p className="mt-1 text-xs leading-5 text-white/45"><LocalizedText en={body} zh={chinaCopy[body] || body} /></p>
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
            <LocalizedText en={"Who is it for?"} zh={"适合哪些用户？"} />
          </p>

          <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
            <LocalizedText en={"A practical VPN for people living, studying or traveling in China"} zh={"适合在中国生活、学习或旅行的实用 VPN"} />
          </h2>
        </div>

        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {audience.map((item) => (
            <article
              key={item.title}
              className="rounded-2xl border border-white/10 bg-white/[0.03] p-6"
            >
              <h3 className="text-lg font-bold text-white"><LocalizedText en={item.title} zh={chinaCopy[item.title] || item.title} /></h3>
              <p className="mt-2 text-sm leading-6 text-white/55"><LocalizedText en={item.body} zh={chinaCopy[item.body] || item.body} /></p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[0.018]">
        <div className="mx-auto max-w-4xl px-5 py-16 sm:px-7 lg:px-8 lg:py-24">
          <p className="text-xs font-black uppercase tracking-[0.16em] text-[#E88A1E]">
            <LocalizedText en={"Helpful information"} zh={"实用信息"} />
          </p>

          <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
            <LocalizedText en={"What to know before choosing a VPN for China"} zh={"选择适用于中国的 VPN 前须知"} />
          </h2>

          <div className="mt-8 space-y-5 text-sm leading-7 text-white/60 sm:text-base">
            <p>
              <LocalizedText en={"VPN performance can vary by network, city, internet provider, server load and current network conditions. A VPN that works well for one user may behave differently on another connection."} zh={"VPN 表现因网络、城市、网络服务商、服务器负载及当前网络状况而异。对一位用户有效的连接，在另一用户的网络上可能表现不同。"} />
            </p>

            <p>
              <LocalizedText en={"For that reason, STEA VPN focuses on flexible plans and multiple server locations rather than claiming that one server or route will permanently work best for everyone."} zh={"因此，STEA VPN 提供灵活套餐和多地区服务器，而不承诺某一服务器或线路始终适合所有用户。"} />
            </p>

            <p>
              <LocalizedText en={"Check applicable local rules and ask support about compatible devices and current availability before purchasing."} zh={"购买前请了解适用的当地规定，并向客服确认兼容设备和当前可用性。"} />
            </p>
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/servers/"
              className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-white transition hover:border-[#E88A1E]/35"
            >
              <LocalizedText en={"View server locations"} zh={"查看服务器地区"} />
            </Link>

            <Link
              href="/guide/"
              className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-white transition hover:border-[#E88A1E]/35"
            >
              <LocalizedText en={"Setup guides"} zh={"设置指南"} />
            </Link>

            <Link
              href="/faq/"
              className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-white transition hover:border-[#E88A1E]/35"
            >
              <LocalizedText en={"Read FAQ"} zh={"查看常见问题"} />
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-5 py-16 sm:px-7 lg:px-8 lg:py-24">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-[#E88A1E]">
          <LocalizedText en={"VPN for China FAQ"} zh={"中国 VPN 常见问题"} />
        </p>

        <h2 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
          <LocalizedText en={"Common questions"} zh={"常见问题"} />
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
            <LocalizedText en={"Ready to try STEA VPN?"} zh={"准备好尝试 STEA VPN 了吗？"} />
          </h2>

          <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-white/55 sm:text-base">
            <LocalizedText en={"Start with an affordable monthly plan and choose the bandwidth that matches how you use the internet."} zh={"从实惠的月度套餐开始，选择适合您使用需求的流量额度。"} />
          </p>

          <Link
            href="/pricing/?use=travel"
            className="mt-7 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#E88A1E] to-[#F59E0B] px-6 text-sm font-bold text-white shadow-[0_14px_40px_rgba(232,138,30,.22)]"
          >
            <LocalizedText en={"View STEA VPN pricing"} zh={"查看 STEA VPN 价格"} />
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </main>
  );
}