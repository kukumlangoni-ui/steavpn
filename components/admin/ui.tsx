'use client';
import {useAdminT} from '@/lib/admin/i18n';

import { X } from 'lucide-react';
import type { AdminCustomer, AdminOrder } from '@/lib/admin/types';
import { daysUntil } from '@/lib/admin/date';

export const inputClass =
  'w-full rounded-xl border border-white/10 bg-black/30 px-3.5 py-2.5 text-[13.5px] text-white placeholder:text-white/25 outline-none transition-colors focus:border-[#F97316]/60 focus:ring-1 focus:ring-[#F97316]/30';

export const primaryButton =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#F97316] px-4 text-[13px] font-bold text-white transition-colors hover:bg-[#EA580C] disabled:cursor-not-allowed disabled:opacity-60';

export const ghostButton =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-4 text-[13px] font-bold text-white/75 transition-colors hover:border-white/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-60';

export const smallButton =
  'inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 text-[12px] font-bold text-white/70 transition-colors hover:border-[#F97316]/40 hover:text-[#FB923C] disabled:cursor-not-allowed disabled:opacity-50';

/** Pulsing placeholder used while admin data loads. */
export function SkeletonBlock({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`block animate-pulse rounded-md bg-gray-800 ${className}`}
    />
  );
}

/** Table-shaped skeleton so the page structure appears instantly. */
export function TableSkeleton({
  rows = 6,
  columns = 4,
}: {
  rows?: number;
  columns?: number;
}) {
  const tr=useAdminT();
  return (
    <div
      role="status"
      aria-label={tr("Loading data")}
      className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#151518]/60"
    >
      <div className="flex items-center gap-4 border-b border-white/[0.07] px-5 py-3.5">
        {Array.from({ length: columns }).map((_, index) => (
          <SkeletonBlock key={index} className="h-2.5 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div
          key={rowIndex}
          className="flex items-center gap-4 border-b border-white/[0.05] px-5 py-4 last:border-0"
        >
          {Array.from({ length: columns }).map((_, colIndex) => (
            <SkeletonBlock
              key={colIndex}
              className={`h-3 flex-1 ${colIndex > 0 ? 'opacity-60' : ''}`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Skeleton rows sized to slot inside an existing table card. */
export function TableRowsSkeleton({
  rows = 6,
  columns = 4,
}: {
  rows?: number;
  columns?: number;
}) {
  const tr=useAdminT();
  return (
    <div role="status" aria-label={tr("Loading data")}>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div
          key={rowIndex}
          className="flex items-center gap-4 border-b border-white/[0.05] px-5 py-4 last:border-0"
        >
          {Array.from({ length: columns }).map((_, colIndex) => (
            <SkeletonBlock
              key={colIndex}
              className={`h-3 flex-1 ${colIndex > 0 ? 'opacity-60' : ''}`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Card-row skeleton for stat blocks and reminder lists. */
export function CardsSkeleton({ count = 3 }: { count?: number }) {
  const tr=useAdminT();
  return (
    <div role="status" aria-label={tr("Loading data")} className="grid gap-3 sm:grid-cols-3">
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="rounded-2xl border border-white/[0.08] bg-[#151518]/60 p-5"
        >
          <SkeletonBlock className="h-2.5 w-24" />
          <SkeletonBlock className="mt-3 h-6 w-16" />
        </div>
      ))}
    </div>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  const tr=useAdminT();
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-white/40">
        {tr(label)}
      </span>
      {children}
      {hint ? <span className="mt-1 block text-[11px] text-white/30">{tr(hint)}</span> : null}
    </label>
  );
}

export function ErrorNote({ message }: { message: string }) {
  const tr=useAdminT();
  return (
    <div
      role="alert"
      className="rounded-xl border border-red-400/25 bg-red-400/10 px-3.5 py-2.5 text-[12.5px] text-red-300"
    >
      {tr(message)}
    </div>
  );
}

export function NoticeNote({ message }: { message: string }) {
  const tr=useAdminT();
  return (
    <div
      role="status"
      className="rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-3.5 py-2.5 text-[12.5px] text-emerald-300"
    >
      {tr(message)}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const tr=useAdminT();
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-black/70 p-2 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tr(title)}
      onClick={onClose}
    >
      <div
        className="flex max-h-[calc(100dvh_-_16px)] min-h-0 w-full min-w-0 max-w-lg flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#151518] shadow-[0_24px_80px_rgba(0,0,0,0.65)] sm:max-h-[calc(100dvh_-_32px)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] px-5 py-3">
          <h2 className="text-[16px] font-bold text-white">{tr(title)}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("Close")}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white/50 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <X size={16} aria-hidden />
          </button>
        </div>
        <div data-modal-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
        {footer ? (
          <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-white/[0.08] px-4 py-3 sm:px-5">{footer}</div>
        ) : null}
      </div>
    </div>
  );
}

export type Tone = 'emerald' | 'amber' | 'red' | 'slate' | 'orange';

const toneClasses: Record<Tone, string> = {
  emerald: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
  amber: 'border-amber-400/25 bg-amber-400/10 text-amber-300',
  red: 'border-red-400/25 bg-red-400/10 text-red-300',
  slate: 'border-white/15 bg-white/[0.05] text-white/60',
  orange: 'border-[#F97316]/30 bg-[#F97316]/10 text-[#FB923C]',
};

export function Pill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10.5px] font-extrabold uppercase tracking-wide ${toneClasses[tone]}`}
    >
      {children}
    </span>
  );
}

export function customerState(
  customer: Pick<AdminCustomer, 'due_date' | 'status'>,
): { label: string; tone: Tone; daysLeft: number | null } {
  const daysLeft = daysUntil(customer.due_date);
  if (daysLeft === null) {
    if (customer.status === 'Pending') return { label: 'Pending', tone: 'slate', daysLeft };
    if (customer.status === 'Expired') return { label: 'Expired', tone: 'red', daysLeft };
    return { label: customer.status || 'Active', tone: 'emerald', daysLeft };
  }
  if (daysLeft < 0) return { label: 'Expired', tone: 'red', daysLeft };
  if (daysLeft <= 3) return { label: 'Expiring Soon', tone: 'orange', daysLeft };
  if (customer.status === 'Pending') return { label: 'Pending', tone: 'slate', daysLeft };
  return { label: 'Active', tone: 'emerald', daysLeft };
}

export function orderState(order: Pick<AdminOrder, 'status'>): { label: string; tone: Tone } {
  const value = order.status.toLowerCase();
  if (value === 'delivered' || value === 'fulfilled' || value === 'completed' || value === 'active') {
    return { label: 'Delivered', tone: 'emerald' };
  }
  if (value === 'paid') return { label: 'Paid — processing', tone: 'amber' };
  if (value === 'pending') return { label: 'Pending', tone: 'amber' };
  if (value === 'processing') return { label: 'Processing', tone: 'amber' };
  if (value === 'payment_review') return { label: 'Payment review', tone: 'red' };
  if (value === 'failed' || value === 'cancelled' || value === 'refunded') {
    return { label: order.status, tone: 'red' };
  }
  return { label: order.status, tone: 'slate' };
}
