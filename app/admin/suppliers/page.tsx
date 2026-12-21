'use client';
import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import AdminShell from '@/components/admin/AdminShell';
import { inputClass } from '@/components/admin/ui';
import { VPN_SUPPLIERS, accessLabel } from '@/lib/vpn-suppliers';

export default function SuppliersPage() {
  const [platform, setPlatform] = useState('all');
  const [status, setStatus] = useState('all');
  const filtered = VPN_SUPPLIERS.filter(s =>
    (platform === 'all' || s.platforms.includes(platform)) &&
    (status === 'all' || s.status === status));
  return <AdminShell title="VPN suppliers" description="Choose a provider per customer. No automated purchase or live supplier integration.">
    <div className="mb-5 rounded-2xl border border-amber-400/20 bg-amber-400/[0.05] p-4 text-sm leading-6 text-amber-200">
      Manual-first: verify authorization, device compatibility and the actual expiry before delivery.
      Never enter supplier passwords, private keys or PINs here. WorldVPN is on hold until wholesale credit is affordable.
    </div>
    <div className="mb-5 grid gap-3 sm:grid-cols-2">
      <label className="text-sm text-white/70">Platform<select className={inputClass} value={platform} onChange={e => setPlatform(e.target.value)}><option value="all">All</option>{['Android','iOS','Windows','macOS','Linux','Android TV'].map(p => <option key={p}>{p}</option>)}</select></label>
      <label className="text-sm text-white/70">Readiness<select className={inputClass} value={status} onChange={e => setStatus(e.target.value)}><option value="all">All</option><option value="test-only">Test only</option><option value="awaiting-quote">Awaiting confirmation</option><option value="on-hold">On hold</option></select></label>
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      {filtered.map(s => <article key={s.id} className="rounded-2xl border border-white/10 bg-[#121214] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold text-white">{s.name}</h2><span className="rounded-full border border-white/10 px-2 py-1 text-xs text-amber-300">{s.status}</span></div>
        <p className="mt-3 text-sm text-white/75">{s.cost}</p>
        <p className="mt-2 text-xs text-white/55">{s.platforms.join(' · ')}</p>
        <p className="mt-2 text-xs text-white/55">{s.methods.length ? s.methods.map(accessLabel).join(' · ') : 'Research only — not selectable'}</p>
        <p className="mt-2 text-sm text-white/70">{s.bandwidth}</p>
        <p className="mt-3 text-sm leading-6 text-white/50">{s.notes}</p>
        {s.portal && <a href={s.portal} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-orange-400">Supplier website <ExternalLink size={14}/></a>}
      </article>)}
    </div>
    {!filtered.length && <p className="p-5 text-white/50">No matching suppliers. Try another platform or status.</p>}
    <p className="mt-5 text-xs text-white/40">Research snapshot: 21 Dec 2026. Prices and terms may change; never treat a listed provider as approved for a live sale.</p>
  </AdminShell>;
}
