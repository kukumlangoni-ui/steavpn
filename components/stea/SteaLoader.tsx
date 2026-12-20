'use client';

/**
 * SteaLoader — restrained STEA loading language.
 *
 * Small S mark + subtle progress sweep. Use only where real loading occurs.
 * No long forced splash screens.
 *
 *   <SteaLoader size={20} />           — small inline spinner
 *   <SteaLoader size={32} withMark />  — small S mark + spinner
 *   <SteaLoaderSkeleton />             — content skeleton block
 *   <SteaLoaderPage label="…" />       — page-level loading state
 *
 * Honors prefers-reduced-motion via the globals.css guard (animation
 * duration collapses to 0.001ms).
 */

import SteaMark from './SteaMark';

interface SteaLoaderProps {
  size?: number;
  /** Show the S mark beside the spinner. */
  withMark?: boolean;
  /** Optional accessible label. */
  label?: string;
  className?: string;
}

export function SteaLoader({ size = 20, withMark = false, label = 'Loading', className = '' }: SteaLoaderProps) {
  return (
    <span
      role="status"
      aria-live="polite"
      aria-label={label}
      className={`inline-flex items-center gap-2 ${className}`}
    >
      {withMark && <SteaMark size={Math.max(16, size)} variant="bare" decorative />}
      <span
        aria-hidden
        className="stea-loader"
        style={{ width: size, height: size }}
      />
    </span>
  );
}

interface SteaLoaderSkeletonProps {
  /** Height in px, or use className for full control. */
  height?: number | string;
  width?: number | string;
  rounded?: 'sm' | 'md' | 'lg' | 'full';
  className?: string;
  'aria-label'?: string;
}

export function SteaLoaderSkeleton({
  height = 16,
  width = '100%',
  rounded = 'md',
  className = '',
  'aria-label': ariaLabel,
}: SteaLoaderSkeletonProps) {
  const r = rounded === 'sm' ? 'rounded' : rounded === 'lg' ? 'rounded-stea-lg' : rounded === 'full' ? 'rounded-full' : 'rounded-stea';
  return (
    <div
      aria-hidden={ariaLabel ? undefined : true}
      aria-label={ariaLabel}
      role={ariaLabel ? 'status' : undefined}
      className={`stea-loader-skeleton bg-stea-bg-secondary animate-pulse ${r} ${className}`}
      style={{ height, width }}
    />
  );
}

interface SteaLoaderPageProps {
  label?: string;
  /** Render with the S mark above the spinner. */
  withMark?: boolean;
  /** Full-screen vs full-height. Default full-screen. */
  fullscreen?: boolean;
}

export function SteaLoaderPage({ label = 'Loading…', withMark = true, fullscreen = true }: SteaLoaderPageProps) {
  return (
    <div
      className={`${fullscreen ? 'min-h-screen' : 'min-h-[60vh]'} flex items-center justify-center px-6 bg-stea-bg-primary`}
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-4 text-center">
        {withMark && <SteaMark size={48} variant="bare" decorative priority />}
        <div className="flex items-center gap-3 text-sm font-semibold text-stea-text-secondary">
          <span className="stea-loader" style={{ width: 18, height: 18 }} aria-hidden />
          <span>{label}</span>
        </div>
      </div>
    </div>
  );
}

export default SteaLoader;
