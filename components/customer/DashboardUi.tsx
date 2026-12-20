'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';

type PageHeaderProps = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
  actions?: ReactNode;
};

export function DashboardPageHeader({
  eyebrow,
  title,
  subtitle,
  action,
  actions,
}: PageHeaderProps) {
  const finalActions = action ?? actions;
  return (
    <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-stea-primary">
            {eyebrow}
          </p>
        )}
        <h1 className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 max-w-2xl text-sm leading-6 text-white/55">
            {subtitle}
          </p>
        )}
      </div>
      {finalActions && <div className="flex-shrink-0">{finalActions}</div>}
    </div>
  );
}

type CardProps = {
  title: string;
  value: ReactNode;
  caption?: ReactNode;
  icon?: LucideIcon;
  tone?: 'default' | 'success' | 'warning' | 'danger' | 'neutral';
};

const toneClasses = {
  default: 'text-white/45 bg-white/[0.04]',
  neutral: 'text-white/45 bg-white/[0.04]',
  success: 'text-emerald-300 bg-emerald-400/10',
  warning: 'text-amber-300 bg-amber-400/10',
  danger: 'text-red-300 bg-red-400/10',
};

export function DashboardMetricCard({
  title,
  value,
  caption,
  icon: Icon,
  tone = 'default',
}: CardProps) {
  return (
    <section className="rounded-2xl border border-white/10 bg-[#0d111c] p-4 shadow-stea-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-white/38">
            {title}
          </p>
          <div className="mt-2 min-w-0 text-xl font-black leading-tight text-white">
            {value}
          </div>
          {caption && (
            <p className="mt-1 text-xs leading-5 text-white/48">{caption}</p>
          )}
        </div>
        {Icon && (
          <div
            className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl ${toneClasses[tone]}`}
          >
            <Icon size={18} />
          </div>
        )}
      </div>
    </section>
  );
}

type BadgeTone = 'success' | 'warning' | 'danger' | 'neutral' | 'brand' | 'default';

const badgeToneClasses: Record<BadgeTone, string> = {
  success: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300',
  warning: 'border-amber-400/25 bg-amber-400/10 text-amber-300',
  danger: 'border-red-400/25 bg-red-500/10 text-red-300',
  neutral: 'border-white/10 bg-white/[0.045] text-white/55',
  brand: 'border-stea-primary/25 bg-stea-primary/10 text-stea-primary',
  default: 'border-white/10 bg-white/[0.045] text-white/55',
};

export function StatusBadge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: BadgeTone;
}) {
  return (
    <span
      className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.1em] ${badgeToneClasses[tone]}`}
    >
      {children}
    </span>
  );
}

export function DashboardLoading({ label = 'Loading dashboard' }: { label?: string }) {
  return (
    <div className="flex min-h-[44vh] items-center justify-center rounded-2xl border border-white/10 bg-[#0d111c]">
      <div className="flex items-center gap-3 text-sm font-semibold text-white/60">
        <Loader2 size={18} className="animate-spin text-stea-primary" />
        {label}
      </div>
    </div>
  );
}

export function DashboardError({
  message,
  retryLabel = 'Retry',
  onRetry,
}: {
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-2xl border border-red-400/25 bg-red-500/10 p-5 text-red-100">
      <div className="flex items-start gap-3">
        <AlertCircle size={18} className="mt-0.5 flex-shrink-0 text-red-300" />
        <div>
          <p className="text-sm font-bold">{message}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex min-h-10 items-center justify-center rounded-xl bg-red-500 px-4 text-xs font-bold text-white transition hover:bg-red-400"
            >
              {retryLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon: Icon = AlertCircle,
  title,
  body,
  href,
  actionLabel,
}: {
  icon?: LucideIcon;
  title: string;
  body?: string;
  href?: string;
  actionLabel?: string;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#0d111c] p-8 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-white/[0.045] text-white/45">
        <Icon size={22} />
      </div>
      <p className="mt-4 text-base font-black text-white">{title}</p>
      {body && <p className="mt-1 text-sm text-white/50">{body}</p>}
      {href && actionLabel && (
        <Link
          href={href}
          className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-stea-primary px-5 text-sm font-bold text-white transition hover:bg-stea-primary-hover"
        >
          {actionLabel}
        </Link>
      )}
    </div>
  );
}

// =========================================================================
// Orders (on dashboard overview)
// =========================================================================

export function OrderCard({ order }: { order: Record<string, unknown> }) {
  const id = String(order.id || order.order_number || '');
  const status = String(order.status || order.payment_status || 'unknown').toLowerCase();
  const amount = Number(order.amount || order.amount_cents || 0);
  const currency = String(order.currency || order.currency_code || 'USD').toUpperCase();
  const createdAt = order.created_at ? new Date(String(order.created_at)).toLocaleDateString() : null;

  const pill = (() => {
    if (['approved', 'active', 'verified', 'paid', 'complete', 'completed'].includes(status)) {
      return <StatusBadge tone="success"><CheckCircle2 size={10} />{status}</StatusBadge>;
    }
    if (['pending', 'processing'].includes(status)) {
      return <StatusBadge tone="warning"><Loader2 size={10} />{status}</StatusBadge>;
    }
    if (['failed', 'expired', 'cancelled', 'canceled', 'declined'].includes(status)) {
      return <StatusBadge tone="danger"><AlertCircle size={10} />{status}</StatusBadge>;
    }
    return <StatusBadge tone="neutral">{status}</StatusBadge>;
  })();

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-black uppercase tracking-[0.12em] text-white/32">
            Order {id.slice(0, 12) || '—'}
          </p>
          <p className="mt-0.5 text-sm font-black text-white">
            {String(order.plan_name || order.plan || order.description || 'Order')}
          </p>
          {createdAt && <p className="mt-0.5 text-[11px] text-white/45">{createdAt}</p>}
        </div>
        <div className="ml-auto flex items-center gap-2 text-right">
          {amount > 0 && (
            <p className="text-sm font-black text-white">
              {new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount)}
            </p>
          )}
          {pill}
        </div>
      </div>
    </div>
  );
}

