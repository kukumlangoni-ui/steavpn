import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'Privacy Policy',
  description:
    'How STEA VPN processes account, payment, device, operational and customer support data.',
  path: '/privacy/',
  keywords: ['STEA VPN privacy', 'VPN privacy policy'],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
