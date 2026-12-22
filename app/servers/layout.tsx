import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'Servers — Global Network',
  description:
    'Explore example VPN regions and check actual locations with STEA VPN before purchasing. Availability depends on the selected plan.',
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
