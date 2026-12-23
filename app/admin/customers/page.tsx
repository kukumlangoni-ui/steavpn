'use client';
import {useAdminT} from '@/lib/admin/i18n';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Check,
  Copy,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldOff,
  Users,
} from 'lucide-react';
import AdminShell from '@/components/admin/AdminShell';
import SupplierPicker from '@/components/admin/SupplierPicker';
import { findSupplier, type AccessMethod } from '@/lib/vpn-suppliers';
import {
  ErrorNote,
  Field,
  Modal,
  NoticeNote,
  Pill,
  customerState,
  ghostButton,
  inputClass,
  primaryButton,
  smallButton,
  TableRowsSkeleton,
} from '@/components/admin/ui';
import { addDaysISO, formatDate, planDurationDays, todayISO } from '@/lib/admin/date';
import { ADMIN_CACHE_KEYS, readAdminCache, writeAdminCache } from '@/lib/admin/cache';
import type { AdminCustomer } from '@/lib/admin/types';

type ClimaxSlot={id:string;slot:number;plan:string;bought:string;maskedUsername?:string;state:"unassigned"|"reserved"|"delivered";reference:string|null};

interface CustomerFormState {
  name: string;
  email: string;
  phone: string;
  plan_name: string;
  start_date: string;
  due_date: string;
  vpn_link: string;
  supplier_id: string;
  access_method: AccessMethod;
  status: string;
  notes: string;
}

function emptyForm(): CustomerFormState {
  const start = todayISO();
  return {
    name: '',
    email: '',
    phone: '',
    plan_name: '',
    start_date: start,
    due_date: addDaysISO(start, 30),
    vpn_link: '',
    supplier_id: '',
    access_method: 'link',
    status: 'Active',
    notes: '',
  };
}

