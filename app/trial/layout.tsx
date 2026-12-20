import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { privateMeta } from '@/lib/seo';

export const metadata: Metadata = privateMeta({
  title: 'Free Trial',
  description: 'STEA VPN free trial flow.',
  path: '/trial/',
});

export default function SeoPrivateLayout({
  children,
}: {
  children: ReactNode;
}) {
  return children;
}
