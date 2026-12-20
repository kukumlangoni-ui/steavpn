import { Suspense } from 'react';
import CheckoutClient from './CheckoutClient';

export function generateStaticParams() {
  // Plan slugs used by the pricing page CTAs. Every slug linked from the
  // public UI MUST be listed here or `output: 'export'` fails the build.
  const plans = [
    'lite-monthly',
    'basic-monthly',
    'advanced-monthly',
    'pro-yearly',
    'ultra-yearly',
    'enterprise-yearly',
    'data-saver',
    // Legacy aliases (starter ≡ 200gb, pro ≡ 500gb, ultimate ≡ 1000gb) are
    // deactivated by migration 0008 and should never surface in the public UI,
    // but we pre-render them here so any saved links / bookmarks still work.
    'starter',
    '200gb',
    'pro',
    '500gb',
    'ultimate',
    '1000gb',
  ];
  return plans.map((plan) => ({ plan }));
}

export default function CheckoutPage({ params }: { params: { plan: string } }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-stea-bg-primary" />}>
      <CheckoutClient params={params} />
    </Suspense>
  );
}
