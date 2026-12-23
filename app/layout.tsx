import type { Metadata, Viewport } from 'next';
import './globals.css';
import InstallBanner from '@/components/InstallBanner';
import OfflineRegistrar from '@/components/OfflineRegistrar';
import SiteChrome from '@/components/SiteChrome';
import SteaSplash from '@/components/SteaSplash';
import { I18nProvider } from '@/lib/i18n/I18nProvider';
import { CustomerAuthProvider } from '@/lib/customerAuth';
import { BRAND, SITE, SOCIAL_IMAGE, SITE_NAME, canonicalUrl, robotsPublic } from '@/lib/seo';
import LocaleSeo from '@/components/LocaleSeo';
import { ThemeProvider } from '@/components/ThemeProvider';
import { THEME_BOOTSTRAP } from '@/lib/theme';
import { CHUNK_RECOVERY_BOOTSTRAP } from '@/lib/chunk-recovery';

const DEFAULT_TITLE = `${BRAND} — VPN Plans for Travel, Study & Everyday Use`;
const DEFAULT_DESC =
  'Secure your internet connection with STEA VPN. Compare plans by device, data, connection type and duration, with manual activation for current offers.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  applicationName: SITE_NAME,
  title: {
    default: DEFAULT_TITLE,
    template: `%s · ${BRAND}`,
  },
  description: DEFAULT_DESC,
  keywords: [
    'STEA VPN',
    'VPN',
    'VPN app',
    'secure VPN',
    'private VPN',
    'VPN for China',
    'VPN for Africa',
    'multi-device VPN',
  ],
  category: 'technology',
  authors: [{ name: BRAND, url: SITE }],
  creator: BRAND,
  publisher: BRAND,
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  alternates: {
    canonical: canonicalUrl('/'),
  },
  manifest: '/manifest.json',
  // Public, site-specific ownership marker for Bing Webmaster Tools.
  verification: { other: { 'msvalidate.01': '1F36BBE928654122708498A26EA344DE' } },
  icons: {
    icon: [
      { url: '/favicon-16x16.png?v=steavpn2', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32x32.png?v=steavpn2', sizes: '32x32', type: 'image/png' },
      { url: '/icon-192.png?v=steavpn2', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png?v=steavpn2', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/favicon-32x32.png?v=steavpn2',
    apple: [{ url: '/apple-touch-icon.png?v=steavpn2', sizes: '180x180', type: 'image/png' }],
  },
  robots: robotsPublic(),
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: SITE_NAME,
    url: canonicalUrl('/'),
    title: DEFAULT_TITLE,
    description: DEFAULT_DESC,
    images: [
      {
        url: SOCIAL_IMAGE,
        width: 1200,
        height: 630,
        alt: `${BRAND} — VPN Plans for Travel, Study & Everyday Use`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESC,
    images: [SOCIAL_IMAGE],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head><script id="stea-chunk-recovery" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: CHUNK_RECOVERY_BOOTSTRAP }} /><meta name="theme-color" content="#F8F6F2" suppressHydrationWarning /><script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} /></head>
      <body className="min-h-screen bg-[var(--stea-bg-primary)] font-sans text-[var(--stea-text-primary)] antialiased">
        <I18nProvider>
          <ThemeProvider>
          <CustomerAuthProvider>
            <LocaleSeo />
            <SteaSplash />
            <SiteChrome>{children}</SiteChrome>
            <InstallBanner />
            {/* FirebaseInit removed: GA/Firebase endpoints are blocked in China and are not needed for the app. */}
            <OfflineRegistrar />
          </CustomerAuthProvider>
        </ThemeProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
