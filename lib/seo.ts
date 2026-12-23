import type { Metadata } from 'next';

export const SITE = 'https://steavpn.stea.africa';
export const SITE_NAME = 'STEA VPN';
export const BRAND = 'STEA VPN';
export const SOCIAL_IMAGE = '/og-steavpn.jpg'; // must exist in public/
export const LOGO_IMAGE = '/steavpnlogo.png';

export const SUPPORTED_OS = [
  'Windows',
  'macOS',
  'Android',
  'iOS',
  'Linux',
];

export function canonicalUrl(path: string): string {
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${SITE}${p.endsWith('/') ? p : `${p}/`}`;
}

export function ogImage(url?: string) {
  const img = url || SOCIAL_IMAGE;
  return [
    {
      url: img,
      width: 1200,
      height: 630,
      alt: `${BRAND} — Fast, Private & Secure VPN`,
    },
  ];
}

export function robotsPublic(): NonNullable<Metadata['robots']> {
  return {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large' as const,
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  };
}

export function robotsPrivate(): NonNullable<Metadata['robots']> {
  return {
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
      'max-image-preview': 'none',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  };
}

export function basePublicMeta(opts: {
  title: string;
  description: string;
  path: string;
  keywords?: string[];
  ogType?: 'website' | 'article';
  ogTitle?: string;
  ogDescription?: string;
  image?: string;
}): Metadata {
  const url = canonicalUrl(opts.path);
  const title = opts.title;
  const description = opts.description;
  return {
    title,
    description,
    keywords: opts.keywords,
    alternates: { canonical: url },
    metadataBase: new URL(SITE),
    applicationName: SITE_NAME,
    robots: robotsPublic(),
    openGraph: {
      type: (opts.ogType ?? 'website') as 'website' | 'article',
      url,
      siteName: SITE_NAME,
      locale: 'en_US',
      title: opts.ogTitle ?? title,
      description: opts.ogDescription ?? description,
      images: ogImage(opts.image),
    },
    twitter: {
      card: 'summary_large_image',
      title: opts.ogTitle ?? title,
      description: opts.ogDescription ?? description,
      images: ogImage(opts.image).map((i) => i.url),
      site: '@steavpn',
    },
    icons: undefined,
  };
}

export function privateMeta(opts: { title: string; description?: string; path?: string }): Metadata {
  return {
    title: opts.title,
    description: opts.description ?? `${BRAND} — ${opts.title}`,
    robots: robotsPrivate(),
    alternates: opts.path ? { canonical: canonicalUrl(opts.path) } : undefined,
  };
}
