import { Suspense } from 'react';
import OrderDetailClient from './OrderDetailClient';

export default function CustomerOrderPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-stea-bg-primary" />}>
      <OrderDetailClient />
    </Suspense>
  );
}
