'use client';

import { CheckCircle2, Clock, Loader2, XCircle, HelpCircle, Lock } from 'lucide-react';
import type { OnboardingStep } from '@/lib/onboarding';

/**
 * SetupProgress — premium customer journey progress card.
 *
 * Answers: "Where am I in the journey?"
 *
 * Separated from the Focus Tour spotlight, which answers:
 * "What do I click right now?"
 *
 * Copy & structure per Parts 9, 31, and 32.
 */
export function SetupProgress({ step }: { step: OnboardingStep | null | undefined }) {
  if (!step) return null;
  if (step.complete) return null; // Connection-success handled by OnboardingSuccess banner

  const journey = step.journey;
  const prerequisites = journey.prerequisites;
  const currentStage = journey.currentIndex >= 0 && journey.currentIndex < 4 ? journey.currentIndex : 0;
  const stageLabel = journey.steps[currentStage]?.label ?? 'Setup';
  const isWaiting = journey.steps[currentStage]?.status === 'waiting';
  const isBlocked = journey.steps[currentStage]?.status === 'blocked' || Boolean(step.blocked);

  return (
    <div
      className="setup-progress-card rounded-2xl border border-white/10 bg-[#0b1220] p-4 shadow-stea-sm sm:p-5"
      aria-label="Setup progress"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-black uppercase tracking-[0.14em] text-emerald-300/85">
            Set up your VPN
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-base font-black text-white sm:text-lg">
              {isWaiting ? 'Preparing your VPN…' : isBlocked ? step.title : `Step ${journey.currentIndex + 1} of ${journey.total} — ${stageLabel}`}
            </h2>
            {!step.blocked && !isWaiting && (
              <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.1em] text-emerald-200">
                {journey.currentIndex + 1} / {journey.total}
              </span>
            )}
          </div>
        </div>

        {/* Prerequisite chips (done before the 1..4 customer journey) */}
        <ul className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          {prerequisites.map((prereq) => (
            <li
              key={prereq.id}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
                prereq.done
                  ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200'
                  : 'border-white/10 bg-white/[0.03] text-white/55'
              }`}
            >
              {prereq.done ? <CheckCircle2 size={12} /> : <Lock size={12} />}
              {prereq.label}
            </li>
          ))}
        </ul>
      </div>

      {/* Journey 4 step tracks */}
      <ol
        className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"
        aria-label={`Setup stages, ${journey.steps.length} stages`}
      >
        {journey.steps.map((stage, idx) => {
          const tone = stageStatusTone(stage.status);
          const Icon = statusIcon(stage.status);
          const isCurrent = idx === currentStage;
          return (
            <li
              key={stage.id}
              className={`journey-stage journey-stage-${stage.status} rounded-xl border px-3 py-2.5 text-xs font-bold ${tone.class} ${
                isCurrent ? 'ring-1 ring-emerald-400/25' : ''
              }`}
              aria-current={isCurrent ? 'step' : undefined}
            >
              <div className="flex items-center gap-2">
                <span
                  aria-hidden
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full border ${tone.badgeClass}`}
                >
                  {Icon}
                </span>
                <div className="min-w-0">
                  <div className="truncate">{stage.label}</div>
                  {isCurrent && isWaiting && (
                    <div className="mt-0.5 text-[10px] text-white/55">Almost ready…</div>
                  )}
                  {isCurrent && isBlocked && (
                    <div className="mt-0.5 text-[10px] text-amber-100/70">Action required</div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {/* Blocked / waiting explanation lives here — but do NOT compete with tour popover by repeating the action sentence verbatim. */}
      {step.blocked && step.href && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-400/5 p-3 text-xs">
          <p className="text-amber-100/85">{step.body}</p>
          {step.ctaLabel && (
            <a
              href={step.href}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-amber-500/90 px-3.5 text-xs font-black text-black hover:bg-amber-400"
            >
              {step.ctaLabel}
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function stageStatusTone(status: 'done' | 'current' | 'pending' | 'waiting' | 'blocked'): {
  class: string;
  badgeClass: string;
} {
  switch (status) {
    case 'done':
      return {
        class: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-100',
        badgeClass: 'border-emerald-400/30 bg-emerald-400/15 text-emerald-200',
      };
    case 'current':
      return {
        class: 'border-emerald-400/35 bg-emerald-400/12 text-white',
        badgeClass: 'border-emerald-400/40 bg-emerald-400/20 text-emerald-100',
      };
    case 'waiting':
      return {
        class: 'border-emerald-400/20 bg-emerald-400/[0.06] text-white/90',
        badgeClass: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200',
      };
    case 'blocked':
      return {
        class: 'border-amber-400/30 bg-amber-400/10 text-amber-100',
        badgeClass: 'border-amber-400/30 bg-amber-400/10 text-amber-100',
      };
    case 'pending':
    default:
      return {
        class: 'border-white/10 bg-white/[0.025] text-white/45',
        badgeClass: 'border-white/10 bg-white/[0.035] text-white/45',
      };
  }
}

function statusIcon(status: 'done' | 'current' | 'pending' | 'waiting' | 'blocked') {
  const cls = 'h-3.5 w-3.5';
  switch (status) {
    case 'done':
      return <CheckCircle2 className={cls} />;
    case 'waiting':
      return <Loader2 className={`${cls} animate-spin`} />;
    case 'blocked':
      return <HelpCircle className={cls} />;
    case 'current':
      return <Clock className={cls} />;
    case 'pending':
    default:
      return <XCircle className={cls} />;
  }
}
