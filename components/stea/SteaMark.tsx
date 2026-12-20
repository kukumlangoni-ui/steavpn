'use client';

/**
 * SteaMark — the canonical STEA S mark.
 *
 * Uses the ORIGINAL transparent master at /steavpnlogo-ui.png
 * (1024x1024 RGBA). This is the single source of truth for the STEA family
 * identity. Classroom / Websites / 360 must reuse this same component —
 * never redraw the S.
 *
 * Variants:
 *  - 'default'     — bordered surface tile (logo lockup context)
 *  - 'bare'        — just the mark, no surface treatment (watermarks, dashboard
 *                    badges)
 *  - 'monochrome'  — single-color tint via CSS (for footer / dark surfaces)
 */

import Image from 'next/image';
import type { CSSProperties } from 'react';

type SteaMarkVariant = 'default' | 'bare' | 'monochrome';

export interface SteaMarkProps {
  /** Pixel size (renders as a square). Default 36. */
  size?: number;
  variant?: SteaMarkVariant;
  /** Override the surface tile background (default variant only). */
  tileClassName?: string;
  className?: string;
  /** Pass-through for alt text. */
  alt?: string;
  /** Decorative mark (e.g. watermark) — sets aria-hidden. */
  decorative?: boolean;
  priority?: boolean;
  style?: CSSProperties;
}

const MASTER_SRC = '/steavpnlogo-ui.png';

export default function SteaMark({
  size = 36,
  variant = 'default',
  tileClassName,
  className = '',
  alt = 'STEA',
  decorative = false,
  priority = false,
  style,
}: SteaMarkProps) {
  // 'bare' and 'monochrome' render the mark directly (no surrounding tile).
  if (variant !== 'default') {
    return (
      <Image
        src={MASTER_SRC}
        alt={decorative ? '' : alt}
        role={decorative ? 'presentation' : undefined}
        aria-hidden={decorative || undefined}
        width={size}
        height={size}
        priority={priority}
        className={`object-contain ${variant === 'monochrome' ? 'stea-mark-monochrome' : ''} ${className}`}
        style={{
          width: size,
          height: size,
          maxWidth: '100%',
          ...style,
        }}
      />
    );
  }

  // 'default' — bordered surface tile (the lockup visual).
  return (
    <span
      className={`inline-flex items-center justify-center overflow-hidden flex-shrink-0 rounded-stea bg-stea-primary/10 ${tileClassName ?? ''} ${className}`}
      style={{ width: size, height: size, ...style }}
    >
      <Image
        src={MASTER_SRC}
        alt={decorative ? '' : alt}
        role={decorative ? 'presentation' : undefined}
        aria-hidden={decorative || undefined}
        width={size}
        height={size}
        priority={priority}
        className="object-contain"
        style={{ width: '100%', height: '100%', padding: Math.max(2, size * 0.08) }}
      />
    </span>
  );
}
