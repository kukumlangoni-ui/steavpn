import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'Setup Guide',
  description:
    'Step-by-step setup guides for STEA VPN on iPhone, Android, Windows, Mac, and Linux.',
  path: '/guide/',
  keywords: [
    'VPN setup guide',
    'Clash setup guide',
    'STEA VPN setup',
    'VPN for iPhone',
    'VPN for Windows',
    'VPN for macOS',
    'VPN for Linux',
  ],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
