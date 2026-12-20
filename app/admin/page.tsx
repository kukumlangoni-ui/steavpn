'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';

export default function AdminIndexPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/admin/dashboard/');
  }, [router]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0A0A0C]">
      <Loader2 size={28} className="animate-spin text-[#F97316]" aria-hidden />
    </main>
  );
}
