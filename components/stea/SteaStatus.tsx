'use client';

/**
 * SteaStatus — standardized product status language.
 *
 * Brand = identity (gold/orange)   — never used for system state.
 * Status color = meaning (semantic).
 *
 *   connected / online / active / protected   → green   (success)
 *   expiring / pending / trial                → amber   (warning)
 *   expired / offline / error / disconnected  → red     (danger)
 *   secure / informational                    → blue    (info)
 *
 * Use <SteaStatusDot/> for the bare dot, <SteaStatusBadge/> for a pill.
 */

import type { ReactNode } from 'react';

export type SteaStatusKind =
  | 'connected'
  | 'online'
  | 'active'
  | 'protected'
  | 'secure'
  | 'expiring'
  | 'pending'
  | 'trial'
  | 'expired'
  | 'offline'
  | 'error'
  | 'disconnected';

interface SteaStatusMapping {
  dot: string;   // tailwind bg class
  text: string;  // tailwind text class
  bg: string;    // tailwind bg class (soft)
  border: string;
  label: string;
}

const MAP: Record<SteaStatusKind, SteaStatusMapping> = {
  connected:    { dot: 'bg-stea-success',  text: 'text-stea-success',  bg: 'bg-stea-success/10',  border: 'border-stea-success/20',  label: 'Connected' },
  online:       { dot: 'bg-stea-success',  text: 'text-stea-success',  bg: 'bg-stea-success/10',  border: 'border-stea-success/20',  label: 'Online' },
  active:       { dot: 'bg-stea-success',  text: 'text-stea-success',  bg: 'bg-stea-success/10',  border: 'border-stea-success/20',  label: 'Active' },
  protected:    { dot: 'bg-stea-success',  text: 'text-stea-success',  bg: 'bg-stea-success/10',  border: 'border-stea-success/20',  label: 'Protected' },
  secure:       { dot: 'bg-stea-info',      text: 'text-stea-info',     bg: 'bg-stea-info/10',     border: 'border-stea-info/20',     label: 'Secure' },
  expiring:     { dot: 'bg-stea-warning',   text: 'text-stea-warning',  bg: 'bg-stea-warning/10',  border: 'border-stea-warning/20',  label: 'Expiring' },
  pending:      { dot: 'bg-stea-warning',   text: 'text-stea-warning',  bg: 'bg-stea-warning/10',  border: 'border-stea-warning/20',  label: 'Pending' },
  trial:        { dot: 'bg-stea-warning',   text: 'text-stea-warning',  bg: 'bg-stea-warning/10',  border: 'border-stea-warning/20',  label: 'Trial' },
  expired:      { dot: 'bg-stea-danger',    text: 'text-stea-danger',   bg: 'bg-stea-danger/10',   border: 'border-stea-danger/20',   label: 'Expired' },
  offline:      { dot: 'bg-stea-danger',    text: 'text-stea-danger',   bg: 'bg-stea-danger/10',   border: 'border-stea-danger/20',   label: 'Offline' },
  error:        { dot: 'bg-stea-danger',    text: 'text-stea-danger',   bg: 'bg-stea-danger/10',   border: 'border-stea-danger/20',   label: 'Error' },
  disconnected: { dot: 'bg-stea-danger',    text: 'text-stea-danger',   bg: 'bg-stea-danger/10',   border: 'border-stea-danger/20',   label: 'Disconnected' },
};

export interface SteaStatusDotProps {
  kind: SteaStatusKind;
  /** Pulse only on connected/online/active/protected states. */
  pulse?: boolean;
  className?: string;
  'aria-label'?: string;
}

export function SteaStatusDot({ kind, pulse = false, className = '', 'aria-label': ariaLabel }: SteaStatusDotProps) {
  const m = MAP[kind];
  const pulseCls =
    pulse && ['connected', 'online', 'active', 'protected'].includes(kind)
      ? 'animate-ping-slow'
      : '';
  return (
    <span className={`relative inline-flex ${className}`} aria-label={ariaLabel ?? m.label}>
      {pulseCls && (
        <span
          aria-hidden
          className={`absolute inset-0 rounded-full ${m.dot} ${pulseCls}`}
        />
      )}
      <span aria-hidden className={`stea-status-dot ${m.dot} relative`} />
    </span>
  );
}

export interface SteaStatusBadgeProps {
  kind: SteaStatusKind;
  /** Override the default label. */
  label?: ReactNode;
  /** Uppercase / uppercase tracking for system chips. Default true. */
  uppercase?: boolean;
  pulse?: boolean;
  className?: string;
  icon?: ReactNode;
}

export function SteaStatusBadge({
  kind,
  label,
  uppercase = true,
  pulse = false,
  className = '',
  icon,
}: SteaStatusBadgeProps) {
  const m = MAP[kind];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border ${m.bg} ${m.text} ${m.border} text-[11px] font-bold ${
        uppercase ? 'uppercase tracking-wide' : ''
      } ${className}`}
    >
      <SteaStatusDot kind={kind} pulse={pulse} />
      {icon}
      <span>{label ?? m.label}</span>
    </span>
  );
}

export default SteaStatusBadge;
