import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'FAQ',
  description:
    'Answers to common questions about STEA VPN plans, app setup, payment methods, devices, and support.',
  path: '/faq/',
  keywords: [
    'STEA VPN FAQ',
    'VPN questions',
    'VPN app setup FAQ',
    'VPN billing questions',
  ],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
