import type { Metadata } from 'next';
import { basePublicMeta } from '@/lib/seo';

export const metadata: Metadata = basePublicMeta({
  title: 'Pricing — Simple, Fast & Secure VPN Plans',
  description:
    'Choose a SteaVPN plan — monthly, yearly, or a one-time Data Saver. Fast, secure, unlocked internet with prices in CNY, USD, AED, and TZS.',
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
