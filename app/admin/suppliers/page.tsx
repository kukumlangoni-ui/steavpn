'use client';
import {useTranslation} from '@/lib/i18n/I18nProvider';
import Link from 'next/link';
import {useAdminT} from '@/lib/admin/i18n';
import { useEffect, useMemo, useState } from 'react';
import { ArrowDownUp, CheckCircle2, ChevronDown, CircleDollarSign, Clock3, ExternalLink, Globe2, Link2, MonitorSmartphone, PauseCircle, Search, ShieldCheck, Wallet, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import AdminShell from '@/components/admin/AdminShell';
import { inputClass } from '@/components/admin/ui';
import { VPN_SUPPLIERS } from '@/lib/vpn-suppliers';
import { getSupplierActivation } from '@/lib/admin/supplier-activation';
import { SUPPLIER_BRIEFS, SUPPLIER_FX_NOTE, MONTHLY_COSTS } from '@/lib/vpn-supplier-briefs';
import { SUPPLIER_COMPARISON, DELIVERY_LABELS, FUNDING_LABELS, DATA_LABELS, matchesDelivery } from '@/lib/vpn-supplier-filters';
import { defaultStage, margin, parseSupplierOffers, rankSupplier, stages, type SupplierOffers, type SupplierStage } from '@/lib/admin/supplier-decisions';

const currency = new Intl.NumberFormat('en-CN', { style: 'currency', currency: 'CNY' });
const yuan = (n: number) => currency.format(n);
const sectionOrder: SupplierStage[] = ['focus','reply','waiting','hold'];
const stageStyle: Record<SupplierStage,{border:string; badge:string; Icon:LucideIcon}> = {
  focus:{border:'border-orange-400/40',badge:'bg-orange-400/10 text-orange-200 border-orange-400/25',Icon:Zap},
  reply:{border:'border-emerald-400/35',badge:'bg-emerald-400/10 text-emerald-200 border-emerald-400/25',Icon:CheckCircle2},
  waiting:{border:'border-sky-400/25',badge:'bg-sky-400/10 text-sky-200 border-sky-400/25',Icon:Clock3},
  hold:{border:'border-white/15',badge:'bg-white/[0.06] text-white/75 border-white/15',Icon:PauseCircle},
};
const deliveryOptions = [['all','All'],['app','App-based'],['link','Subscription link']] as const;
const filterClass = inputClass + ' min-w-0';

function Stat({label,value,sub,Icon,tone='text-white'}:{label:string;value:string;sub:string;Icon:LucideIcon;tone?:string}){
  const tr=useAdminT();
  return <div className="min-w-0 rounded-xl border border-white/10 bg-black/25 p-3">
    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/65"><Icon size={14} aria-hidden/>{tr(label)}</div>
    <p className={`mt-2 break-words text-xl font-bold tracking-tight ${tone}`}>{tr(value)}</p>
    <p className="mt-1 text-[11px] leading-4 text-white/60">{tr(sub)}</p>
  </div>;
}
export default function SuppliersPage() {
  const tr=useAdminT();
  const {locale}=useTranslation();
  const [offers,setOffers] = useState<SupplierOffers>({});
  const [offerState,setOfferState] = useState<'loading'|'ready'|'unavailable'>('loading');
  const [section,setSection] = useState<'available'|'activated'>('available');
  const [search,setSearch] = useState('');
  const [delivery,setDelivery] = useState<string>('all');
  const [stage,setStage] = useState<'all'|SupplierStage>('all');
  const [device,setDevice] = useState('all');
  const [sort,setSort] = useState('recommended');
  const [selling,setSelling] = useState('19.99');
  const [unlimited,setUnlimited] = useState(false);

  useEffect(()=>{
    const controller = new AbortController();
    fetch('/api/admin/supplier-research',{credentials:'same-origin',cache:'no-store',signal:controller.signal})
      .then(async res=>{if(!res.ok)throw new Error('unavailable');return res.json();})
      .then(data=>{setOffers(parseSupplierOffers(data.offers));setOfferState(data.configured?'ready':'unavailable');})
      .catch(()=>{if(!controller.signal.aborted)setOfferState('unavailable');});
    return ()=>controller.abort();
  },[]);
  const sellingPrice = Number(selling);
  const all = useMemo(()=>VPN_SUPPLIERS.filter(s=>s.id!=='manual').map(s=>{
    const offer=offers[s.id];
    const brief={...SUPPLIER_BRIEFS[s.id],...offer?.brief};
    const meta={...SUPPLIER_COMPARISON[s.id],...offer?.comparison};
    const monthly=offer?.monthly??MONTHLY_COSTS[s.id];
    const category=offer?.stage??defaultStage(s.id,brief.focus);
    return {supplier:s,brief,meta,monthly,category,offer,platforms:offer?.platforms??s.platforms,activation:getSupplierActivation(s.id)};
  }),[offers]);
  const available=all.filter(a=>!a.activation);
  const activated=all.filter(a=>Boolean(a.activation));
  const listed=section==='available'?available:activated;
  const filtered = listed.filter(a=>(stage==='all'||a.category===stage)&&matchesDelivery(a.activation?.method??a.meta.delivery,delivery)&&(!unlimited||a.meta.data==='unlimited')&&(device==='all'||a.platforms.some(p=>p.toLowerCase().startsWith(device.toLowerCase())))&&(!search.trim()||[a.supplier.name,...a.platforms].join(' ').toLowerCase().includes(search.trim().toLowerCase())))
    .sort((a,b)=>{
      if(sort==='monthly')return (a.monthly?.yuan??Infinity)-(b.monthly?.yuan??Infinity)||rankSupplier(a.supplier.id,a.category)-rankSupplier(b.supplier.id,b.category);
      if(sort==='startup')return (a.meta.startup??Infinity)-(b.meta.startup??Infinity)||rankSupplier(a.supplier.id,a.category)-rankSupplier(b.supplier.id,b.category);
      if(sort==='equivalent')return (a.meta.equivalent??Infinity)-(b.meta.equivalent??Infinity)||rankSupplier(a.supplier.id,a.category)-rankSupplier(b.supplier.id,b.category);
      return rankSupplier(a.supplier.id,a.category)-rankSupplier(b.supplier.id,b.category);
    });
  const groups = section==='activated' ? [{key:'activated',label:'Founder-confirmed active suppliers',description:'Manual supplier relationships only. API access is not implied.',rows:filtered}] : sort==='recommended' ? sectionOrder.map(key=>({key,label:stages[key].label,description:stages[key].description,rows:filtered.filter(v=>v.category===key)})) : [{key:'sorted',label:'Comparison results',description:'Unknown prices are shown last. Retail references are not wholesale offers.',rows:filtered}];
  const reset=()=>{setSearch('');setDelivery('all');setStage('all');setDevice('all');setSort('recommended');setUnlimited(false);};
  const switchSection=(value:'available'|'activated')=>{if(value!==section){setSection(value);reset();}};
  return <AdminShell title={tr("VPN suppliers")} description={tr("Compare, test and choose the right provider. No automatic buying.")}>
    <section className="mb-5 overflow-hidden rounded-2xl border border-orange-400/25 bg-gradient-to-br from-[#21160f] via-[#171719] to-[#111113] p-5 sm:p-6">
      <div className="mb-5 grid grid-cols-2 gap-2 sm:gap-3" role="group" aria-label={tr("Supplier categories")}>
        {([['available','Available suppliers',available.length,Search],['activated','Activated suppliers',activated.length,CheckCircle2]] as const).map(([value,label,count,Icon])=><button key={value} type="button" aria-label={tr(label)} aria-pressed={section===value} onClick={()=>switchSection(value)} className={`min-w-0 rounded-xl border px-3 py-3 text-left transition sm:px-4 ${section===value?'border-orange-400/70 bg-orange-400/15 text-orange-200':'border-white/15 bg-white/[0.045] text-white/85 hover:border-orange-400/45'}`}>
          <span className="flex items-center gap-2 text-sm font-extrabold"><Icon size={17} className="shrink-0" aria-hidden/><span className="min-w-0 break-words">{tr(label)}</span></span><span aria-hidden className="mt-1 block text-xs text-white/70">{count} {tr("providers")}</span>
        </button>)}
      </div>
      <p className="mb-4 text-sm leading-5 text-white/75">{section==='available'?tr("Research candidates only. Availability, quality and commercial terms must be verified before activation."):tr("Suppliers confirmed by the founder as currently used. Manual delivery does not mean an API is connected.")}</p>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-orange-200"><ShieldCheck size={15}/> {tr("Supplier decision center")}</span><h2 className="mt-2 text-2xl font-bold tracking-tight text-white">{tr("Find the right VPN for every customer.")}</h2><p className="mt-2 max-w-xl text-sm leading-6 text-white/75">{tr("Start with free tests and zero-cash opportunities. Compare actual account costs, funding, devices and data. Buy only after confirming reseller rights.")}</p></div>
        <div className="w-full max-w-[250px] rounded-xl border border-orange-400/20 bg-black/30 p-3">
          <label htmlFor="supplier-selling-price" className="flex items-center gap-2 text-xs font-semibold text-white/80"><CircleDollarSign size={16} className="text-orange-300"/> {tr("Your monthly selling price (CNY)")}</label>
          <input className={`${inputClass} mt-2 text-lg font-bold`} id="supplier-selling-price" type="number" min="0.01" step="0.01" inputMode="decimal" value={selling} onChange={e=>setSelling(e.target.value)}/>
          <p className="mt-2 text-[11px] text-white/60">{tr("For gross profit estimates only. Checkout prices unchanged.")}</p>
        </div>
      </div>
      {section==='available'&&<div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">{sectionOrder.map(key=>{const {Icon,badge}=stageStyle[key];return <button type="button" aria-pressed={stage===key} key={key} onClick={()=>setStage(stage===key?'all':key)} className={`rounded-xl border p-3 text-left transition hover:border-white/50 ${stage===key?'border-orange-300 bg-orange-300/10':'border-white/10 bg-white/[0.035]'}`}><Icon size={17} className={badge.split(' ').find(x=>x.startsWith('text-'))}/><p className="mt-2 text-lg font-bold text-white">{listed.filter(a=>a.category===key).length}</p><p className="text-xs text-white/75">{tr(stages[key].label)}</p></button>;})}</div>}
      <p className="mt-3 text-xs text-white/65" role="status">{offerState==='loading'?tr("Loading private supplier replies…"):offerState==='ready'?tr("Private supplier replies loaded securely."):tr("Private supplier replies unavailable; showing public research only.")}</p>
    </section>
    <section className="mb-6 rounded-2xl border border-white/10 bg-[#141416] p-4">
      <div className="flex flex-wrap gap-2" aria-label={tr("VPN type")}>{deliveryOptions.map(([value,label])=><button type="button" key={value} aria-pressed={delivery===value} onClick={()=>setDelivery(value)} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold ${delivery===value?'border-orange-400 bg-orange-400 text-black':'border-white/15 text-white/85 hover:border-orange-400/50'}`}>{value==='app'?<MonitorSmartphone size={15}/>:value==='link'?<Link2 size={15}/>:<Globe2 size={15}/>} {tr(label)}</button>)}</div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-semibold text-white/75"><span className="mb-1.5 flex items-center gap-1"><Search size={13}/> {tr("Find supplier")}</span><input className={filterClass} aria-label={tr("Search suppliers")} type="search" placeholder={tr("Name or platform")} value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <label className="text-xs font-semibold text-white/75"><span className="mb-1.5 flex items-center gap-1"><MonitorSmartphone size={13}/> {tr("Device")}</span><select className={filterClass} aria-label={tr("Platform")} value={device} onChange={e=>setDevice(e.target.value)}><option value="all">{tr("Any device")}</option>{['Android','iOS','Windows','macOS','Linux'].map(x=><option key={x}>{x}</option>)}</select></label>
        <label className="text-xs font-semibold text-white/75"><span className="mb-1.5 flex items-center gap-1"><ArrowDownUp size={13}/> {tr("Sort by")}</span><select className={filterClass} aria-label={tr("Sort suppliers")} value={sort} onChange={e=>setSort(e.target.value)}><option value="recommended">{tr("Recommended")}</option><option value="monthly">{tr("Lowest monthly wholesale")}</option><option value="startup">{tr("Lowest starting cash")}</option><option value="equivalent">{tr("Lowest advertised equivalent")}</option></select></label>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><label className="inline-flex items-center gap-2 text-sm text-white/80"><input type="checkbox" className="accent-orange-400" checked={unlimited} onChange={e=>setUnlimited(e.target.checked)}/> {tr("Unlimited data only")}</label><span aria-live="polite" className="text-xs text-white/70">{filtered.length} {tr("of")} {listed.length} {tr("providers")}</span><button type="button" onClick={reset} className="text-xs font-semibold text-orange-300 hover:text-white">{tr("Reset filters")}</button></div>
    </section>
    {groups.filter(g=>g.rows.length).map(group=><section key={group.key} className="mb-7">
      <div className="mb-3 flex items-baseline gap-3"><h2 className="text-lg font-bold text-white">{tr(group.label)}</h2><span className="text-xs text-white/60">{group.rows.length}</span></div>
      <p className="mb-3 text-xs leading-5 text-white/65">{tr(group.description)}</p>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{group.rows.map(({supplier:s,brief,meta,monthly,category,offer,platforms,activation})=>{
        const {Icon,badge,border}=stageStyle[category];
        const profit=margin(monthly?.yuan,sellingPrice);
        const links=[...(s.portal?[{label:'Visit supplier',url:s.portal}]:[]),...(brief.links||[])].filter((link,index,list)=>list.findIndex(v=>v.url===link.url)===index);
        return <article key={s.id} className={`min-w-0 rounded-2xl border-2 bg-[#151517] p-4 sm:p-5 ${border}`}>
          <div className="flex items-start gap-3">
            <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/15 bg-white/[0.06] text-orange-200"><Icon size={21}/></span>
            <div className="min-w-0 flex-1"><h3 className="break-words text-base font-bold text-white sm:text-lg">{s.name}</h3><p className="mt-1 text-xs text-white/70">{tr(DELIVERY_LABELS[activation?.method??meta.delivery])} · {tr(FUNDING_LABELS[meta.funding])}</p></div>
            <span className={`max-w-[110px] shrink-0 rounded-full border px-2.5 py-1 text-center text-[10px] font-bold leading-4 ${activation?stageStyle.reply.badge:badge}`}>{activation?tr(activation.label):offer?.badge?tr(offer.badge):(category==='focus'?tr("Priority"):category==='waiting'?tr("Quote pending"):category==='hold'?tr("Hold"):tr("Replied"))}</span>
          </div>
          {activation&&<p className="mt-3 rounded-lg border border-emerald-400/25 bg-emerald-400/[0.07] p-2.5 text-xs leading-5 text-white/85">{tr(activation.note)}</p>}
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat Icon={CircleDollarSign} label={monthly?tr("Monthly wholesale"):tr("Price reference")} value={monthly?yuan(monthly.yuan):meta.equivalent!==undefined?yuan(meta.equivalent):'Unknown'} sub={monthly?monthly.basis:meta.basis??'No comparable quote'}/>
            <Stat Icon={Wallet} label={tr("Starting cash")} value={meta.startup===undefined?'Unknown':yuan(meta.startup)} sub={meta.funding==='retail'?'Retail / affiliate only':meta.startup===0?'Verify eligibility':'Minimum, not monthly cost'}/>
            <Stat Icon={Zap} label={tr("Gross / month")} value={profit?yuan(profit.gross):'—'} sub={profit?`${profit.percent.toFixed(0)}% before fees`:'Wholesale quote required'} tone={profit?profit.gross>=0?'text-emerald-300':'text-red-300':'text-white/75'}/>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5"><span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] font-semibold text-white/80"><Globe2 size={13}/>{tr(DATA_LABELS[meta.data])}</span>{platforms.map(platform=><span key={platform} className="rounded-md border border-white/10 px-2 py-1 text-[11px] text-white/80">{platform}</span>)}</div>
          {offer?.plans?.length ? <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{offer.plans.map(plan=><div key={plan.label} className="rounded-lg bg-white/[0.04] p-2"><p className="text-[11px] text-white/70">{tr(plan.label)}</p><p className="mt-1 text-sm font-bold text-white">{yuan(plan.yuan)}</p><p className="text-[10px] text-white/60">{plan.basis}</p></div>)}</div>:null}
          <div className="mt-4 rounded-lg border border-white/10 bg-black/20 p-3"><p className="text-[11px] font-bold uppercase tracking-wide text-orange-200">{tr("Next step")}</p><p className="mt-1 text-sm leading-5 text-white/90">{locale==='zh-CN'?tr(category==='waiting'?'Await verified offer or trial; do not buy yet.':category==='hold'?'Recheck minimum order, data and device limits before reconsidering.':'Confirm reseller rights, actual price, compatible devices and access delivery before buying.'):brief.next}</p></div>
          <details className="mt-3 rounded-xl border border-white/10 p-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold text-white/85">{tr("Plans, devices, delivery & evidence")}<ChevronDown size={15}/></summary>
            {locale==='zh-CN'&&<p className="mt-2 text-xs text-white/50">{tr("Original supplier research and replies")}</p>}<dl className="mt-3 space-y-3 text-xs leading-5 text-white/80">{[['Next step',brief.next],['Price',brief.wholesale],['Payment requirements',brief.startup],['Devices',brief.devices],['Data',brief.data],['Activation & renewal',brief.fulfillment],['Trial / quality',brief.trial],['Evidence',brief.evidence]].map(([label,value])=><div key={label}><dt className="font-bold text-white">{tr(label)}</dt><dd className="mt-0.5 break-words">{value}</dd></div>)}</dl>
            <div className="mt-3 flex flex-wrap gap-2">{links.slice(1).map(link=><a key={link.url} href={link.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-orange-200 hover:underline">{tr(link.label)}<ExternalLink size={12}/></a>)}</div>
          </details>
          {activation&&<Link href={'/admin/supplier-operations/?supplier='+encodeURIComponent(s.id)} className="mt-3 mr-2 inline-flex items-center gap-2 rounded-lg bg-orange-400 px-3 py-2 text-xs font-bold text-black">{tr("Manage operations")}</Link>}
          {links[0]&&<a href={links[0].url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 rounded-lg border border-orange-400/30 px-3 py-2 text-xs font-bold text-orange-200 hover:bg-orange-400/10">{tr("Visit supplier")} <ExternalLink size={13}/></a>}
        </article>;
      })}</div>
    </section>)}
    {!filtered.length&&<p className="rounded-xl border border-white/10 p-6 text-center text-sm text-white/75">{tr("No suppliers match. Try another device or reset filters.")}</p>}
    <details className="mb-3 rounded-xl border border-white/10 p-4 text-xs leading-5 text-white/65"><summary className="cursor-pointer font-semibold text-white/85">{tr("How prices and safety work")}</summary><p className="mt-2">{SUPPLIER_FX_NOTE} {tr("Private replies use Dec 22 CFETS rates. Prices may exclude tax/payment fees and do not imply legal or commercial eligibility. Never buy, share customer credentials or resell a personal account without authorization. Gross estimate excludes payment fees, refunds, tax, support and unused inventory.")}</p></details>
  </AdminShell>;
}
