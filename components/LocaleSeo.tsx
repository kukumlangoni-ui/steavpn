'use client';

import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { BRAND, canonicalUrl } from '@/lib/seo';

/**
 * Localized SEO runtime overrides.
 *
 * Why client-side?
 * This Next.js site uses static export (`output: 'export'`) with single-URL
 * i18n (no /en /zh route prefixes, only ?lang= or localStorage).
 * Static `metadata` is English by construction of the build. We therefore
 * hydrate the <title>, meta description, OG tags and canonical language
 * after hydration, matching the user's actual locale.
 *
 * Crawlers that run JS (Google, Bing) will pick up the zh-CN overrides on
 * repeat/indexed visits if users arrive with locale persisted; the
 * static metadata remains English as a safe indexable baseline.
 */

type Locale = 'en' | 'zh-CN';

interface SeoRecord {
  title: Record<Locale, string>;
  description: Record<Locale, string>;
  keywords?: Partial<Record<Locale, string[]>>;
  ldjson?: (locale: Locale, url: string) => unknown[] | undefined;
}

const tHome: SeoRecord = {
  title: {
    en: `${BRAND} — Fast, Private & Secure VPN`,
    'zh-CN': `${BRAND} — 快速、私密、安全的 VPN`,
  },
  description: {
    en: 'Secure your internet connection with STEA VPN. Easy app setup, multi-device support, and VPN servers across multiple regions.',
    'zh-CN': '使用 STEA VPN 保护您的互联网连接。支持多平台客户端简易设置，多设备连接，多区域 VPN 服务器。',
  },
  ldjson: (locale, url) => [
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: BRAND,
      applicationCategory: 'SecurityApplication',
      operatingSystem: ['Windows', 'macOS', 'Android', 'iOS', 'Linux'].join(','),
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
      inLanguage: locale === 'zh-CN' ? 'zh-CN' : 'en',
      url,
      description:
        locale === 'zh-CN'
          ? '使用 STEA VPN 保护您的互联网连接。支持多平台客户端简易设置，多设备连接，多区域 VPN 服务器。'
          : 'Secure your internet connection with STEA VPN. Easy app setup, multi-device support, and VPN servers across multiple regions.',
    },
  ],
};

