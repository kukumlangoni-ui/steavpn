'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { X as CloseIcon } from 'lucide-react';
import type { GuidedTarget, OnboardingStep } from '@/lib/onboarding';
import { dismissTourSync, resumeTourSync, shouldAutoShowTour } from '@/lib/onboarding';

/* =========================================================================
 * Focus Tour — premium spotlight engine (Parts 3–8, 17, 20, 22, 25, 34, 35).
 *
 * Single implementation mounted once per customer page:
 *   - Reads current step + auto-show decision from props (page-level state).
 *   - Finds the single DOM target via data-onboarding-target="…".
 *   - Renders:
 *       1. Backdrop dim layer (rgba(2,6,18,~0.45), optional blur)
 *       2. Spotlight cutout positioned over the real element
 *       3. Emerald breathing ring/glow (respects prefers-reduced-motion)
 *       4. Tour popover near the target with Step N/4, title, body, Skip/×
 *       5. Curved SVG pointer between popover and target
 *   - Graceful handling when target is missing → dim layer + popover hidden,
 *     user invited to Resume help.
 *   - No hard-lock: user can always click Skip/× or click navigation items
 *     that remain visible under the soft-dim layer.
 * ======================================================================= */

type Props = {
  step: OnboardingStep | null | undefined;
  /** Optional override to force-show the guide (e.g. Help → Resume setup guide). */
  forceOpen?: boolean;
  /** Optional hook fired when user dismisses (used by pages to reset forceOpen). */
  onDismiss?: () => void;
};

type Rect = { top: number; left: number; width: number; height: number };

const EMPTY_RECT: Rect = { top: 0, left: 0, width: 0, height: 0 };
const TARGET_ATTR = 'data-onboarding-target';

