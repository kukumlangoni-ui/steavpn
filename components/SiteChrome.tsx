'use client';

import { usePathname } from 'next/navigation';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import PageTransition from '@/components/PageTransition';

export default function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '';
  const hasOwnChrome = pathname.startsWith('/checkout');
  const isAdmin = pathname.startsWith('/admin');
  const isCustomerPortal = pathname.startsWith('/dashboard');

  // Admin and checkout routes own their complete application chrome.
  if (isAdmin || hasOwnChrome) {
    return <>{children}</>;
  }

  // Customer portal (/dashboard): mount the universal Header here (single
  // source of truth for auth state) but no public Footer / PageTransition.
  // The portal pages and CustomerPortalShell must NOT mount their own Header.
  if (isCustomerPortal || pathname.replace(/\/$/, '') === '/websites') {
    return (
      <>
        <Header />
        {children}
      </>
    );
  }

  return (
    <>
      <Header />
      <main className="pt-12 sm:pt-14 md:pt-16 min-h-screen">
        <PageTransition>{children}</PageTransition>
      </main>
      <Footer />
    </>
  );
}
