import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { privateMeta } from '@/lib/seo';

export const metadata: Metadata = privateMeta({
  title: 'Checkout',
  description: 'Secure STEA VPN checkout.',
  path: '/checkout/',
});

export default function SeoPrivateLayout({
  children,
}: {
  children: ReactNode;
}) {
  return children;
}
