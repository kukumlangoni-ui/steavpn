import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { privateMeta } from '@/lib/seo';

export const metadata: Metadata = privateMeta({
  title: 'Admin',
  description: 'STEA VPN admin area.',
  path: '/admin/',
});

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
