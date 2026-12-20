import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'How to Set Up STEA VPN on Windows',
  description:
    'Install Clash Verge Rev on Windows, import your STEA VPN subscription link, and connect with Tun Mode.',
  path: '/guide/windows/',
  keywords: ['Windows VPN', 'Clash Verge Rev Windows', 'STEA Windows setup'],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
