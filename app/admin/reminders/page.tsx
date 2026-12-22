'use client';
import {useAdminT} from '@/lib/admin/i18n';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Bell, Loader2, RefreshCw, Send } from 'lucide-react';
import AdminShell from '@/components/admin/AdminShell';
import { ADMIN_CACHE_KEYS, readAdminCache, writeAdminCache } from '@/lib/admin/cache';
import {
  ErrorNote,
  NoticeNote,
  Pill,
  SkeletonBlock,
  TableRowsSkeleton,
  customerState,
} from '@/components/admin/ui';
import { daysUntil, formatDate, formatTimestamp } from '@/lib/admin/date';
import type { AdminCustomer } from '@/lib/admin/types';

export default function AdminRemindersPage() {
  const tr=useAdminT();
  const router = useRouter();
  const [customers, setCustomers] = useState<AdminCustomer[]>(
    () => readAdminCache<AdminCustomer[]>(ADMIN_CACHE_KEYS.customers) ?? [],
  );
  const [loading, setLoading] = useState(
    () => readAdminCache<AdminCustomer[]>(ADMIN_CACHE_KEYS.customers) === null,
  );
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(readAdminCache<AdminCustomer[]>(ADMIN_CACHE_KEYS.customers) === null);
    setError(null);
    try {
      const response = await fetch('/api/admin/customers', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (response.status === 401) {
        router.replace('/admin/login/');
        return;
      }
      const data = (await response.json().catch(() => null)) as
        | { customers?: AdminCustomer[]; error?: string }
        | null;
      if (!response.ok) throw new Error(data?.error || 'Unable to load customers.');
      const list = data?.customers ?? [];
      writeAdminCache(ADMIN_CACHE_KEYS.customers, list);
      setCustomers(list);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Unable to load customers.');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  const expiring = customers
    .filter((customer) => {
      const daysLeft = daysUntil(customer.due_date);
      return daysLeft !== null && daysLeft >= 0 && daysLeft <= 3;
    })
    .sort((a, b) => (a.due_date || '').localeCompare(b.due_date || ''));

  const expired = customers
    .filter((customer) => {
      const daysLeft = daysUntil(customer.due_date);
      return daysLeft !== null && daysLeft < 0;
    })
    .sort((a, b) => (b.due_date || '').localeCompare(a.due_date || ''));

  async function sendReminder(customer: AdminCustomer) {
    if (sendingId) return;
    setActionError(null);
    setNotice(null);
    setSendingId(customer.id);
    try {
      const response = await fetch('/api/admin/reminders/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ customer_id: customer.id }),
      });
      if (response.status === 401) {
        router.replace('/admin/login/');
        return;
      }
      const data = (await response.json().catch(() => null)) as
        | { error?: string; sent_to?: string; sent_at?: string }
        | null;
      if (!response.ok) {
        setActionError(data?.error || 'Unable to send this reminder.');
        return;
      }
      setNotice(`Reminder sent to ${data?.sent_to || customer.email}.`);
      const sentAt = data?.sent_at || new Date().toISOString();
      setCustomers((prev) =>
        prev.map((item) =>
          item.id === customer.id ? { ...item, last_reminder_sent: sentAt } : item,
        ),
      );
      window.setTimeout(() => setNotice(null), 5000);
    } catch {
      setActionError('Network error — please try again.');
    } finally {
      setSendingId(null);
    }
  }

  function renderRows(list: AdminCustomer[], tone: 'orange' | 'red', empty: string) {
    if (list.length === 0) {
      return <p className="px-5 py-8 text-center text-[12.5px] text-white/35">{empty}</p>;
    }
    return (
      <ul className="divide-y divide-white/[0.05]">
        {list.map((customer) => {
          const state = customerState(customer);
          return (
            <li
              key={customer.id}
              className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[13.5px] font-semibold text-white">
                    {customer.name || customer.email}
                  </p>
                  <Pill tone={tone}>
                    {tr(state.label)}
                    {state.daysLeft !== null && state.daysLeft < 0
                      ? ` · ${Math.abs(state.daysLeft)}d ago`
                      : state.daysLeft === 0
                        ? ' · today'
                        : state.daysLeft !== null
                          ? ` · ${state.daysLeft}d left`
                          : ''}
                  </Pill>
                </div>
                <p className="mt-1 text-[11.5px] text-white/40">
                  {customer.email}
                  {customer.plan_name ? ` · ${customer.plan_name}` : ''} {tr("· due")}{' '}
                  {formatDate(customer.due_date)}
                </p>
                <p className="mt-0.5 text-[11px] text-white/25">
                  {tr("Last reminder:")} {formatTimestamp(customer.last_reminder_sent)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void sendReminder(customer)}
                disabled={sendingId !== null}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3.5 text-[12.5px] font-bold text-white/75 transition-colors hover:border-[#F97316]/40 hover:text-[#FB923C] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sendingId === customer.id ? (
                  <>
                    <Loader2 size={13} className="animate-spin" aria-hidden />
                    {tr("Sending…")}
                  </>
                ) : (
                  <>
                    <Send size={13} aria-hidden />
                    {tr("Send Reminder")}
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <AdminShell
      title={tr("Reminders")}
      description={tr("Customers who are about to expire or have already lapsed. Send them a renewal email in one click.")}
    >
      {notice ? (
        <div className="mb-4">
          <NoticeNote message={notice} />
        </div>
      ) : null}
      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} />
        </div>
      ) : null}
      {actionError ? (
        <div className="mb-4">
          <ErrorNote message={actionError} />
        </div>
      ) : null}

      {loading ? (
        <div className="grid gap-5 lg:grid-cols-2" aria-busy="true">
          <div className="rounded-2xl border border-white/[0.08] bg-[#151518]/60">
            <div className="border-b border-white/[0.07] px-5 py-4">
              <SkeletonBlock className="h-3 w-32" />
            </div>
            <TableRowsSkeleton rows={4} columns={3} />
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-[#151518]/60">
            <div className="border-b border-white/[0.07] px-5 py-4">
              <SkeletonBlock className="h-3 w-24" />
            </div>
            <TableRowsSkeleton rows={4} columns={3} />
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-[12.5px] font-bold text-white/70 transition-colors hover:border-white/25 hover:text-white"
            >
              <RefreshCw size={13} aria-hidden />
              {tr("Refresh")}
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:max-w-sm">
            <div className="rounded-2xl border border-white/10 bg-[#121214] px-4 py-3.5">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/40">
                {tr("Expiring Soon")}
              </p>
              <p className="mt-1.5 text-[24px] font-extrabold leading-none text-[#FB923C]">
                {expiring.length}
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#121214] px-4 py-3.5">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/40">
                {tr("Expired")}
              </p>
              <p className="mt-1.5 text-[24px] font-extrabold leading-none text-red-300">
                {expired.length}
              </p>
            </div>
          </div>

          <section className="mt-6 rounded-2xl border border-white/10 bg-[#121214]">
            <div className="flex items-center gap-2 border-b border-white/[0.07] px-5 py-3.5">
              <Bell size={15} className="text-[#FB923C]" aria-hidden />
              <h2 className="text-[14px] font-bold text-white">{tr("Expiring Soon")}</h2>
              <Pill tone="orange">{expiring.length}</Pill>
              <span className="ml-auto hidden text-[11px] text-white/25 sm:block">
                {tr("Due within the next 3 days")}
              </span>
            </div>
            {renderRows(expiring, 'orange', 'Nothing expires in the next 3 days.')}
          </section>

          <section className="mt-4 rounded-2xl border border-white/10 bg-[#121214]">
            <div className="flex items-center gap-2 border-b border-white/[0.07] px-5 py-3.5">
              <AlertTriangle size={15} className="text-red-300" aria-hidden />
              <h2 className="text-[14px] font-bold text-white">{tr("Expired")}</h2>
              <Pill tone="red">{expired.length}</Pill>
              <span className="ml-auto hidden text-[11px] text-white/25 sm:block">
                {tr("Past their due date")}
              </span>
            </div>
            {renderRows(expired, 'red', 'No expired customers — nice.')}
          </section>
        </>
      )}
    </AdminShell>
  );
}
