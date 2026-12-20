'use client';

/**
 * SteaButton — the standardized STEA button primitive.
 *
 * Variants:
 *   primary     — warm STEA gold/orange gradient. Strong contrast.
 *   secondary   — white surface, brand-aware border.
 *   ghost       — low-priority text button.
 *   danger      — destructive action (delete, revoke).
 *   icon        — square icon-only button.
 *
 * Shared:
 *   - radius, typography, height system
 *   - focus state (3px brand-tinted ring — no huge orange border)
 *   - disabled, loading states
 *   - hover: subtle elevation + tiny arrow nudge (when arrow shown)
 *
 * Renders as <button> by default; pass `href` to render <Link>.
 * Honors prefers-reduced-motion via the globals.css guard.
 */

import Link from 'next/link';
import { forwardRef, type ReactNode } from 'react';
import { Loader2, type LucideIcon } from 'lucide-react';

export type SteaButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';
export type SteaButtonSize = 'sm' | 'md' | 'lg';

interface SteaButtonProps {
  variant?: SteaButtonVariant;
  size?: SteaButtonSize;
  /** Render as a Next.js Link. */
  href?: string;
  /** Click handler — only valid without `href`. */
  onClick?: () => void;
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  loading?: boolean;
  /** Optional leading icon. */
  icon?: LucideIcon;
  /** Optional trailing arrow (only for primary/secondary). */
  arrow?: boolean;
  /** For icon variant — the accessible label (required). */
  'aria-label'?: string;
  children?: ReactNode;
  className?: string;
  /** For icon variant — pixel size of the square. Default 44. */
  iconSize?: number;
  /** Pass-through for data attributes used by tests. */
  'data-testid'?: string;
  /** Pass-through for form-related attributes. */
  form?: string;
  name?: string;
  value?: string;
}

const SIZES: Record<SteaButtonSize, string> = {
  sm: 'min-h-[36px] px-3 text-[13px] rounded-lg gap-1.5',
  md: 'min-h-[44px] px-5 text-[14px] rounded-stea-lg gap-2',
  lg: 'min-h-[48px] px-7 text-[15px] rounded-stea-lg gap-2',
};

const VARIANTS: Record<SteaButtonVariant, string> = {
  primary:
    'stea-brand-gradient-to-r text-white shadow-stea-md hover:shadow-stea-lg hover:-translate-y-px',
  secondary:
    'bg-white text-stea-text-primary border border-stea-border hover:border-stea-primary/40 hover:text-stea-primary hover:bg-stea-bg-secondary',
  ghost:
    'text-stea-text-secondary hover:text-stea-text-primary hover:bg-stea-bg-secondary',
  danger:
    'bg-stea-danger text-white shadow-stea-sm hover:bg-red-600',
  icon:
    'bg-white border border-stea-border text-stea-text-primary hover:border-stea-primary/40 hover:text-stea-primary hover:bg-stea-bg-secondary',
};

const SteaButton = forwardRef<HTMLButtonElement | HTMLAnchorElement, SteaButtonProps>(
  function SteaButton(
    {
      variant = 'primary',
      size = 'md',
      href,
      onClick,
      type = 'button',
      disabled = false,
      loading = false,
      icon: Icon,
      arrow = false,
      'aria-label': ariaLabel,
      children,
      className = '',
      iconSize = 44,
      'data-testid': dataTestId,
      form,
      name,
      value,
    },
    ref
  ) {
    const isDisabled = disabled || loading;
    const isIcon = variant === 'icon';
    // NOTE: avoid dynamic Tailwind class names (e.g. `min-h-[${iconSize}px]`)
    // — Tailwind's JIT cannot see them, and they would be purged at build.
    // For the icon variant we set dimensions via inline style instead.
    const baseClass =
      `btn-stea inline-flex items-center justify-center font-semibold transition-all duration-stea-normal ease-stea focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stea-primary/50 focus-visible:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:translate-y-0 ${
        isIcon ? 'px-0 rounded-xl' : SIZES[size]
      } ${VARIANTS[variant]} ${className}`;
    const iconStyle = isIcon
      ? { width: iconSize, height: iconSize, minWidth: iconSize, minHeight: iconSize }
      : undefined;

    const inner = (
      <>
        {loading && <Loader2 size={variant === 'icon' ? 18 : 15} className="animate-stea-spin" />}
        {!loading && Icon && <Icon size={variant === 'icon' ? 20 : size === 'sm' ? 14 : 16} />}
        {children}
        {arrow && variant !== 'icon' && (
          <span className="stea-arrow" aria-hidden>
            →
          </span>
        )}
      </>
    );

    if (href) {
      return (
        <Link
          // @ts-expect-error ref typing crosses <a>/<button>; runtime is correct
          ref={ref}
          href={href}
          className={baseClass}
          style={iconStyle}
          aria-label={ariaLabel}
          data-testid={dataTestId}
          aria-disabled={isDisabled || undefined}
          tabIndex={isDisabled ? -1 : undefined}
        >
          {inner}
        </Link>
      );
    }

    return (
      <button
        ref={ref as React.Ref<HTMLButtonElement>}
        type={type}
        onClick={onClick}
        disabled={isDisabled}
        aria-label={ariaLabel}
        aria-busy={loading || undefined}
        data-testid={dataTestId}
        form={form}
        name={name}
        value={value}
        className={baseClass}
        style={iconStyle}
      >
        {inner}
      </button>
    );
  }
);

export default SteaButton;