function rect(el: Element | null | undefined): Rect {
  if (!el) return EMPTY_RECT;
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

/**
 * Compute popover placement with mobile→bottom-sheet fallback (Part 20).
 * Returns the CSS custom properties the popover needs for absolute positioning.
 */
type Placement = {
  mode: 'near-target' | 'bottom-sheet';
  // For near-target:
  popoverTop?: number;
  popoverLeft?: number;
  arrowSide?: 'top' | 'right' | 'bottom' | 'left';
  arrowFromTop?: number; // offset along popover edge closest to target
  arrowFromLeft?: number;
  // For arrow-to-target:
  targetCenterX?: number;
  targetCenterY?: number;
};

function computePlacement(target: Rect, popSize: { w: number; h: number }, win: { w: number; h: number }): Placement {
  const tooSmall = win.w < 640 || win.h < 560;
  const targetCenterX = target.left + target.width / 2;
  const targetCenterY = target.top + target.height / 2;
  const gap = 14;

  // Mobile: always a bottom sheet.
  if (tooSmall) {
    return { mode: 'bottom-sheet', targetCenterX, targetCenterY };
  }

  const popAbove = () => ({
    mode: 'near-target' as const,
    popoverTop: Math.max(16, target.top - popSize.h - gap),
    popoverLeft: Math.max(16, Math.min(win.w - popSize.w - 16, targetCenterX - popSize.w / 2)),
    arrowSide: 'bottom' as const,
    arrowFromLeft: clampArrow(targetCenterX - (Math.max(16, Math.min(win.w - popSize.w - 16, targetCenterX - popSize.w / 2)))),
    targetCenterX,
    targetCenterY,
  });
  const popRight = () => ({
    mode: 'near-target' as const,
    popoverTop: Math.max(16, Math.min(win.h - popSize.h - 16, targetCenterY - popSize.h / 2)),
    popoverLeft: Math.min(win.w - popSize.w - 16, target.left + target.width + gap),
    arrowSide: 'left' as const,
    arrowFromTop: clampArrow(targetCenterY - (Math.max(16, Math.min(win.h - popSize.h - 16, targetCenterY - popSize.h / 2)))),
    targetCenterX,
    targetCenterY,
  });
  const popBelow = () => ({
    mode: 'near-target' as const,
    popoverTop: Math.min(win.h - popSize.h - 16, target.top + target.height + gap),
    popoverLeft: Math.max(16, Math.min(win.w - popSize.w - 16, targetCenterX - popSize.w / 2)),
    arrowSide: 'top' as const,
    arrowFromLeft: clampArrow(targetCenterX - (Math.max(16, Math.min(win.w - popSize.w - 16, targetCenterX - popSize.w / 2)))),
    targetCenterX,
    targetCenterY,
  });

  // Prefer below → right → above.
  const fitsBelow = target.top + target.height + gap + popSize.h + 24 <= win.h;
  if (fitsBelow) return popBelow();
  const fitsRight = target.left + target.width + gap + popSize.w + 24 <= win.w;
  if (fitsRight) return popRight();
  const fitsAbove = target.top - gap - popSize.h - 24 >= 0;
  if (fitsAbove) return popAbove();

  // Fallback to bottom sheet.
  return { mode: 'bottom-sheet', targetCenterX, targetCenterY };
}

function clampArrow(value: number): number {
  // Keep the arrow head attached to the popover edge.
  return Math.max(28, Math.min(value, 220));
}

export function FocusTour({ step, forceOpen, onDismiss }: Props) {
  const pathname = usePathname();

  // Internal UI state.  `openReflectsUserIntent` tracks whether the tour is
  // *currently shown* because forceOpen requested it or auto-show agreed.
  const [dismissedSession, setDismissedSession] = useState(false);
  const [resumeRequested, setResumeRequested] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const onResume = () => {
      setDismissedSession(false);
      setResumeRequested(true);
      window.setTimeout(() => setResumeRequested(false), 250);
    };
    window.addEventListener('stea:onboarding-resume', onResume);
    return () => window.removeEventListener('stea:onboarding-resume', onResume);
  }, []);

  const show = useMemo(() => {
    if (!step || step.complete) return false;
    if (dismissedSession && !forceOpen && !resumeRequested) return false;
    if (forceOpen || resumeRequested) return true;
    return shouldAutoShowTour(step);
  }, [step, dismissedSession, forceOpen, resumeRequested]);

  const target: GuidedTarget | null = useMemo(() => {
    if (!step) return null;
    // "Preparing VPN" waiting state still shows a tour card — without a
    // clickable glow target, we anchor to the SetupProgress card via the
    // synthetic target 'guide_help' handled by Help's wrapper.
    return step.target && step.target !== 'none' ? step.target : 'guide_help';
  }, [step]);

  const spotlightRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [r, setR] = useState<{ t: Rect; placement: Placement; found: boolean; pop: { w: number; h: number } } | null>(null);
  const tickIdRef = useRef<number | null>(null);

  /* ---------- Measurement loop while tour is open (Part 35: ResizeObserver) ---------- */
  const measure = useCallback(() => {
    if (typeof window === 'undefined') return;
    const el = target ? document.querySelector<HTMLElement>(`[${TARGET_ATTR}="${target}"]`) : null;
    const targetRect = rect(el);
    const pop = popoverRef.current?.getBoundingClientRect();
    const popW = pop?.width ?? 320;
    const popH = pop?.height ?? 200;
    const placement = computePlacement(targetRect, { w: popW, h: popH }, { w: window.innerWidth, h: window.innerHeight });
    const found = Boolean(el) && targetRect.width > 0 && targetRect.height > 0;
    setR({ t: targetRect, placement, found, pop: { w: popW, h: popH } });
    if (process.env.NODE_ENV !== 'production') {
      // No personal data: route + derived state only.
      console.debug('[onboarding]', {
        pathname,
        step: step?.id,
        target,
        guideDismissed: !forceOpen && !resumeRequested && !shouldAutoShowTour(step),
        guideActive: show,
        targetFound: found,
      });
    }
    /* scroll target into view if it's entirely off-screen (Part 20). */
    if (found && el) {
      const above = targetRect.top < 8;
      const below = targetRect.top + targetRect.height > window.innerHeight - 8;
      if (above || below) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [forceOpen, pathname, resumeRequested, show, step, target]);

  useEffect(() => {
    if (!show) {
      setR(null);
      return;
    }
    const startedAt = Date.now();
    let retryTimer: number | null = null;
    let stopped = false;
    const retryUntilFound = () => {
      if (stopped) return;
      measure();
      const el = target ? document.querySelector<HTMLElement>(`[${TARGET_ATTR}="${target}"]`) : null;
      const found = Boolean(el && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0);
      if (!found && Date.now() - startedAt < 1000) {
        retryTimer = window.setTimeout(() => {
          window.requestAnimationFrame(retryUntilFound);
        }, 80);
      }
    };
    const id1 = window.requestAnimationFrame(() => {
      const id2 = window.requestAnimationFrame(retryUntilFound);
      tickIdRef.current = id2;
    });

    // Observe resize and scroll (throttled with rAF).
    let rafPending = false;
    const throttled = () => {
      if (rafPending) return;
      rafPending = true;
      window.requestAnimationFrame(() => {
        rafPending = false;
        measure();
      });
    };
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(throttled);
      ro.observe(document.body);
    }
    window.addEventListener('resize', throttled, { passive: true });
    window.addEventListener('scroll', throttled, { passive: true });
    const mo = new MutationObserver(throttled);
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      stopped = true;
      cancelAnimationFrame(id1);
      if (retryTimer) window.clearTimeout(retryTimer);
      if (tickIdRef.current) cancelAnimationFrame(tickIdRef.current);
      window.removeEventListener('resize', throttled);
      window.removeEventListener('scroll', throttled);
      ro?.disconnect();
      mo.disconnect();
    };
  }, [show, target, pathname, measure]);

  /* ---------- Accessibility: Esc closes the tour (Part 34). ---------- */
  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleSkip();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  const handleSkip = useCallback(() => {
    dismissTourSync();
    setDismissedSession(true);
    onDismiss?.();
  }, [onDismiss]);

  const handleResume = useCallback(() => {
    resumeTourSync();
    setDismissedSession(false);
    // schedule immediate re-measure after the DOM re-render.
    window.requestAnimationFrame(() => window.requestAnimationFrame(measure));
  }, [measure]);

  if (!mounted || !show) return null;
  if (!step) return null;

  // Pre-compute step view.
  const stageIndex = Math.max(0, Math.min(3, step.journey.currentIndex));
  const waiting = step.id === 'journey_prepare_vpn';
  const noTarget = !target || target === 'guide_help' || !r?.found;

  const overlay = (
    <>
      {/* Soft dim layer — NOT a hard modal prison (Part 4). */}
      <div
        className="tour-backdrop"
        aria-hidden
        onClick={handleSkip}
        style={{
          // CSS custom properties for the spotlight cutout.
          ['--tour-x' as any]: r ? `${r.t.left}px` : '0px',
          ['--tour-y' as any]: r ? `${r.t.top}px` : '0px',
          ['--tour-w' as any]: r ? `${r.t.width}px` : '0px',
          ['--tour-h' as any]: r ? `${r.t.height}px` : '0px',
          ['--tour-radius' as any]: '14px',
        }}
      />

      {/* Emerald ring/glow around the real target (Parts 5–6). */}
      {!noTarget && r && (
        <div
          ref={spotlightRef}
          className="tour-spotlight-ring"
          aria-hidden
          style={{
            top: r.t.top,
            left: r.t.left,
            width: r.t.width,
            height: r.t.height,
          }}
        />
      )}

      {/* Tour popover card. */}
        <div
          ref={popoverRef}
          role="dialog"
          aria-modal="false"
          aria-label="Setup guide"
          aria-describedby="tour-body"
          className={
            'tour-popover ' +
            (r?.placement.mode === 'bottom-sheet'
              ? 'tour-popover-sheet'
              : `tour-popover-card tour-arrow-${r?.placement.arrowSide || 'top'}`)
          }
        style={
          r && r.placement.mode === 'near-target'
            ? {
                top: r.placement.popoverTop,
                left: r.placement.popoverLeft,
                maxWidth: 340,
                ['--arrow-from-top' as any]: typeof r.placement.arrowFromTop === 'number' ? `${r.placement.arrowFromTop}px` : undefined,
                ['--arrow-from-left' as any]: typeof r.placement.arrowFromLeft === 'number' ? `${r.placement.arrowFromLeft}px` : undefined,
                ['--arrow-side' as any]: r.placement.arrowSide,
              }
            : undefined
        }
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-black uppercase tracking-[0.14em] text-emerald-300">
              {waiting ? 'In progress' : `Step ${stageIndex + 1} of 4`}
            </div>
            <h3 className="mt-1 text-base font-black text-white">{step.title}</h3>
          </div>
          <button
            type="button"
            onClick={handleSkip}
            className="tour-close"
            aria-label="Close setup guide"
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <p id="tour-body" className="mt-1.5 text-sm leading-5 text-white/70">
          {step.body}
        </p>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {waiting ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-black uppercase tracking-[0.1em] text-emerald-200">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300" />
              No action needed
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.1em] text-white/45">
              Click the highlighted action
            </span>
          )}
          <button
            type="button"
            onClick={handleSkip}
            className="inline-flex min-h-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] px-3 text-[11px] font-bold text-white/70 hover:border-white/20 hover:text-white"
          >
            Skip guide
          </button>
        </div>

        {/* Graceful: target missing → offer Resume (Part 25). */}
        {noTarget && !waiting && (
          <p className="mt-3 text-xs text-amber-100/80">
            Can’t find the next button right now. Use the help panel to{' '}
            <button
              type="button"
              onClick={handleResume}
              className="underline decoration-white/25 underline-offset-2 hover:text-white"
            >
              resume the guide
            </button>{' '}
            after navigating to the correct screen.
          </p>
        )}
      </div>
    </>
  );

  return createPortal(overlay, document.body);
}

/**
 * Help / resume setup guide content.  Mounted inside the existing Help
 * disclosure so users can re-open the Focus Tour on demand (Part 19).
 */
export function HelpResumeSetupGuide({ onResume, step }: { onResume: () => void; step: OnboardingStep | null | undefined }) {
  const label =
    !step || step.complete ? 'Show me what to do next' : 'Resume setup guide';
  const current =
    step && !step.complete
      ? { label: step.journey.steps[Math.max(0, Math.min(3, step.journey.currentIndex))]?.label ?? 'Add your device', title: step.title }
      : null;
  return (
    <div className="space-y-2">
      {current && (
        <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] p-3 text-xs text-emerald-100/90">
          <div className="text-[10px] font-black uppercase tracking-[0.12em] text-emerald-300">Current step</div>
          <div className="mt-0.5 font-black text-white">{current.label} · {current.title}</div>
        </div>
      )}
      <button
        type="button"
        onClick={onResume}
        className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-4 text-xs font-black text-emerald-100 transition hover:bg-emerald-400/15"
      >
        {label}
      </button>
    </div>
  );
}
