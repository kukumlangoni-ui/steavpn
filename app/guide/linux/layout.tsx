import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'How to Set Up STEA VPN on Linux',
  description:
    'Install Clash Verge Rev on Linux from the deb, rpm, or AppImage package, import your STEA subscription, and connect.',
  path: '/guide/linux/',
  keywords: ['Linux VPN', 'Clash Verge Rev Linux', 'STEA Linux setup'],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