// =========================================================================
// Modal — self-contained, accessible, focus-mode (not hard-lock focus trap).
// Supports trigger + controlled open.
// =========================================================================

export type ModalProps = {
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  closeLabel?: string;
  children?: ReactNode;
  footer?: ReactNode;
};

export function Modal({
  trigger,
  open: controlledOpen,
  onOpenChange,
  title,
  subtitle,
  size = 'md',
  closeLabel = 'Close',
  children,
  footer,
}: ModalProps) {
  const [internal, setInternal] = useState(false);
  const open = controlledOpen ?? internal;
  const setOpen = useCallback((next: boolean) => {
    if (controlledOpen === undefined) setInternal(next);
    onOpenChange?.(next);
  }, [controlledOpen, onOpenChange]);
  const dialogId = useId();
  const titleId = useId();
  const bodyId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    const scroll = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Soft focus (not a hard trap): focus the panel itself so screen readers
    // announce dialog content.  Skip when user may be typing (e.g. no
    // activeElement or it's inside the page body outside a field).
    try {
      const active = document.activeElement as HTMLElement | null;
      const tag = (active?.tagName || '').toLowerCase();
      if (!['input', 'textarea', 'select'].includes(tag)) {
        panelRef.current?.focus({ preventScroll: true });
      }
    } catch {
      /* ignore */
    }
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = scroll;
    };
  }, [open, setOpen]);

  const widthClass = size === 'sm' ? 'max-w-md' : size === 'lg' ? 'max-w-3xl' : 'max-w-xl';

  const content = open ? (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4"
      role="presentation"
    >
      <div
        className="absolute inset-0 bg-[rgba(2,6,18,0.55)] backdrop-blur-sm"
        onClick={() => setOpen(false)}
        aria-hidden
      />
      <div
        ref={panelRef}
        id={dialogId}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={subtitle ? bodyId : undefined}
        tabIndex={-1}
        className={`relative z-10 w-full ${widthClass} rounded-2xl border border-white/10 bg-[#0a1121] text-white shadow-[0_30px_90px_rgba(0,0,0,0.55)] outline-none motion-safe:animate-[fadeSlideIn_180ms_ease-out_both]`}
      >
        {(title || subtitle) && (
          <div className="flex items-start justify-between gap-3 border-b border-white/5 px-5 py-4">
            <div className="min-w-0">
              {title && (
                <h2 id={titleId} className="text-lg font-black text-white">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p id={bodyId} className="mt-0.5 text-sm text-white/55">
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={closeLabel}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.035] text-white/60 transition hover:text-white"
            >
              <X size={16} />
            </button>
          </div>
        )}
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="border-t border-white/5 px-5 py-3">{footer}</div>}
      </div>
    </div>
  ) : null;

  if (trigger) {
    return (
      <>
        <span className="inline-flex" onClick={() => setOpen(true)}>
          {trigger}
        </span>
        {content}
      </>
    );
  }
  return content;
}

export default Modal;
