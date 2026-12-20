'use client';

import { HelpCircle } from 'lucide-react';
import { HelpResumeSetupGuide } from './FocusTour';
import type { OnboardingStep } from '@/lib/onboarding';
import { resumeTourSync } from '@/lib/onboarding';

/**
 * ContextHelp — "Need help?" disclosure.
 *
 * During incomplete setup it also surfaces:
 *   Current step: …
 *   Show me what to do next   →   re-activates Focus Tour.
 */
type Props = {
  step: OnboardingStep | null | undefined;
  title?: string;
  /** Freeform body for fallback static help text (kept from V1 behavior). */
  body?: string;
};

export function ContextHelp({ step, title = 'Need help?', body }: Props) {
  return (
    <>
      <details
        className="rounded-2xl border border-emerald-400/15 bg-emerald-400/[0.045] p-4 text-sm"
        open={false}
      >
        <summary className="cursor-pointer font-black text-emerald-200">
          <span className="inline-flex items-center gap-2">
            <HelpCircle size={14} /> {title}
          </span>
        </summary>
        {body && <p className="mt-2 leading-6 text-white/60">{body}</p>}
        <div className="mt-3">
          <HelpResumeSetupGuide
            step={step}
            onResume={() => {
              resumeTourSync();
              window.dispatchEvent(new CustomEvent('stea:onboarding-resume'));
            }}
          />
        </div>
        <p className="mt-3 text-[11px] text-white/40">
          Help center & contact options remain available in the site navigation.
        </p>
      </details>
    </>
  );
}