const PAGES: Record<string, SeoRecord> = {
  '/': tHome,
  '/pricing': {
    title: {
      en: 'Pricing — Simple, Fast & Secure VPN Plans',
      'zh-CN': '价格 — 简单、快速、安全的 VPN 套餐',
    },
    description: {
      en: 'Choose a SteaVPN plan — monthly, yearly, or a one-time Data Saver. Fast, secure, unlocked internet with prices in CNY, USD, AED, and TZS.',
      'zh-CN': '选择 SteaVPN 套餐 — 月付、年付或一次性 Data Saver。快速、安全、畅享解锁网络，支持 CNY、USD、AED 和 TZS 价格显示。',
    },
    keywords: {
      en: ['VPN pricing', 'cheap VPN plans', 'SteaVPN plans', 'monthly VPN', 'yearly VPN'],
      'zh-CN': ['VPN 价格', 'VPN 套餐', 'SteaVPN 套餐', '月付 VPN', '年付 VPN'],
    },
  },
  '/servers': {
    title: {
      en: 'Servers — Global Network',
      'zh-CN': '服务器 — 全球网络节点',
    },
    description: {
      en: 'Connect through STEA VPN servers across multiple regions. Find nearby locations for low-latency, reliable international connections.',
      'zh-CN': '通过 STEA VPN 多区域服务器节点接入。选择就近位置以获得更低延迟和稳定的国际连接。',
    },
  },
  '/vpn-for-china': {
    title: {
      en: 'VPN for China — Setup & Connection Guide',
      'zh-CN': 'STEA VPN 中国使用指南 — 设置与连接',
    },
    description: {
      en: 'Set up STEA VPN to connect through regions nearby China using WireGuard. Includes setup guidance and recommended server regions for travel and study use cases.',
      'zh-CN': '使用 STEA VPN 结合 WireGuard 连接中国附近区域的节点。包含适合留学、出差、旅行的设置指引和推荐区域。',
    },
    keywords: {
      en: ['VPN for China', 'China VPN setup', 'WireGuard China', 'VPN for study abroad'],
      'zh-CN': ['中国 VPN', '中国 VPN 设置', 'WireGuard 中国', '留学 VPN'],
    },
  },
  '/guide': {
    title: {
      en: 'Setup Guide',
      'zh-CN': '设置指南',
    },
    description: {
      en: 'Step-by-step setup guides for STEA VPN with WireGuard on Windows, macOS, Android, iPhone/iPad, and Linux.',
      'zh-CN': 'STEA VPN 配合 WireGuard 在 Windows、macOS、Android、iPhone/iPad、Linux 上的分步设置指南。',
    },
  },
  // Device-specific guide routes no longer exist. /guide canonicals to this
  // domain's redirect page; the actual setup docs live at sites.stea.africa.
  '/faq': {
    title: {
      en: 'FAQ',
      'zh-CN': '常见问题',
    },
    description: {
      en: 'Answers to common questions about STEA VPN plans, WireGuard setup, payment methods, devices, and support.',
      'zh-CN': '关于 STEA VPN 套餐、WireGuard 设置、支付方式、设备与客服支持的常见问题解答。',
    },
  },
  '/support': {
    title: {
      en: 'Support',
      'zh-CN': '支持中心',
    },
    description: {
      en: 'Get help with STEA VPN setup, connection, billing, and account questions through email, WhatsApp, or WeChat.',
      'zh-CN': '通过邮件、WhatsApp 或微信获取 STEA VPN 设置、连接、账单和账户问题的帮助。',
    },
  },
  '/about': {
    title: {
      en: 'About',
      'zh-CN': '关于我们',
    },
    description: {
      en: 'STEA VPN is part of the STEA ecosystem — African-engineered secure tools for everyone.',
      'zh-CN': 'STEA VPN 是 STEA 生态的一员 — 由非洲工程师打造的面向全球的安全工具。',
    },
  },
  '/download': {
    title: {
      en: 'Download & Setup',
      'zh-CN': '下载与设置',
    },
    description: {
      en: 'Download links and setup guides for STEA VPN with WireGuard on every device.',
      'zh-CN': 'STEA VPN 在各设备上的下载和 WireGuard 设置指南。',
    },
  },
  '/privacy': {
    title: {
      en: 'Privacy Policy',
      'zh-CN': '隐私政策',
    },
    description: {
      en: 'How STEA VPN processes account, payment, device, operational and customer support data.',
      'zh-CN': 'STEA VPN 如何处理账户、支付、设备、运维与客服支持相关信息。',
    },
  },
  '/terms': {
    title: {
      en: 'Terms of Service',
      'zh-CN': '服务条款',
    },
    description: {
      en: 'Terms of Service for STEA VPN including accounts, subscriptions, payments, and acceptable use.',
      'zh-CN': 'STEA VPN 服务条款，包含账户、订阅、支付、合规使用等。',
    },
  },
  '/websites': {
    title: {
      en: 'STEA Sites — The useful side of the internet',
      'zh-CN': 'STEA Sites — 发现互联网真正有用的一面',
    },
    description: {
      en: 'Fast discovery of useful websites. Curated, searchable, one click away.',
      'zh-CN': '快速发现实用网站，精选整理、轻松搜索，一键直达。',
    },
    keywords: {
      en: ['websites directory', 'useful websites', 'tool discovery', 'web apps'],
      'zh-CN': ['实用网站', '网站导航', '工具推荐', '分类搜索'],
    },
  },
};

const LOCALE_BCP47: Record<string, string> = {
  en: 'en',
  'zh-CN': 'zh-CN',
};

const OG_LOCALE: Record<string, string> = {
  en: 'en_US',
  'zh-CN': 'zh_CN',
};

function getPageMeta(pathname: string): [string, SeoRecord] | null {
  if (!pathname) return null;
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (PAGES[clean]) return [clean, PAGES[clean]];
  return null;
}

