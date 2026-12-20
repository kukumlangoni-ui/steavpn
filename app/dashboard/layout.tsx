import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { privateMeta } from '@/lib/seo';

export const metadata: Metadata = privateMeta({
  title: 'Dashboard',
  description: 'Your STEA VPN customer dashboard.',
  path: '/dashboard/',
});

export default function SeoPrivateLayout({
  children,
}: {
  children: ReactNode;
}) {
  return children;
}
