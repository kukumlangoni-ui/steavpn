import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'About',
  description:
    'STEA VPN is part of the STEA ecosystem — African-engineered secure tools for everyone.',
  path: '/about/',
  keywords: ['About STEA VPN', 'STEA VPN team', 'VPN company Africa'],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
