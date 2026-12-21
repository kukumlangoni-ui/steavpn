'use client';
import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import AdminShell from '@/components/admin/AdminShell';
import { inputClass } from '@/components/admin/ui';
import { VPN_SUPPLIERS } from '@/lib/vpn-suppliers';
import { SUPPLIER_BRIEFS, SUPPLIER_FX_NOTE, MONTHLY_COSTS, estimateGrossMargin, type Focus } from '@/lib/vpn-supplier-briefs';

import { SUPPLIER_COMPARISON, DELIVERY_LABELS, FUNDING_LABELS, DATA_LABELS, matchesDelivery, priceOrder, type BrowseSort } from '@/lib/vpn-supplier-filters';

const FOCUS: Record<Focus, string> = { current: 'Current provider', priority: 'Focus now', backup: 'Check next', hold: 'Hold for later', research: 'Research only' };
const STATUS = { 'test-only': 'Test only', 'awaiting-quote': 'Awaiting quote', 'on-hold': 'On hold' } as const;

export default function SuppliersPage() {
  const [platform, setPlatform] = useState('all');
  const [status, setStatus] = useState('all');
  const [focus, setFocus] = useState('all');
  const [selling, setSelling] = useState('19.99');
  const [delivery,setDelivery] = useState('all');
  const [funding,setFunding] = useState('all');
  const [data,setData] = useState('all');
  const [sort,setSort] = useState<BrowseSort>('recommended');
  const [search,setSearch] = useState('');
  const sellingPrice = Number(selling);
  const cny = (amount: number) => new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(amount);
  const filtered = VPN_SUPPLIERS.filter(s => {
    const meta=SUPPLIER_COMPARISON[s.id];
    return (focus === 'all' || SUPPLIER_BRIEFS[s.id]?.focus === focus) && (platform === 'all' || s.platforms.includes(platform)) && (status === 'all' || s.status === status) && matchesDelivery(meta.delivery,delivery) && (funding==='all'||meta.funding===funding) && (data==='all'||meta.data===data) && (!search.trim()||`${s.name} ${s.platforms.join(' ')}`.toLowerCase().includes(search.trim().toLowerCase()));
  }).sort((a,b)=>{
    if(sort==='recommended'){const order: Focus[]=['current','priority','backup','hold','research'];return order.indexOf(SUPPLIER_BRIEFS[a.id].focus)-order.indexOf(SUPPLIER_BRIEFS[b.id].focus);}
    const first=priceOrder(a.id,sort,MONTHLY_COSTS[a.id]?.yuan), second=priceOrder(b.id,sort,MONTHLY_COSTS[b.id]?.yuan);
    return first===second?0:first<second?-1:1;
  });
  function clearFilters(){setDelivery('all');setFunding('all');setData('all');setSort('recommended');setSearch('');setFocus('all');setPlatform('all');setStatus('all');}
  return <AdminShell title="VPN suppliers" description="Choose a provider per customer. No automated purchase or live supplier integration.">
    <div className="mb-5 rounded-2xl border border-amber-400/20 bg-amber-400/[0.05] p-4 text-sm leading-6 text-amber-200">
      Manual-first: verify authorization, device compatibility and the actual expiry before delivery.
      Never enter supplier passwords, private keys or PINs here. WorldVPN is on hold until wholesale credit is affordable.
    </div>
    <div className="mb-5 rounded-2xl border border-white/10 bg-[#121214] p-5">
      <h2 className="mb-2 text-lg font-bold text-white">Where to focus now</h2>
      <p className="text-sm leading-6 text-white/75">Sanmao: current provider reference, compare your actual subscription cost. Enova: best app-based zero-upfront lead. Climax: Android test first. Artemida: subscription-link alternative. WorldVPN: proven free-app connection, but the ≈¥671 minimum makes it a future option. These are research priorities, not approved suppliers.</p>
      <p className="mt-3 text-xs leading-5 text-white/65">{SUPPLIER_FX_NOTE}</p>
    </div>
    <div className="mb-5 rounded-2xl border border-white/10 bg-[#121214] p-5">
      <h2 className="mb-2 text-lg font-bold text-white">Estimate your monthly profit in yuan</h2>
      <p className="text-sm leading-6 text-white/75">Enter the monthly price you intend to charge. Each card with a known monthly wholesale rate compares that cost against your price. This is gross profit before processing fees, tax, refunds, support or unused inventory, not guaranteed income. Your actual STEA checkout prices are unchanged.</p>
      <label className="mt-3 block max-w-xs text-sm text-white/85" htmlFor="supplier-selling-price">Your selling price (CNY/customer/month)</label>
      <input className={`${inputClass} max-w-xs`} id="supplier-selling-price" type="number" min="0.01" step="0.01" inputMode="decimal" value={selling} onChange={e=>setSelling(e.target.value)}/>
    </div>
    <section className="mb-5 rounded-2xl border border-white/10 bg-[#121214] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold text-white">Find the right supplier</h2><button type="button" onClick={clearFilters} className="text-sm font-semibold text-orange-300 hover:text-white">Reset filters</button></div>
      <div className="mt-3 flex flex-wrap gap-2" aria-label="Delivery category">{[['all','All VPNs'],['link','Subscription links'],['app','App-based VPNs'],['both','Both methods'],['unknown','Other / research']].map(([value,label])=><button key={value} type="button" aria-pressed={delivery===value} onClick={()=>setDelivery(value)} className={`rounded-full border px-4 py-2 text-sm font-semibold ${delivery===value?'border-orange-400 bg-orange-400 text-black':'border-white/15 text-white/80 hover:border-orange-400/50'}`}>{label}</button>)}</div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <label className="text-sm text-white/80">Search<input aria-label="Search suppliers" className={inputClass} type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name or device"/></label>
        <label className="text-sm text-white/80">Payment model<select aria-label="Payment model" className={inputClass} value={funding} onChange={e=>setFunding(e.target.value)}><option value="all">All payment models</option>{Object.entries(FUNDING_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-sm text-white/80">Sort by<select aria-label="Sort suppliers" className={inputClass} value={sort} onChange={e=>setSort(e.target.value as BrowseSort)}><option value="recommended">Recommended order</option><option value="monthly">Lowest wholesale monthly</option><option value="equivalent">Lowest advertised monthly equivalent</option><option value="startup">Lowest starting cash</option></select></label>
      </div>
      <details className="mt-4 rounded-xl border border-white/10 p-3"><summary className="cursor-pointer text-sm font-semibold text-white">More filters</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm text-white/80">Data<select aria-label="Data allowance" className={inputClass} value={data} onChange={e=>setData(e.target.value)}><option value="all">All data allowances</option>{Object.entries(DATA_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-sm text-white/80">Priority<select aria-label="Priority" className={inputClass} value={focus} onChange={e => setFocus(e.target.value)}><option value="all">All</option>{Object.entries(FOCUS).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-sm text-white/80">Platform<select aria-label="Platform" className={inputClass} value={platform} onChange={e => setPlatform(e.target.value)}><option value="all">All</option>{['Android','iOS','Windows','macOS','Linux','Android TV','Apple TV','Fire TV'].map(p => <option key={p}>{p}</option>)}</select></label>
        <label className="text-sm text-white/80">Readiness<select aria-label="Readiness" className={inputClass} value={status} onChange={e => setStatus(e.target.value)}><option value="all">All</option><option value="test-only">Test only</option><option value="awaiting-quote">Awaiting confirmation</option><option value="on-hold">On hold</option></select></label>
      </div></details>
      <p className="mt-3 text-sm text-white/85" aria-live="polite">{filtered.length} of {VPN_SUPPLIERS.length} suppliers</p><p className="mt-1 text-xs leading-5 text-white/65">{sort==='equivalent'?'Includes retail, prepaid annual and multi-month offers; not the amount charged each month. Check the price basis and commercial rights.':sort==='monthly'?'Comparable advertised or quoted wholesale monthly rates only. Unknown rates sort last.':sort==='startup'?'Minimum known starting cash; zero-upfront advertising is not a signed agreement. Unknown amounts sort last.':'Use the categories to compare delivery and payment terms. Research listings are not authorized to sell.'}</p>
    </section>
    <div className="grid gap-4 lg:grid-cols-2">
      {filtered.map(s => {
        const brief = SUPPLIER_BRIEFS[s.id];
        if (!brief) return null;
        const meta = SUPPLIER_COMPARISON[s.id];
        const estimate = estimateGrossMargin(s.id, sellingPrice);
        const facts = [['Wholesale pricing', brief.wholesale], ['Starting cost / requirements', brief.startup], ['Devices and connection limits', brief.devices], ['Data allowance', brief.data]];
        return <article key={s.id} className="min-w-0 rounded-2xl border border-white/10 bg-[#121214] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold text-white">{s.name}</h2><span className="rounded-full border border-white/15 px-2 py-1 text-xs text-amber-300">{STATUS[s.status]}</span></div>
          <p className="mt-2 text-xs font-semibold text-orange-300">{FOCUS[brief.focus]} · {DELIVERY_LABELS[meta.delivery]}{!s.methods.length?' · Research only':''}</p>
          <div className="mt-3 flex flex-wrap gap-1.5 text-xs"><span className="rounded-full border border-white/15 px-2 py-1 text-white/85">{FUNDING_LABELS[meta.funding]}</span><span className="rounded-full border border-white/15 px-2 py-1 text-white/85">{DATA_LABELS[meta.data]}</span></div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2"><div className="rounded-lg border border-white/10 p-3"><p className="text-xs text-white/70">Starting cash</p><p className="mt-1 text-lg font-bold text-white">{meta.startup===undefined?'Ask supplier':meta.startup===0?'¥0 advertised':cny(meta.startup)}</p><p className="mt-1 text-xs text-white/65">{meta.funding==='retail'?'Retail only':meta.funding==='after-sale'||meta.funding==='provider-checkout'?'Confirm terms and eligibility':'See requirements below'}</p></div><div className="rounded-lg border border-white/10 p-3"><p className="text-xs text-white/70">Lowest advertised monthly equivalent</p><p className="mt-1 text-lg font-bold text-white">{meta.equivalent===undefined?'Quote needed':cny(meta.equivalent)}</p><p className="mt-1 text-xs leading-5 text-white/65">{meta.basis||'No comparable price verified'}</p></div></div>
          {estimate ? <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <p className="text-xs font-semibold text-white/75">Estimated monthly cost per customer</p><p className="text-2xl font-bold text-white">{cny(estimate.cost)}</p>
            <p className={`mt-1 text-sm font-semibold ${estimate.gross >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>Gross {estimate.gross >= 0 ? 'profit' : 'loss'}: {cny(Math.abs(estimate.gross))} · {estimate.marginPercent.toFixed(1)}%</p>
            <p className="mt-2 text-xs leading-5 text-white/70">{estimate.basis}</p>
          </div> : <p className="mt-4 text-sm text-white/75">Monthly profit: {sellingPrice > 0 && Number.isFinite(sellingPrice) ? 'not available until a comparable wholesale quote is confirmed.' : 'enter a valid selling price.'}</p>}
          <dl className="mt-4 space-y-3">{facts.map(([label,value]) => <div key={label} className="border-t border-white/10 pt-3"><dt className="text-xs font-semibold uppercase tracking-wide text-white/75">{label}</dt><dd className="mt-1 break-words text-sm leading-6 text-white/90">{value}</dd></div>)}</dl>
          <div className="mt-4 rounded-xl border border-orange-400/20 bg-orange-400/[0.06] p-3"><p className="text-xs font-semibold text-orange-300">Recommended next step</p><p className="mt-1 text-sm leading-6 text-white/90">{brief.next}</p></div>
          <details className="mt-4 rounded-xl border border-white/10 p-3" open={brief.focus === 'priority'}>
            <summary className="cursor-pointer text-sm font-semibold text-white">How it works, test access & evidence</summary>
            <dl className="mt-3 space-y-3">{[['Delivery & renewals',brief.fulfillment],['Free trial / quality',brief.trial],['Evidence & verification',brief.evidence]].map(([label,value]) => <div key={label}><dt className="text-xs font-semibold text-white/70">{label}</dt><dd className="mt-1 break-words text-sm leading-6 text-white/85">{value}</dd></div>)}</dl>
          </details>
          <div className="mt-4 flex flex-wrap gap-2">{[...(s.portal ? [{label:'Supplier website',url:s.portal}] : []), ...(brief.links || [])].filter((link,index,all)=>all.findIndex(l=>l.url===link.url)===index).map(link => <a key={link.url} href={link.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-bold text-orange-300 hover:border-orange-400/40">{link.label}<ExternalLink size={13}/></a>)}</div>
        </article>;
      })}
    </div>
    {!filtered.length && <p className="p-5 text-white/50">No matching suppliers. Reset or adjust your filters.</p>}
    <p className="mt-5 text-xs text-white/40">Research snapshot: 21 Dec 2026. Retail prices are not wholesale quotes. No supplier is authorized for live fulfillment solely by appearing here; verify reseller rights, local laws, test results, and the actual total cost before sale.</p>
  </AdminShell>;
}
