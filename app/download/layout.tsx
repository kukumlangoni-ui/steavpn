import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'Download & Setup',
  description:
    'Download links and setup guides for STEA VPN on every device.',
  path: '/download/',
  keywords: [
    'Download STEA VPN',
    'VPN app setup',
    'VPN for Windows',
    'VPN for macOS',
    'VPN for Android',
    'VPN for iPhone',
  ],
});

export default function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
