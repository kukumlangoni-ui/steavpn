'use client';

import type { OnboardingStep, GuidedTarget } from '@/lib/onboarding';
import { ContextHelp } from './ContextHelp';

/**
 * GuidedAction — lightweight glow wrapper.
 *
 * Rules (Part 33):
 *   - Buttons stay ORANGE (brand).
 *   - A ring/glow on the outer wrapper provides the EMERALD guidance signal
 *     (green = guided / ready / success).
 *   - No duplicate "Next step" labels underneath (Part 2 cleanup).
 *   - Guided-target attribute is rendered on the wrapper so FocusTour can
 *     resolve the spotlight rectangle.
 */
type Props = {
  step: OnboardingStep | null | undefined;
  target: GuidedTarget;
  children: React.ReactNode;
  className?: string;
  /** When true, the target element is an input/select/form-field instead of a clickable CTA. */
  formField?: boolean;
  /** When true, we still lift the element above dim backdrop, but no emerald pulse. */
  highlightOnly?: boolean;
  /** Backward-compatibility prop for ServerCenter.  It is not rendered by the
   *  wrapper; it signals intent without duplicating labels (Part 32). */
  label?: string;
  /** Backward-compatibility prop for ServerCenter.  When `disabled` we
   *  quietly suppress the glow so the wrapped button is authoritative. */
  disabled?: boolean;
  /** @deprecated use `formField` instead. Kept for imports. */
  form?: boolean;
};

export function GuidedAction({
  step,
  target,
  children,
  className = '',
  formField = false,
  highlightOnly = false,
  label,
  disabled,
  form,
}: Props) {
  void label;
  const isForm = formField || Boolean(form);
  const matches =
    !disabled && Boolean(step && !step.complete && !step.blocked && step.target === target);
  const pulse = matches && !highlightOnly && !isForm;
  const elevated = matches || highlightOnly;

  return (
    <div
      data-onboarding-target={target}
      className={[
        'guided-action-wrap',
        pulse ? 'is-guided' : '',
        matches && isForm ? 'is-guided-form' : '',
        elevated ? 'is-guided-elevated' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </div>
  );
}

/** Legacy re-export so files that used to `import { ContextHelp, GuidedAction }`
 *  from the GuidedAction module continue to work without a search/replace. */
export { ContextHelp };

export default GuidedAction;
