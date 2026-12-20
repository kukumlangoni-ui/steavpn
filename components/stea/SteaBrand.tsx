'use client';

/**
 * SteaBrand — the standardized STEA product-family lockup.
 *
 *   [S MARK]  STEA <PRODUCT>
 *
 * Hierarchy:
 *   STEA      = ecosystem / company (deep ink)
 *   <PRODUCT> = product suffix    (brand accent)
 *
 * The S mark comes from <SteaMark/> — the canonical master. The product
 * suffix is the ONLY piece that changes between STEA VPN, STEA Classroom,
 * STEA Websites, STEA 360.
 *
 * Lockup orientation is responsive-friendly: tight tracking, baseline-aligned
 * wordmark. Mobile may shrink the gap; do not re-stack.
 */

import Link from 'next/link';
import SteaMark from './SteaMark';

export type SteaProduct = 'VPN' | 'Classroom' | 'Websites' | '360';

interface SteaBrandProps {
  /** Product suffix shown after STEA. Defaults to 'VPN'. */
  product?: SteaProduct;
  /** Optional small qualifier, e.g. 'Admin' or 'Customer Portal'. */
  qualifier?: string;
  /** Mark pixel size. Default 36. */
  size?: number;
  /** Render as a link (href) or a div. Default '/' link. */
  href?: string | null;
  /** Hide the wordmark (mark-only). */
  hideWordmark?: boolean;
  className?: string;
  /** Wordmark text size override in px. Default 17. */
  textPx?: number;
  priority?: boolean;
}

export default function SteaBrand({
  product = 'VPN',
  qualifier,
  size = 36,
  href = '/',
  hideWordmark = false,
  className = '',
  textPx = 17,
  priority = false,
}: SteaBrandProps) {
  const mark = (
    <SteaMark
      size={size}
      priority={priority}
      alt={`STEA ${product}`}
    />
  );

  const wordmark = !hideWordmark && (
    <div className="flex items-baseline leading-none">
      <span
        className="font-bold tracking-tight text-stea-text-primary"
        style={{ fontSize: textPx }}
      >
        STEA
      </span>
      <span
        className="font-bold tracking-tight text-stea-primary ml-0.5"
        style={{ fontSize: textPx }}
      >
        {product}
      </span>
      {qualifier && (
        <span
          className="ml-1.5 font-semibold text-stea-text-light hidden sm:inline"
          style={{ fontSize: Math.max(10, textPx - 6) }}
        >
          {qualifier}
        </span>
      )}
    </div>
  );

  const content = (
    <>
      {mark}
      {wordmark}
    </>
  );

  if (href === null) {
    return (
      <div className={`flex items-center gap-2 flex-shrink-0 ${className}`}>
        {content}
      </div>
    );
  }

  return (
    <Link
      href={href}
      className={`flex items-center gap-2 group flex-shrink-0 ${className}`}
      aria-label={`STEA ${product} home`}
    >
      {content}
    </Link>
  );
}
