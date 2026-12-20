import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'How to Set Up STEA VPN on Android',
  description:
    'Download FlClash, import your STEA VPN subscription link, and connect securely from your Android phone.',
  path: '/guide/android/',
  keywords: ['Android VPN', 'FlClash', 'STEA mobile VPN'],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
