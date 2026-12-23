import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'How to Set Up STEA VPN on iPhone & iPad',
  description:
    'Install Clash Plus from the App Store, add your STEA VPN subscription link, and connect on iPhone or iPad.',
  path: '/guide/ios/',
  keywords: ['iPhone VPN', 'iPad VPN', 'Clash Plus', 'STEA iPhone setup'],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
