import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { privateMeta } from '@/lib/seo';

export const metadata: Metadata = privateMeta({
  title: 'Sign In',
  description: 'Customer sign in for STEA VPN.',
  path: '/login/',
});

export default function SeoPrivateLayout({
  children,
}: {
  children: ReactNode;
}) {
  return children;
}
