import { formatMoney } from './money';

export type BillingCycle = 'monthly' | 'quarterly' | 'yearly';

// Kept for backward compatibility with legacy code paths that still rely on the
// fixed plan-code set (e.g. static params, URL validation). New API-driven
// components should use `ApiPlan` and the helpers below instead.
export type PlanId = '200gb' | '500gb' | '1000gb';

/**
 * Shape returned by the public `GET /api/plans` endpoint.
 *
 * NOTE: `is_trial`, `is_active`, and `featured` are numbers (0 or 1) from the
 * API, not booleans. Convert with `=== 1` when branching on them.
 */
export interface ApiPlan {
  id: number;
  code: string;
  name: string;
  description: string | null;
  short_description: string | null;
  bandwidth_limit_gb: number;
  max_devices: number;
  monthly_price: number | string;
  quarterly_price: number | string;
  yearly_price: number | string;
  currency: string;
  is_trial: number;
  trial_days: number;
  featured: number;
  badge_text: string | null;
  is_active: number;
  sort_order: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Returns the price for the given billing cycle from an `ApiPlan`.
 * Falls back to the monthly price if an unknown cycle is passed.
 */
export function numberValue(
  value: number | string | null | undefined,
  fallback = 0
): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function priceForCycle(plan: ApiPlan, cycle: BillingCycle): number {
  switch (cycle) {
    case 'monthly':
      return numberValue(plan.monthly_price);
    case 'quarterly':
      return numberValue(plan.quarterly_price);
    case 'yearly':
      return numberValue(plan.yearly_price);
    default:
      return numberValue(plan.monthly_price);
  }
}

/**
 * Calculates the percentage savings vs. paying monthly for the same duration.
 *
 * - `yearly`  → compared against `monthly_price * 12`
 * - `quarterly` → compared against `monthly_price * 3`
 * - `monthly`  → returns `null` (no savings to display)
 *
 * Returns `null` when there is no positive saving so callers can hide the badge.
 */
export function calcSavings(plan: ApiPlan, cycle: BillingCycle): number | null {
  if (cycle === 'monthly') return null;

  const months = cycle === 'yearly' ? 12 : 3;
  const monthly = numberValue(plan.monthly_price);
  if (!monthly || monthly <= 0) return null;

  const fullPrice = monthly * months;
  const actual = priceForCycle(plan, cycle);
  const discount = fullPrice - actual;
  if (discount <= 0) return null;

  return Math.round((1 - actual / fullPrice) * 100);
}

// ---------------------------------------------------------------------------
// LEGACY HARDCODED PLANS — DO NOT USE IN NEW CODE
//
// The hardcoded `PLANS` map below is retained ONLY so that legacy routes that
// have not yet been migrated to the API-driven flow (e.g. /checkout/pending,
// /trial/expired, and the unused components/Pricing.tsx) keep compiling.
//
// All NEW customer-facing pricing UI must source prices from `GET /api/plans`
// and use the `ApiPlan` type + `priceForCycle` / `calcSavings` helpers above.
// The backend is authoritative for pricing; the frontend never sends a price.
// ---------------------------------------------------------------------------
export const PLANS: Record<
  PlanId,
  {
    id: PlanId;
    name: string;
    gb: number;
    prices: Record<BillingCycle, number>;
    popular?: boolean;
    features: string[];
  }
> = {
  '200gb': {
    id: '200gb',
    name: '200GB Plan',
    gb: 200,
    prices: { monthly: 15, quarterly: 40, yearly: 135 },
    features: [
      '200 GB monthly data',
      'Servers across multiple regions',
      '4K streaming support',
      'Scalable device allowances',
      'Standard support',
    ],
  },
  '500gb': {
    id: '500gb',
    name: '500GB Plan',
    gb: 500,
    popular: true,
    prices: { monthly: 28, quarterly: 75, yearly: 252 },
    features: [
      '500 GB monthly data',
      'Servers across multiple regions',
      'Netflix, ChatGPT, Gemini access',
      '4K UHD streaming',
      'Scalable device allowances',
      'Priority support',
    ],
  },
  '1000gb': {
    id: '1000gb',
    name: '1000GB Plan',
    gb: 1000,
    prices: { monthly: 45, quarterly: 121, yearly: 405 },
    features: [
      '1000 GB monthly data',
      'All available server regions',
      'All streaming & AI platforms unlocked',
      '4K UHD + 8K ready',
      'Scalable device allowances',
      'Priority 24/7 support',
      'Dedicated IP add-on',
    ],
  },
};

export const BILLING_OPTIONS: { key: BillingCycle; label: string; cycles: number }[] = [
  { key: 'monthly', label: 'Monthly', cycles: 1 },
  { key: 'quarterly', label: 'Quarterly', cycles: 3 },
  { key: 'yearly', label: 'Yearly', cycles: 12 },
];

export function formatPrice(
  value: number | string | null | undefined,
  currency: string = 'CNY'
) {
  const n = numberValue(value);
  return formatMoney(n, String(currency || 'CNY').toUpperCase());
}

export function generateOrderId() {
  const ts = Date.now().toString().slice(-6);
  const rnd = Math.floor(1000 + Math.random() * 9000);
  return `STEA${ts}${rnd}`;
}
