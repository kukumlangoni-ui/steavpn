'use client';
import {useAdminT} from '@/lib/admin/i18n';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2, RefreshCw, ShoppingBag } from 'lucide-react';
import AdminShell from '@/components/admin/AdminShell';
import SupplierPicker from '@/components/admin/SupplierPicker';
import { findSupplier, type AccessMethod } from '@/lib/vpn-suppliers';
import {
  ErrorNote,
  Field,
  Modal,
  NoticeNote,
  Pill,
  ghostButton,
  inputClass,
  orderState,
  primaryButton,
  smallButton,
  TableRowsSkeleton,
} from '@/components/admin/ui';
import { addDaysISO, formatTimestamp, planDurationDays, todayISO } from '@/lib/admin/date';
import type { AdminOrder } from '@/lib/admin/types';
import { ADMIN_CACHE_KEYS, readAdminCache, writeAdminCache } from '@/lib/admin/cache';

function formatAmount(order: AdminOrder): string {
  if (order.amount_cents === null || order.amount_cents === undefined) return '—';
  const amount = (order.amount_cents / 100).toFixed(2);
  return order.currency ? `${amount} ${order.currency}` : amount;
}

export default function AdminOrdersPage() {
  const tr=useAdminT();
  const router = useRouter();
  const [orders, setOrders] = useState<AdminOrder[]>(
    () => readAdminCache<AdminOrder[]>(ADMIN_CACHE_KEYS.orders) ?? [],
  );
  const [loading, setLoading] = useState(
    () => readAdminCache<AdminOrder[]>(ADMIN_CACHE_KEYS.orders) === null,
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<AdminOrder | null>(null);
  const [vpnLink, setVpnLink] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [accessMethod, setAccessMethod] = useState<AccessMethod>('link');
  const [handoffConfirmed, setHandoffConfirmed] = useState(false);
  const [startDate, setStartDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState(addDaysISO(todayISO(), 30));
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(readAdminCache<AdminOrder[]>(ADMIN_CACHE_KEYS.orders) === null);
    setError(null);
    try {
      const response = await fetch('/api/admin/orders', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (response.status === 401) {
        router.replace('/admin/login/');
        return;
      }
      const data = (await response.json().catch(() => null)) as
        | { orders?: AdminOrder[]; error?: string }
        | null;
      if (!response.ok) throw new Error(data?.error || 'Unable to load orders.');
      const list = data?.orders ?? [];
      writeAdminCache(ADMIN_CACHE_KEYS.orders, list);
      setOrders(list);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Unable to load orders.');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  function openFulfill(order: AdminOrder) {
    const start = todayISO();
    setActiveOrder(order);
    setVpnLink(order.vpn_link ?? '');
    setSupplierId(order.supplier_id ?? '');
    setAccessMethod(order.access_method ?? 'link');
    setHandoffConfirmed(false);
    setStartDate(start);
    setDueDate(addDaysISO(start, planDurationDays(order.plan_name)));
    setFormError(null);
  }

  function handleStartChange(value: string) {
    setStartDate(value);
    if (value && activeOrder) {
      setDueDate(addDaysISO(value, planDurationDays(activeOrder.plan_name)));
    }
  }

  async function fulfill(event: React.FormEvent) {
    event.preventDefault();
    if (!activeOrder || saving) return;
    setFormError(null);
    if (accessMethod === 'app' && !handoffConfirmed) {
      setFormError('Confirm the tested, authorized app login was delivered separately.'); return;
    }
    if (accessMethod === 'link' && !vpnLink.trim()) {
      setFormError('Paste the VPN link you will send to the customer.');
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/orders/${activeOrder.id}/fulfill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ vpn_link: accessMethod === 'app' ? '' : vpnLink, supplier_id: supplierId, access_method: accessMethod, manual_handoff_confirmed: handoffConfirmed, start_date: startDate, due_date: dueDate }),
      });
      if (response.status === 401) {
        router.replace('/admin/login/');
        return;
      }
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setFormError(data?.error || 'Unable to fulfill this order.');
        return;
      }
      setActiveOrder(null);
      setNotice('Order fulfilled — the customer record was updated.');
      await load();
      window.setTimeout(() => setNotice(null), 5000);
    } catch {
      setFormError('Network error — please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminShell
      title={tr("Orders")}
      description={tr("Paid checkouts from Dodo Payments. Fulfill an order to deliver VPN access.")}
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

      <div className="rounded-2xl border border-white/10 bg-[#121214]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
          <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-white/35">
            {orders.length} {tr("order")}{orders.length === 1 ? '' : 's'}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-[12.5px] font-bold text-white/70 transition-colors hover:border-white/25 hover:text-white"
          >
            <RefreshCw size={13} aria-hidden />
            {tr("Refresh")}
          </button>
        </div>

        {loading ? (
          <TableRowsSkeleton rows={6} columns={4} />
        ) : orders.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-white/45">
              <ShoppingBag size={22} aria-hidden />
            </div>
            <h3 className="mt-4 text-[16px] font-bold text-white">{tr("No orders yet")}</h3>
            <p className="mx-auto mt-1.5 max-w-md text-[12.5px] leading-5 text-white/40">
              {tr("When a customer completes a Dodo Payments checkout, the order appears here automatically so you can fulfill it.")}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left">
              <thead>
                <tr className="border-b border-white/[0.06] text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/35">
                  <th className="px-5 py-3">{tr("Order")}</th>
                  <th className="px-4 py-3">{tr("Customer")}</th>
                  <th className="px-4 py-3">{tr("Amount")}</th>
                  <th className="px-4 py-3">{tr("Date")}</th>
                  <th className="px-4 py-3">{tr("Status")}</th>
                  <th className="px-5 py-3 text-right">{tr("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => {
                  const state = orderState(order);
                  return (
                    <tr
                      key={order.id}
                      className="border-b border-white/[0.05] transition-colors last:border-0 hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3.5">
                        <p className="text-[13px] font-semibold text-white">{order.plan_name}</p>
                        <p className="text-[11.5px] text-white/35">
                          {order.plan_code || order.id.slice(0, 8)}
                          {order.id.startsWith('stripe_pi_')&&<span className="mt-1 block text-orange-300" title={order.id.slice(7)}>Stripe · {order.id.slice(7)}</span>}
                          {findSupplier(order.supplier_id) && <span className="block text-orange-300">{findSupplier(order.supplier_id)?.name}</span>}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-[12.5px] text-white/70">{order.email}</td>
                      <td className="px-4 py-3.5 text-[12.5px] text-white/55">
                        {formatAmount(order)}
                      </td>
                      <td className="px-4 py-3.5 text-[12.5px] text-white/55">
                        {formatTimestamp(order.created_at)}
                      </td>
                      <td className="px-4 py-3.5">
                        <Pill tone={state.tone}>{tr(state.label)}</Pill>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => openFulfill(order)}
                          disabled={!['paid','delivered','fulfilled'].includes(order.status.toLowerCase())}
                          className={smallButton+' disabled:opacity-50 disabled:cursor-not-allowed'}
                        >
                          {order.status.toLowerCase() === 'delivered' ? 'Update' : tr("Fulfill Order")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={Boolean(activeOrder)}
        title={tr("Fulfill Order")}
        onClose={() => setActiveOrder(null)}
        footer={
          <>
            <button type="button" onClick={() => setActiveOrder(null)} className={ghostButton}>
              {tr("Cancel")}
            </button>
            <button type="submit" form="fulfill-form" disabled={saving} className={primaryButton}>
              {saving ? (
                <>
                  <Loader2 size={14} className="animate-spin" aria-hidden />
                  {tr("Saving…")}
                </>
              ) : (
                tr("Mark as Fulfilled")
              )}
            </button>
          </>
        }
      >
        {activeOrder ? (
          <form id="fulfill-form" onSubmit={fulfill} className="space-y-3.5">
            <div className="rounded-xl border border-white/[0.08] bg-black/30 px-3.5 py-3">
              <p className="text-[13px] font-semibold text-white">{activeOrder.plan_name}</p>
              <p className="text-[11.5px] text-white/40">{activeOrder.email}</p>
            </div>
            <SupplierPicker supplierId={supplierId} method={accessMethod} onChange={(id, method) => {setSupplierId(id); setAccessMethod(method); setHandoffConfirmed(false);}}/>
            {supplierId==='climax'&&<Link href={'/admin/supplier-operations/?supplier=climax&order='+encodeURIComponent(activeOrder.id)} className="block rounded-xl border border-orange-400/25 p-3 text-sm font-bold text-orange-300">{tr("Assign or view Climax stock")}</Link>}
            {accessMethod === 'app' ? <div className="rounded-xl border border-amber-400/20 p-3 text-xs leading-5 text-white/70">
              {tr("Deliver the individual app credentials securely outside STEA. No passwords or PINs are stored by this form.")}
              <label className="mt-3 flex items-start gap-2"><input type="checkbox" checked={handoffConfirmed} onChange={e => setHandoffConfirmed(e.target.checked)}/>{tr("I verified resale permission, tested the account and delivered the login separately. Marking fulfilled will remove any old link from this order.")}</label>
            </div> : <Field label={tr("VPN link")} hint={tr("The access link you send to the customer.")}>
              <textarea
                value={vpnLink}
                onChange={(event) => setVpnLink(event.target.value)}
                placeholder="vless://…"
                rows={3}
                required
                className={`${inputClass} resize-y font-mono text-[12px]`}
              />
            </Field>}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <Field label={tr("Start date")}>
                <input
                  type="date"
                  value={startDate}
                  onChange={(event) => handleStartChange(event.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field
                label={tr("Due date")}
                hint={tr(`Auto-calculated from the plan (+${planDurationDays(activeOrder.plan_name)} days).`)}
              >
                <input
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  className={inputClass}
                />
              </Field>
            </div>
            {formError ? <ErrorNote message={formError} /> : null}
          </form>
        ) : null}
      </Modal>
    </AdminShell>
  );
}
