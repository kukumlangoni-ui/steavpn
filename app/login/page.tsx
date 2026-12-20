'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import PremiumAuth from '@/components/auth/PremiumAuth';
import { toSafeNextUrl } from '@/lib/safeRedirect';

const NOTICES: Record<string, string> = {
  purchase: 'Please log in to complete your purchase.',
};

function LoginInner() {
  const searchParams = useSearchParams();
  const redirectTo = toSafeNextUrl(searchParams?.get('next'), '/dashboard');
  const notice = NOTICES[searchParams?.get('notice') ?? ''] ?? null;
  return <PremiumAuth redirectTo={redirectTo} notice={notice} />;
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[70vh] items-center justify-center bg-[#0A0A0C]">
          <Loader2 size={26} className="animate-spin text-[#F97316]" aria-hidden />
        </div>
      }
    >
      <LoginInner />
    </Suspense>
  );
}
