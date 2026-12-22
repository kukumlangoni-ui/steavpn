import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'VPN Plans — Find the Right VPN for Your Device',
  description:
    'Compare STEA VPN plans by device, data allowance, connection type, duration and budget. Explore current manual plans and upcoming options.',
  path: '/pricing/',
  keywords: [
    'VPN pricing',
    'cheap VPN plans',
    'SteaVPN plans',
    'monthly VPN',
    'yearly VPN',
    'VPN for China',
    'VPN Tanzania',
  ],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
