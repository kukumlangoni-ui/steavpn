import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'Servers — Global Network',
  description:
    'Connect through STEA VPN servers across multiple regions. Find nearby locations for low-latency, reliable international connections.',
  path: '/servers/',
  keywords: [
    'VPN servers',
    'STEA VPN locations',
    'low latency VPN',
    'international VPN',
  ],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
