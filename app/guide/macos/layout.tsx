import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'How to Set Up STEA VPN on macOS',
  description:
    'Install Clash Verge Rev on macOS, import your STEA VPN subscription link, and turn on Tun Mode.',
  path: '/guide/macos/',
  keywords: ['macOS VPN', 'Clash Verge Rev macOS', 'STEA Mac VPN'],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
