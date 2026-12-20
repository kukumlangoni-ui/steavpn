import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'Terms of Service',
  description:
    'Terms of Service for STEA VPN including accounts, subscriptions, payments, and acceptable use.',
  path: '/terms/',
  keywords: ['STEA VPN terms', 'VPN terms of service'],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
