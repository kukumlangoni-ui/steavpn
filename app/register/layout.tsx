import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { privateMeta } from '@/lib/seo';

export const metadata: Metadata = privateMeta({
  title: 'Create Account',
  description: 'Create a STEA VPN account.',
  path: '/register/',
});

export default function SeoPrivateLayout({
  children,
}: {
  children: ReactNode;
}) {
  return children;
}