function setMeta(key: string, attrs: Record<string, string>) {
  const sel = `meta[data-seo="${CSS.escape(key)}"]`;
  let el = document.head.querySelector<HTMLMetaElement>(sel);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute('data-seo', key);
    document.head.appendChild(el);
  }
  for (const k of Object.keys(attrs)) {
    const v = attrs[k];
    if (v !== undefined && v !== null && v !== '') el.setAttribute(k, v);
  }
}

function setLink(key: string, attrs: Record<string, string>) {
  const sel = `link[data-seo="${CSS.escape(key)}"]`;
  let el = document.head.querySelector<HTMLLinkElement>(sel);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('data-seo', key);
    document.head.appendChild(el);
  }
  for (const k of Object.keys(attrs)) {
    const v = attrs[k];
    if (v !== undefined && v !== null && v !== '') el.setAttribute(k, v);
  }
}

function pageJsonLdId(path: string) {
  return `stea-seo-ld-${path.replace(/[^a-zA-Z0-9]/g, '-')}`;
}

export default function LocaleSeo() {
  const pathname = usePathname();
  const { locale, t } = useTranslation();

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const l = (locale as Locale) || 'en';

    // 1. <html lang>
    document.documentElement.setAttribute('lang', LOCALE_BCP47[l]);

    // 2. Page-specific SEO
    const meta = getPageMeta(pathname || '/');
    const [matchedPath, seo] = meta || ['/', PAGES['/']];
    const url = canonicalUrl(matchedPath);

    document.title = seo.title[l];

    setMeta('description', { name: 'description', content: seo.description[l] });
    setMeta('keywords', {
      name: 'keywords',
      content: (seo.keywords?.[l] ?? []).join(', '),
    });

    // Canonical
    setLink('canonical', { rel: 'canonical', href: url });

    // OG
    setMeta('og:locale', { property: 'og:locale', content: OG_LOCALE[l] });
    setMeta('og:site_name', { property: 'og:site_name', content: BRAND });
    setMeta('og:type', { property: 'og:type', content: matchedPath === '/' ? 'website' : 'website' });
    setMeta('og:url', { property: 'og:url', content: url });
    setMeta('og:title', { property: 'og:title', content: seo.title[l] });
    setMeta('og:description', { property: 'og:description', content: seo.description[l] });
    setMeta('og:image', { property: 'og:image', content: canonicalUrl('/social-optimized.png').slice(0, -1) });

    // Twitter
    setMeta('twitter:card', { name: 'twitter:card', content: 'summary_large_image' });
    setMeta('twitter:title', { name: 'twitter:title', content: seo.title[l] });
    setMeta('twitter:description', { name: 'twitter:description', content: seo.description[l] });
    setMeta('twitter:image', { name: 'twitter:image', content: canonicalUrl('/social-optimized.png').slice(0, -1) });

    // hreflang warning: this site does not use locale-prefixed routes, so we
    // intentionally never emit hreflang tags for fake /en /zh URLs.

    // JSON-LD per page: Home (WebApplication), FAQ (FAQPage)
    const ldBlocks: unknown[] = [];
    if (matchedPath === '/' && typeof seo.ldjson === 'function') {
      const lds = seo.ldjson(l, url) ?? [];
      ldBlocks.push(...lds);
    }
    if (matchedPath === '/faq') {
      const questions: Array<{ question?: string; answer?: string }> = t.faq?.questions ?? [];
      if (Array.isArray(questions) && questions.length > 0) {
        ldBlocks.push({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: questions
            .filter((q) => q && (q as any).question)
            .map((q: any) => ({
              '@type': 'Question',
              name: String(q.question),
              acceptedAnswer: {
                '@type': 'Answer',
                text: String(q.answer),
              },
            })),
        });
      }
    }

    const id = pageJsonLdId(matchedPath);
    let script = document.getElementById(id) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.id = id;
      document.head.appendChild(script);
    }
    script.text = ldBlocks.length ? JSON.stringify(ldBlocks) : '';
  }, [locale, pathname, t.faq?.questions]);

  return <></>;
}
