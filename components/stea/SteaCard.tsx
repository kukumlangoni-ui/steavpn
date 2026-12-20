'use client';

/**
 * SteaCard — shared STEA card primitive.
 *
 * Visual language:
 *   - subtle border + extremely soft shadow by default
 *   - hover: slightly stronger border/shadow + tiny vertical movement
 *   - consistent radius / typography / spacing
 *
 * Variants:
 *   standard   — default elevated white card
 *   flat       — border only, no shadow (for inset use)
 *   elevated   — slightly stronger shadow (feature highlights)
 *   pricing    — pricing-card layout; recommended plan gets accent ring
 *   status     — for connection / server status displays
 *
 * Shared with all STEA products — do not introduce card float gluttony here.
 */

import { forwardRef, type ReactNode, type CSSProperties } from 'react';

export type SteaCardVariant = 'standard' | 'flat' | 'elevated' | 'pricing' | 'status';

interface SteaCardProps {
  variant?: SteaCardVariant;
  /** Mark this card as the recommended / featured option. */
  featured?: boolean;
  /** Apply hover treatment (subtle lift + brand border tint). */
  interactive?: boolean;
  /** Render as a different element (e.g. 'article' or 'a'). */
  as?: 'div' | 'article' | 'section' | 'a' | 'li';
  href?: string;
  onClick?: () => void;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  'data-testid'?: string;
  role?: string;
  'aria-label'?: string;
}

const VARIANTS: Record<SteaCardVariant, string> = {
  standard: 'bg-white border border-stea-border shadow-stea-sm',
  flat: 'bg-white border border-stea-border',
  elevated: 'bg-white border border-stea-border shadow-stea-md',
  pricing: 'bg-white border border-stea-border shadow-stea-sm',
  status: 'bg-white border border-stea-border shadow-stea-sm',
};

const SteaCard = forwardRef<HTMLElement, SteaCardProps>(function SteaCard(
  {
    variant = 'standard',
    featured = false,
    interactive = false,
    as = 'div',
    href,
    onClick,
    children,
    className = '',
    style,
    'data-testid': dataTestId,
    role,
    'aria-label': ariaLabel,
  },
  ref
) {
  const featuredRing =
    featured
      ? variant === 'pricing'
        ? 'border-stea-primary ring-1 ring-stea-primary/20 shadow-stea-md z-10 lg:-my-2 lg:scale-[1.02]'
        : 'border-stea-primary shadow-stea-md'
      : '';

  const interactiveCls = interactive ? 'stea-card-hover cursor-pointer' : '';

  const base = `stea-card rounded-stea-lg p-5 md:p-6 ${VARIANTS[variant]} ${featuredRing} ${interactiveCls} ${className}`;

  const Tag = as as React.ElementType;

  if (as === 'a' || href) {
    return (
      <a
        ref={ref as React.Ref<HTMLAnchorElement>}
        href={href}
        onClick={onClick}
        className={base}
        style={style}
        data-testid={dataTestId}
        role={role}
        aria-label={ariaLabel}
      >
        {children}
      </a>
    );
  }

  return (
    <Tag
      ref={ref}
      onClick={onClick}
      className={base}
      style={style}
      data-testid={dataTestId}
      role={role}
      aria-label={ariaLabel}
    >
      {children}
    </Tag>
  );
});

export default SteaCard;
