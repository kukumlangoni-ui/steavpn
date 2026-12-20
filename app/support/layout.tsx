import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'Support',
  description:
    'Get help with STEA VPN setup, connection, billing, and account questions through email, WhatsApp, or WeChat.',
  path: '/support/',
  keywords: [
    'STEA VPN support',
    'VPN help',
    'contact VPN',
    'VPN troubleshooting',
  ],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
