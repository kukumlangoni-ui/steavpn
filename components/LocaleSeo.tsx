'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { BRAND, SITE,SOCIAL_IMAGE, canonicalUrl } from '@/lib/seo';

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
    en: `${BRAND} — VPN Plans for Travel, Study & Everyday Use`,
    'zh-CN': `${BRAND} — 旅行、留学与日常 VPN 套餐`,
  },
  description: {
    en: 'Secure your internet connection with STEA VPN. Compare plans by device, data, connection type and duration, with manual activation for current offers.',
    'zh-CN': '使用 STEA VPN 按设备、流量、连接方式和期限选择套餐，现有套餐提供人工开通。',
  },
  ldjson: (locale, url) => [
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: BRAND,
      applicationCategory: 'SecurityApplication',
      inLanguage: locale === 'zh-CN' ? 'zh-CN' : 'en',
      url,
      description:
        locale === 'zh-CN'
          ? '使用 STEA VPN 按设备、流量、连接方式和期限选择套餐，现有套餐提供人工开通。'
          : 'Secure your internet connection with STEA VPN. Compare plans by device, data, connection type and duration, with manual activation for current offers.',
    },
  ],
};

const PAGES: Record<string, SeoRecord> = {
  '/': tHome,
  '/pricing': {
    title: {
      en: 'VPN Plans — Find the Right VPN for Your Device',
      'zh-CN': 'VPN 套餐 — 根据设备选择合适的套餐',
    },
    description: {
      en: 'Compare STEA VPN plans by device, data allowance, connection type, duration and budget. Explore current manual plans and upcoming options.',
      'zh-CN': '按设备、流量、连接方式、期限和预算选择 STEA VPN 套餐。查看现有人工套餐和即将推出的选项。',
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
      en: 'Explore example VPN regions and check actual locations with STEA VPN before purchasing. Availability depends on the selected plan.',
      'zh-CN': '查看 VPN 地区示例，购买前向 STEA VPN 确认所在地区与套餐可用性。',
    },
  },
  '/vpn-for-china': {
    title: {
      en: 'VPN for China — Setup & Connection Guide',
      'zh-CN': 'STEA VPN 中国使用指南 — 设置与连接',
    },
    description: {
      en: 'Compare VPN plans for travel or study in China, check device compatibility and local requirements, and follow the relevant client setup guide.',
      'zh-CN': '比较适合在中国旅行或留学的 VPN 套餐，确认设备兼容性与当地规定，查看对应客户端指南。',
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
      en: 'Step-by-step setup guides for STEA VPN on iPhone, Android, Windows, Mac, and Linux.',
      'zh-CN': 'STEA VPN 在 Windows、macOS、Android、iPhone/iPad、Linux 上的设置指南。',
    },
  },
  // Preserve unique static canonicals while translating browser metadata.
  '/guide/ios': {title:{en:'How to Set Up STEA VPN on iPhone & iPad','zh-CN':'iPhone 与 iPad VPN 设置指南'},description:{en:'Install Clash Lite from the App Store, add your STEA VPN subscription link, and connect on iPhone or iPad.','zh-CN':'在 App Store 安装 Clash Lite，添加 STEA VPN 设置链接，在 iPhone 或 iPad 上连接。'}},
  '/guide/android': {title:{en:'How to Set Up STEA VPN on Android','zh-CN':'安卓 VPN 设置指南'},description:{en:'Download FlClash, import your STEA VPN subscription link, and connect securely from your Android phone.','zh-CN':'下载 FlClash，导入 STEA VPN 设置链接，并按照安卓设备指南连接。'}},
  '/guide/windows': {title:{en:'How to Set Up STEA VPN on Windows','zh-CN':'Windows VPN 设置指南'},description:{en:'Install Clash Verge Rev on Windows, import your STEA VPN subscription link, and connect with Tun Mode.','zh-CN':'在 Windows 安装 Clash Verge Rev，导入 STEA VPN 设置链接，打开 Tun 模式并连接。'}},
  '/guide/macos': {title:{en:'How to Set Up STEA VPN on macOS','zh-CN':'Mac VPN 设置指南'},description:{en:'Install Clash Verge Rev on macOS, import your STEA VPN subscription link, and turn on Tun Mode.','zh-CN':'在 Mac 安装 Clash Verge Rev，导入 STEA VPN 设置链接，并打开 Tun 模式。'}},
  '/guide/linux': {title:{en:'How to Set Up STEA VPN on Linux','zh-CN':'Linux VPN 设置指南'},description:{en:'Install Clash Verge Rev on Linux from the deb, rpm, or AppImage package, import your STEA subscription, and connect.','zh-CN':'使用 deb、rpm 或 AppImage 安装 Clash Verge Rev，导入 STEA VPN 设置链接并连接。'}},
  '/faq': {
    title: {
      en: 'FAQ',
      'zh-CN': '常见问题',
    },
    description: {
      en: 'Answers to common questions about STEA VPN plans, app setup, payment methods, devices, and support.',
      'zh-CN': '关于 STEA VPN 套餐、客户端设置、支付方式、设备与客服支持的常见问题解答。',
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
      en: 'Download links and setup guides for STEA VPN on every device.',
      'zh-CN': 'STEA VPN 在各设备上的下载和设置指南。',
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
      en: 'Useful Websites — Discover Online Tools',
      'zh-CN': 'STEA Sites — 发现互联网真正有用的一面',
    },
    description: {
      en: 'Discover useful websites and online tools by category. Search and open curated resources through STEA VPN.',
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

function setMeta(_key: string, attrs: Record<string, string>) {
  const selector=attrs.name ? `meta[name="${CSS.escape(attrs.name)}"]` : `meta[property="${CSS.escape(attrs.property)}"]`;
  // Next owns the document metadata nodes and may reconcile them during
  // navigation/restoration. Only update existing attributes; do not insert,
  // detach or deduplicate its elements from an imperative effect.
  for(const el of document.head.querySelectorAll<HTMLMetaElement>(selector)){
    for(const [k,v] of Object.entries(attrs))if(v)el.setAttribute(k,v);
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
    document.querySelectorAll('script[id^="stea-seo-ld-"]').forEach(x=>x.remove());
    // Private routes retain their static noindex directives and canonical.
    if (!meta) {
      const clean=(pathname||'/').replace(/\/+$/,'')||'/';
      const titles:Record<string,[string,string]>={'/login':['Sign In','登录'],'/register':['Create Account','创建账户'],'/reset-password':['Reset password','重置密码'],'/change-password':['Change password','修改密码'],'/dashboard':['Dashboard','客户控制面板'],'/admin':['Admin','管理后台'],'/success':['Payment status','付款状态'],'/checkout':['Checkout','结账'],'/trial':['Free Trial','免费试用']};
      const key=Object.keys(titles).find(k=>clean===k||clean.startsWith(k+'/'));
      if(key)document.title=titles[key][l==='zh-CN'?1:0]+' · '+BRAND;
      return;
    }
    const [matchedPath, seo] = meta;
    const url = canonicalUrl(matchedPath);

    // English keeps the authoritative static title (including brand suffix).
    document.title=l==='en'&&matchedPath!=='/'&&!seo.title.en.includes(BRAND)?seo.title.en+' · '+BRAND:seo.title[l];

    setMeta('description', { name: 'description', content: seo.description[l] });
    setMeta('keywords', {
      name: 'keywords',
      content: (seo.keywords?.[l] ?? []).join(', '),
    });

    // Canonical
    // Static Next metadata owns each canonical; never create a second canonical.

    // OG
    setMeta('og:locale', { property: 'og:locale', content: OG_LOCALE[l] });
    setMeta('og:site_name', { property: 'og:site_name', content: BRAND });
    setMeta('og:type', { property: 'og:type', content: matchedPath === '/' ? 'website' : 'website' });
    setMeta('og:url', { property: 'og:url', content: url });
    setMeta('og:title', { property: 'og:title', content: seo.title[l] });
    setMeta('og:description', { property: 'og:description', content: seo.description[l] });
    setMeta('og:image', { property: 'og:image', content: SITE+SOCIAL_IMAGE });

    // Twitter
    setMeta('twitter:card', { name: 'twitter:card', content: 'summary_large_image' });
    setMeta('twitter:title', { name: 'twitter:title', content: seo.title[l] });
    setMeta('twitter:description', { name: 'twitter:description', content: seo.description[l] });
    setMeta('twitter:image', { name: 'twitter:image', content: SITE+SOCIAL_IMAGE });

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
