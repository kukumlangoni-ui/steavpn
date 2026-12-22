'use client';
import {useAdminT} from '@/lib/admin/i18n';
import { Field, inputClass } from '@/components/admin/ui';
import { findSupplier, VPN_SUPPLIERS, type AccessMethod } from '@/lib/vpn-suppliers';

export default function SupplierPicker({supplierId, method, onChange}: {
  supplierId: string; method: AccessMethod; onChange: (id: string, method: AccessMethod) => void;
}) {
  const tr=useAdminT();
  const supplier = findSupplier(supplierId);
  return <div className="space-y-2 rounded-xl border border-white/10 p-3">
    <Field label={tr("Supplier")} hint={tr("Internal assignment; this does not purchase or activate access.")}>
      <select className={inputClass} value={supplierId} onChange={e => {
        const id = e.target.value;
        const next = findSupplier(id);
        onChange(id, next?.methods.includes(method) ? method : next?.methods[0] ?? 'link');
      }}>
        <option value="">{tr("Unassigned / existing link")}</option>
        {VPN_SUPPLIERS.filter(s => s.methods.length).map(s => <option key={s.id} value={s.id}>{s.name} — {tr(s.status)}</option>)}
      </select>
    </Field>
    <Field label={tr("Access delivery")}>
      <select className={inputClass} value={method} onChange={e => onChange(supplierId, e.target.value as AccessMethod)}>
        {(!supplier || supplier.methods.includes('link')) && <option value="link">{tr("Subscription link")}</option>}
        {supplier?.methods.includes('app') && <option value="app">{tr("App login (manual handoff)")}</option>}
      </select>
    </Field>
    {supplier && <div className="space-y-1 text-xs leading-5 text-white/60"><p>{supplier.cost}</p><p>{supplier.bandwidth}</p><p>{tr("Platforms:")} {supplier.platforms.join(', ')}</p><p className="text-amber-200">{supplier.notes}</p>
    {supplier.portal && <a href={supplier.portal} target="_blank" rel="noreferrer" className="font-bold text-orange-400">{tr("Open supplier portal ↗")}</a>}</div>}
  </div>
}