export default function AdminCustomersPage() {
  const tr=useAdminT();
  const router = useRouter();
  const [customers, setCustomers] = useState<AdminCustomer[]>(
    () => readAdminCache<AdminCustomer[]>(ADMIN_CACHE_KEYS.customers) ?? [],
  );
  // Cached data renders immediately; the refetch happens in the background.
  const [loading, setLoading] = useState(
    () => readAdminCache<AdminCustomer[]>(ADMIN_CACHE_KEYS.customers) === null,
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminCustomer | null>(null);
  const [form, setForm] = useState<CustomerFormState>(emptyForm());
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [handoffConfirmed, setHandoffConfirmed] = useState(false);
  const [initialPassword,setInitialPassword]=useState('');
  const [showInitialPassword,setShowInitialPassword]=useState(false);
  const [replacePassword,setReplacePassword]=useState(false);
  const [passwordCopied,setPasswordCopied]=useState(false);
  const [passwordFeedback,setPasswordFeedback]=useState('');
  const [passwordSaving,setPasswordSaving]=useState(false);
  const [climaxStock,setClimaxStock]=useState<ClimaxSlot[]>([]),[stockId,setStockId]=useState(''),[stockConfirmed,setStockConfirmed]=useState(false);
  function clearStock(){setStockId('');setStockConfirmed(false);}
  function clearInitialPassword(){setInitialPassword('');setShowInitialPassword(false);setReplacePassword(false);setPasswordCopied(false);setPasswordFeedback('');}
  function generateInitialPassword(){const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';const bytes=crypto.getRandomValues(new Uint8Array(18));setInitialPassword(Array.from(bytes,b=>chars[b&63]).join(''));setShowInitialPassword(true);setPasswordCopied(false);setPasswordFeedback('');}
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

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
      try{const stockResponse=await fetch('/api/admin/climax-stock',{credentials:'same-origin',cache:'no-store'});if(stockResponse.ok){const stock=await stockResponse.json();setClimaxStock(Array.isArray(stock.rows)?stock.rows:[]);}}catch{/* customer list remains available */}
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Unable to load customers.');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return customers;
    return customers.filter((customer) =>
      [customer.name, customer.email, customer.plan_name, customer.vpn_link, findSupplier(customer.supplier_id)?.name].some((value) =>
        (value || '').toLowerCase().includes(query),
      ),
    );
  }, [customers, search]);

  useEffect(()=>{const q=new URLSearchParams(location.search);if(q.get('new')==='climax'){setForm({...emptyForm(),plan_name:'Climax Android · 1 Month',supplier_id:'climax',access_method:'app',status:'Pending'});const selected=q.get('stock');if(selected&&/^[a-f0-9]{64}$/.test(selected))setStockId(selected);setModalOpen(true);}},[]);
  function openCreate() {
    setEditing(null);
    clearInitialPassword();
    clearStock();
    setHandoffConfirmed(false);
    setForm(emptyForm());
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(customer: AdminCustomer) {
    setEditing(customer);
    clearInitialPassword();
    clearStock();
    setHandoffConfirmed(false);
    setForm({
      name: customer.name ?? '',
      email: customer.email,
      phone: customer.phone ?? '',
      plan_name: customer.plan_name ?? '',
      start_date: customer.start_date ?? '',
      due_date: customer.due_date ?? '',
      vpn_link: customer.vpn_link ?? '',
      supplier_id: customer.supplier_id ?? '',
      access_method: customer.access_method ?? 'link',
      status: customer.status || 'Active',
      notes: customer.notes ?? '',
    });
    setFormError(null);
    setModalOpen(true);
  }

  function update(field: keyof CustomerFormState, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function handlePlanChange(value: string) {
    setForm((prev) => ({
      ...prev,
      plan_name: value,
      due_date: prev.start_date
        ? addDaysISO(prev.start_date, planDurationDays(value))
        : prev.due_date,
    }));
  }

  function handleStartChange(value: string) {
    setForm((prev) => ({
      ...prev,
      start_date: value,
      due_date: value ? addDaysISO(value, planDurationDays(prev.plan_name)) : prev.due_date,
    }));
  }

  async function savePasswordOnly(){
    if(!editing||passwordSaving||!initialPassword.trim())return;
    setPasswordFeedback('');
    if(form.email.trim().toLowerCase()!==editing.email.toLowerCase()){setPasswordFeedback('Save the corrected email before setting a password.');return;}
    setPasswordSaving(true);
    try{
      const r=await fetch('/api/admin/customers/'+editing.id+'/password',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({initial_password:initialPassword.trim(),replace_existing_password:replacePassword})});
      const d=await r.json();if(!r.ok||!d.password_saved)throw Error(d.error||'Unable to save password.');
      clearInitialPassword();setPasswordFeedback('Password saved. The customer can sign in now.');
    }catch(e){setPasswordFeedback(e instanceof Error?e.message:'Unable to save password.');}finally{setPasswordSaving(false);}
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!form.email.trim()) {
      setFormError('Email is required.');
      return;
    }
    if (form.access_method === 'app' && form.status === 'Active' && !handoffConfirmed) {
      setFormError('Confirm the authorized app login was delivered separately.'); return;
    }
    if(stockId&&!editing&&form.supplier_id==='climax'&&!stockConfirmed){setFormError('Confirm the selected Climax account and its terms before reservation.');return;}
    if(initialPassword.trim()&&(initialPassword.trim().length<8||new TextEncoder().encode(initialPassword.trim()).length>72)){setFormError('Initial password must be 8–72 characters (up to 72 UTF-8 bytes).');return;}
    setSaving(true);
    try {
      const response = await fetch(
        editing ? `/api/admin/customers/${editing.id}` : '/api/admin/customers',
        {
          method: editing ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ ...form, vpn_link: form.access_method === 'app' ? '' : form.vpn_link, manual_handoff_confirmed: handoffConfirmed, ...(initialPassword.trim()?{initial_password:initialPassword.trim(),replace_existing_password:replacePassword}:{}), ...(!editing&&form.supplier_id==='climax'&&stockId?{climax_stock_id:stockId,climax_stock_confirmed:stockConfirmed}:{}) }),
        },
      );
      if (response.status === 401) {
        router.replace('/admin/login/');
        return;
      }
      const data = (await response.json().catch(() => null)) as { error?: string; customer?:AdminCustomer } | null;
      if (!response.ok) {
        setFormError(data?.error || 'Unable to save this customer.');
        if(initialPassword.trim())setPasswordFeedback(data?.error || 'Unable to save this customer.');
        return;
      }
      const passwordSet=Boolean(initialPassword.trim());
      setModalOpen(false);
      clearInitialPassword();
      clearStock();
      if(!editing && form.supplier_id==='climax' && data?.customer?.id){router.push('/admin/supplier-operations/?supplier=climax&customer='+encodeURIComponent(data.customer.id));return;}
      setNotice(passwordSet?'Customer saved. Password sign-in ready; no email sent.':editing ? 'Customer updated.' : 'Customer added.');
      await load();
      window.setTimeout(() => setNotice(null), 4000);
    } catch {
      setFormError('Network error — please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function revokeTrusted(customer: AdminCustomer) {
    if (revokingId) return;
    setRevokingId(customer.id);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/customers/${encodeURIComponent(customer.id)}/trusted-devices`,
        { method: 'DELETE', credentials: 'same-origin' },
      );
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(data?.error || 'Unable to revoke remembered devices.');
      setNotice(`Remembered devices revoked for ${customer.email}. Email verification is required next sign-in.`);
      window.setTimeout(() => setNotice(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke remembered devices.');
    } finally {
      setRevokingId(null);
    }
  }

  async function copyLink(customer: AdminCustomer) {
    if (!customer.vpn_link) return;
    try {
      await navigator.clipboard.writeText(customer.vpn_link);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = customer.vpn_link;
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } finally {
        textarea.remove();
      }
    }
    setCopiedId(customer.id);
    window.setTimeout(() => setCopiedId((id) => (id === customer.id ? null : id)), 2000);
  }

  return (
    <AdminShell
      title={tr("Customers")}
      description={tr("Your reseller book — subscriptions, expiry dates and VPN access links.")}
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
          <div className="relative w-full max-w-xs">
            <Search
              size={14}
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30"
            />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={tr("Search customers…")}
              className={`${inputClass} h-9 py-0 pl-9 text-[12.5px]`}
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-[12.5px] font-bold text-white/70 transition-colors hover:border-white/25 hover:text-white"
            >
              <RefreshCw size={13} aria-hidden />
              {tr("Refresh")}
            </button>
            <button type="button" onClick={openCreate} className={primaryButton}>
              <Plus size={14} aria-hidden />
              {tr("New Customer")}
            </button>
          </div>
        </div>

        <div className="mx-4 my-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-400/25 p-3"><div><p className="font-bold text-white">{tr("Climax inventory")} · {climaxStock.length}</p><p className="text-xs text-white/65">{climaxStock.filter(r=>r.state==='unassigned').length} {tr("Unassigned · verify before delivery")} · {climaxStock.filter(r=>r.state==='delivered').length} {tr("Delivered")}</p></div><div className="flex flex-wrap gap-2"><Link href="/admin/supplier-operations/?supplier=climax" className={smallButton}>{tr("View stock")}</Link><Link href="/admin/customers/?new=climax" className={smallButton} onClick={e=>{e.preventDefault();openCreate();setForm({...emptyForm(),plan_name:'Climax Android · 1 Month',supplier_id:'climax',access_method:'app',status:'Pending'});}}>{tr("Add Climax customer")}</Link></div></div>
        {loading ? (
          <TableRowsSkeleton rows={6} columns={4} />
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-white/45">
              <Users size={22} aria-hidden />
            </div>
            <h3 className="mt-4 text-[16px] font-bold text-white">
              {customers.length === 0 ? tr("No customers yet") : tr("No matches")}
            </h3>
            <p className="mx-auto mt-1.5 max-w-sm text-[12.5px] leading-5 text-white/40">
              {customers.length === 0
                ? tr("Add your first customer manually or let paid orders flow in from Dodo Payments.")
                : tr("Try a different name, email or plan.")}
            </p>
            {customers.length === 0 ? (
              <button type="button" onClick={openCreate} className={`${primaryButton} mt-5`}>
                <Plus size={14} aria-hidden />
                {tr("Add Customer")}
              </button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left">
              <thead>
                <tr className="border-b border-white/[0.06] text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/35">
                  <th className="px-5 py-3">{tr("Customer")}</th>
                  <th className="px-4 py-3">{tr("Phone")}</th>
                  <th className="px-4 py-3">{tr("Plan")}</th>
                  <th className="px-4 py-3">{tr("Start")}</th>
                  <th className="px-4 py-3">{tr("Due")}</th>
                  <th className="px-4 py-3">{tr("Status")}</th>
                  <th className="px-4 py-3">{tr("VPN access")}</th>
                  <th className="px-5 py-3 text-right">{tr("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((customer) => {
                  const state = customerState(customer);
                  const climaxAssigned=climaxStock.find(r=>r.reference==='customer:'+customer.id);
                  return (
                    <tr
                      key={customer.id}
                      className="border-b border-white/[0.05] transition-colors last:border-0 hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3.5">
                        <p className="text-[13px] font-semibold text-white">
                          {customer.name || '—'}
                        </p>
                        <p className="text-[11.5px] text-white/40">{customer.email}</p>
                      </td>
                      <td className="px-4 py-3.5 text-[12.5px]">
                        {customer.phone ? (
                          <a
                            href={'tel:' + customer.phone}
                            className="text-orange-400 hover:underline"
                          >
                            {customer.phone}
                          </a>
                        ) : (
                          <span className="text-white/25">{tr("Not provided")}</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-[12.5px] text-white/70">
                        {customer.plan_name || '—'}
                        {findSupplier(customer.supplier_id) && <p className="mt-1 text-xs text-orange-300">{findSupplier(customer.supplier_id)?.name}</p>}
                      </td>
                      <td className="px-4 py-3.5 text-[12.5px] text-white/55">
                        {formatDate(customer.start_date)}
                      </td>
                      <td className="px-4 py-3.5 text-[12.5px] text-white/55">
                        {formatDate(customer.due_date)}
                      </td>
                      <td className="px-4 py-3.5">
                        <Pill tone={state.tone}>{tr(state.label)}</Pill>
                      </td>
                      <td className="px-4 py-3.5">
                        {customer.access_method === 'app' ? customer.supplier_id==='climax'?<Link href={'/admin/supplier-operations/?supplier=climax&customer='+encodeURIComponent(customer.id)} className={smallButton}>{climaxAssigned?'#'+climaxAssigned.slot+' · '+tr(climaxAssigned.state==='delivered'?'Delivered':'Reserved'):tr("Assign Climax stock")}</Link>:<span className="text-xs text-amber-300">{tr("App ·")} {customer.status === 'Active' ? tr("manual handoff") : tr(customer.status)}</span> : customer.vpn_link ? (
                          <button
                            type="button"
                            onClick={() => void copyLink(customer)}
                            className={smallButton}
                          >
                            {copiedId === customer.id ? (
                              <>
                                <Check size={11} className="text-emerald-400" aria-hidden />
                                {tr("Copied")}
                              </>
                            ) : (
                              <>
                                <Copy size={11} aria-hidden />
                                {tr("Copy link")}
                              </>
                            )}
                          </button>
                        ) : (
                          <span className="text-[12px] text-white/25">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void revokeTrusted(customer)}
                            disabled={revokingId === customer.id}
                            title={tr("Force email verification on all of this customer's browsers")}
                            className={smallButton}
                          >
                            {revokingId === customer.id ? (
                              <Loader2 size={11} className="animate-spin" aria-hidden />
                            ) : (
                              <ShieldOff size={11} aria-hidden />
                            )}
                            {tr("Reset OTP")}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(customer)}
                            className={smallButton}
                          >
                            <Pencil size={11} aria-hidden />
                            {tr("Edit")}
                          </button>
                        </div>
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
        open={modalOpen}
        title={editing ? tr("Edit Customer") : tr("New Customer")}
        onClose={() => {setModalOpen(false);clearInitialPassword();}}
        footer={
          <>
            <button
              type="button"
              onClick={() => {setModalOpen(false);clearInitialPassword();}}
              className={ghostButton}
            >
              {tr("Cancel")}
            </button>
            <button type="submit" form="customer-form" disabled={saving||passwordSaving} className={primaryButton}>
              {saving ? (
                <>
                  <Loader2 size={14} className="animate-spin" aria-hidden />
                  {tr("Saving…")}
                </>
              ) : editing ? (
                tr("Save Changes")
              ) : (
                tr("Add Customer")
              )}
            </button>
          </>
        }
      >
        <form id="customer-form" onSubmit={save} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <Field label={tr("Name")}>
              <input
                value={form.name}
                onChange={(event) => update('name', event.target.value)}
                placeholder={tr("Customer name")}
                className={inputClass}
              />
            </Field>
            <Field label={tr("Email")}>
              <input
                type="email"
                value={form.email}
                onChange={(event) => update('email', event.target.value)}
                placeholder="customer@email.com"
                required
                className={inputClass}
              />
            </Field>
            <div className="sm:col-span-2 rounded-2xl border border-orange-400/25 bg-orange-400/[.04] p-3 space-y-2">
              <Field label={tr("Initial login password (optional)")} hint={tr("Set a private password for this customer to sign in with their email. No verification email is sent. Leave blank to keep existing access unchanged.")}>
                <input type={showInitialPassword?'text':'password'} value={initialPassword} onChange={e=>{setInitialPassword(e.target.value);setPasswordCopied(false);setPasswordFeedback('');}} autoComplete="new-password" minLength={8} maxLength={72} className={inputClass} placeholder={tr("At least 8 characters")}/>
              </Field>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={smallButton} onClick={generateInitialPassword}>{tr("Generate password")}</button>
                <button type="button" className={smallButton} disabled={!initialPassword} onClick={()=>setShowInitialPassword(!showInitialPassword)}>{showInitialPassword?tr("Hide password"):tr("Show password")}</button>
                <button type="button" className={smallButton} disabled={!initialPassword} onClick={async()=>{try{await navigator.clipboard.writeText(initialPassword.trim());setPasswordCopied(true);}catch{setShowInitialPassword(true);}}}>{passwordCopied?tr("Copied"):tr("Copy password")}</button>
              </div>
              <p className="text-xs text-white/60">{tr("Copy before saving and give it privately to the correct customer. It cannot be revealed after saving.")}</p>
              {initialPassword.trim()&&<label className="flex items-start gap-2 text-xs leading-5 text-white/70"><input type="checkbox" className="mt-1 accent-orange-400" checked={replacePassword} onChange={e=>setReplacePassword(e.target.checked)}/>{tr("If this email already has an account, I confirm replacing its sign-in password.")}</label>}
              {editing&&<button type="button" disabled={passwordSaving||!initialPassword.trim()} className={primaryButton} onClick={()=>void savePasswordOnly()}>{passwordSaving?<Loader2 size={14} className="animate-spin"/>:null}{tr("Save password")}</button>}
              {passwordFeedback&&<p role="status" className="rounded-lg border border-orange-400/30 px-3 py-2 text-xs font-semibold text-white">{tr(passwordFeedback)}</p>}
            </div>
            <Field label={tr("Phone Number (Optional)")}>
              <input
                type="tel"
                value={form.phone}
                onChange={(event) => update('phone', event.target.value)}
                placeholder="+1234567890"
                className={inputClass}
              />
            </Field>
            <Field label={tr("Plan")}>
              <input
                value={form.plan_name}
                onChange={(event) => handlePlanChange(event.target.value)}
                list="customer-plan-options"
                placeholder={tr("e.g. Lite Monthly")}
                className={inputClass}
              />
              <datalist id="customer-plan-options"><option value="Climax Android · 1 Month"/><option value="Lite Monthly"/><option value="Basic Monthly"/><option value="Advanced Monthly"/><option value="3 Months"/><option value="1 Year Pro"/><option value="1 Year Ultra"/><option value="1 Year Enterprise"/><option value="Data Saver"/></datalist>
              <button type="button" className="mt-2 text-xs font-bold text-orange-300" onClick={()=>{setForm(prev=>({...prev,plan_name:'Climax Android · 1 Month',supplier_id:'climax',access_method:'app',vpn_link:'',status:'Pending',due_date:addDaysISO(prev.start_date,30)}));setHandoffConfirmed(false);}}>{tr("Use Climax Android plan")}</button>
            </Field>
            <Field label={tr("Status")}>
              <select
                value={form.status}
                onChange={(event) => update('status', event.target.value)}
                className={inputClass}
              >
                <option value="Active">{tr("Active")}</option>
                <option value="Pending">{tr("Pending")}</option>
                <option value="Expired">{tr("Expired")}</option>
              </select>
            </Field>
            <Field label={tr("Start date")}>
              <input
                type="date"
                value={form.start_date}
                onChange={(event) => handleStartChange(event.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label={tr("Due date")} hint={tr("Auto-calculated from the plan (+30 days for monthly).")}>
              <input
                type="date"
                value={form.due_date}
                onChange={(event) => update('due_date', event.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
          <SupplierPicker supplierId={form.supplier_id} method={form.access_method} onChange={(id, method) => {
            setForm(prev => ({ ...prev, supplier_id: id, access_method: method, ...(id==='climax'?{plan_name:'Climax Android · 1 Month',vpn_link:'',status:prev.supplier_id==='climax'?prev.status:'Pending',due_date:prev.supplier_id==='climax'?prev.due_date:addDaysISO(prev.start_date,30)}:{}) }));
            setHandoffConfirmed(false);
          }}/>
          {form.supplier_id==='climax'&&<div className="rounded-xl border border-orange-400/25 p-3 text-xs text-white/80">{editing?<Link className="font-bold text-orange-300" href={'/admin/supplier-operations/?supplier=climax&customer='+encodeURIComponent(editing.id)}>{tr("Assign or view Climax stock")}</Link>:tr("Save the pending customer first; the stock allocation screen will open automatically.")}</div>}
          {!editing&&form.supplier_id==='climax'&&<div className="rounded-xl border border-orange-400/25 p-3 space-y-2">
            <Field label={tr("Climax stock slot")}><select className={inputClass} value={stockId} onChange={e=>{setStockId(e.target.value);setStockConfirmed(false);}}><option value="">{tr("Assign later")}</option>{climaxStock.filter(r=>r.state==='unassigned').map(r=><option key={r.id} value={r.id}>#{r.slot} · {r.maskedUsername??'•••'} · {r.bought}</option>)}</select></Field>
            {stockId&&<label className="flex items-start gap-2 text-xs leading-5 text-white/75"><input type="checkbox" checked={stockConfirmed} onChange={e=>{setStockConfirmed(e.target.checked);if(e.target.checked)setForm(prev=>({...prev,status:'Pending'}));}} className="mt-1 accent-orange-400"/>{tr("I confirmed the supplier’s actual dates, resale rights and customer payment or approved free access. Reserve this slot once.")}</label>}
            <p className="text-xs text-white/60">{tr("A reserved account stays pending until you confirm delivery.")}</p>
          </div>}
          {form.access_method === 'app' ? <div className="rounded-xl border border-amber-400/20 p-3 text-xs leading-5 text-white/70">
            {tr("Deliver the individual app login securely outside STEA. Do not store passwords or activation PINs in notes. Changing this customer to app access removes the prior link.")}
            {form.status === 'Active' && <label className="mt-3 flex items-start gap-2"><input type="checkbox" checked={handoffConfirmed} onChange={e => setHandoffConfirmed(e.target.checked)}/>{tr("I verified resale permission, tested this individual account and delivered its login separately.")}</label>}
          </div> : <Field label={tr("VPN link")}>
            <textarea
              value={form.vpn_link}
              onChange={(event) => update('vpn_link', event.target.value)}
              placeholder="vless://…"
              rows={2}
              className={`${inputClass} resize-y font-mono text-[12px]`}
            />
          </Field>}
          <Field label={tr("Notes")} hint={tr("Nonsecret operational notes only. Never paste credentials or PINs.")}>
            <textarea
              value={form.notes}
              onChange={(event) => update('notes', event.target.value)}
              placeholder={tr("Internal notes about this customer")}
              rows={2}
              className={`${inputClass} resize-y`}
            />
          </Field>
          {formError ? <ErrorNote message={formError} /> : null}
        </form>
      </Modal>
    </AdminShell>
  );
}
