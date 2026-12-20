'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function LegacyDevicesPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/dashboard/servers');
  }, [router]);

  return null;
}
