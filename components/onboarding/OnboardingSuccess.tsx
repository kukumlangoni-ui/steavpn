'use client';

import { CheckCircle2 } from 'lucide-react';
import type { OnboardingStep } from '@/lib/onboarding';

/**
 * OnboardingSuccess — one-time "You're protected" card.
 *
 * Appears only when backend telemetry confirms a connection.
 *
 * Rules (Part 16):
 *   - No spotlight, no arrow, no overlay once the user reaches this state.
 *   - One-time banner; normal dashboard takes over thereafter.
 */
export function OnboardingSuccess({ step }: { step: OnboardingStep | null | undefined }) {
  if (!step || !step.complete) return null;
  return (
    <div
      className="onboarding-success rounded-2xl border border-emerald-400/25 bg-emerald-400/10 p-4 shadow-stea-sm"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-200">
          <CheckCircle2 size={20} className="animate-[onboarding-success-pop_0.6s_ease-out_1]" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-black uppercase tracking-[0.14em] text-emerald-200">
            Connected
          </p>
          <h2 className="mt-0.5 text-lg font-black text-white">You’re protected</h2>
          <p className="mt-0.5 text-sm text-emerald-100/80">
            STEA VPN is connected and ready.
          </p>
        </div>
      </div>
      <ul className="mt-3 flex flex-wrap gap-2 text-[11px] font-bold text-emerald-100/80">
        <li className="inline-flex items-center gap-1 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1">
          <CheckCircle2 size={12} /> Device added
        </li>
        <li className="inline-flex items-center gap-1 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1">
          <CheckCircle2 size={12} /> VPN prepared
        </li>
        <li className="inline-flex items-center gap-1 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1">
          <CheckCircle2 size={12} /> Connected
        </li>
      </ul>
    </div>
  );
}
