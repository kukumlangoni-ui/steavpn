'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight, CheckCircle2, Clock3, Database, Globe2, Infinity as InfinityIcon, Link2, MonitorSmartphone, ShieldCheck, Smartphone, Wallet, Zap } from 'lucide-react';
import PlanFinder from '@/components/plan-finder/PlanFinder';
import { COPY, allowanceLabels, connectionLabels, deviceLabels, durationLabels, groupLabels, type L } from '@/components/plan-finder/copy';
import { PLANS, GROUPS, checkoutProduct, findMatches, getCountryName, validPreferences, type PlanGroup, type Preferences, type PublicPlan } from '@/lib/plan-finder';
import { useTranslation } from '@/lib/i18n/I18nProvider';
type Currency='CNY'|'USD'|'AED'|'TZS';
const currencies:Currency[]=['CNY','USD','AED','TZS'];
const rates:Record<Currency,number>={CNY:1,USD:0.14,AED:0.517,TZS:355};
function money(v:number,c:Currency){const x=v*rates[c];return c==='CNY'?'¥'+x.toFixed(2):c==='USD'?'$'+x.toFixed(2):c==='AED'?x.toFixed(2)+' AED':'TSh '+Math.round(x).toString().replace(/\B(?=(\d{3})+(?!\d))/g,',');}
const CLIENT_GUIDE:Partial<Record<Preferences['device'],{name:string;slug:string}>>={android:{name:'FlClash',slug:'android'},ios:{name:'Clash Lite',slug:'ios'},windows:{name:'Clash Verge Rev',slug:'windows'},mac:{name:'Clash Verge Rev',slug:'macos'},linux:{name:'Clash Verge Rev',slug:'linux'}};

function dataLabel(plan:PublicPlan,locale:L){const t=COPY[locale];return plan.allowance==='unlimited'?t.unlimited:plan.dataGb?String(plan.dataGb).replace(/\B(?=(\d{3})+(?!\d))/g,',')+' '+(plan.dataPeriod==='monthly'?t.monthlyData:t.totalData):t.oneTime;}
export default function PricingPlans(){
 const {locale}=useTranslation(),t=COPY[locale];
 const [prefs,setPrefs]=useState<Preferences|null>(null);
 const [edit,setEdit]=useState(false);
 const [category,setCategory]=useState<PlanGroup|'all'>('all');
 const [currency,setCurrency]=useState<Currency>('CNY');
 const [paying,setPaying]=useState<string|null>(null);
 const [error,setError]=useState('');
 const [confirm,setConfirm]=useState<PublicPlan|null>(null);
 const [preview,setPreview]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{setPreview(window.location.hostname.endsWith('.workers.dev'));},[]);
 useEffect(()=>{if(confirm&&dialog.current&&!dialog.current.open)dialog.current.showModal();},[confirm]);
 function closeDialog(){dialog.current?.close();setConfirm(null);}
 useEffect(()=>{try{if(new URL(window.location.href).searchParams.get('match')==='1'){const raw=sessionStorage.getItem('stea-plan-finder');if(raw){const saved:unknown=JSON.parse(raw);if(validPreferences(saved))setPrefs(saved);}}}catch{}},[]);
 function apply(p:Preferences){setPrefs(p);setEdit(false);setCategory('all');try{sessionStorage.setItem('stea-plan-finder',JSON.stringify(p));}catch{};}
 function clear(){setPrefs(null);setEdit(false);setCategory('all');try{sessionStorage.removeItem('stea-plan-finder');}catch{};}
 async function checkout(plan:PublicPlan){
   const productId=checkoutProduct(plan);if(!productId||paying||preview)return;
   setError('');setPaying(plan.id);
   try{
    const me=await fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store'});
    if(me.status===401){window.location.href='/login/?next='+encodeURIComponent('/pricing/')+'&notice=purchase';return;}
    if(!me.ok)throw Error(t.checkoutError);
    const response=await fetch('/api/create-checkout',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({productId})});
    const data=await response.json().catch(()=>null);
    if(response.status===401&&data?.login_required){window.location.href='/login/?next='+encodeURIComponent('/pricing/')+'&notice=purchase';return;}
    if(!response.ok||!data?.checkout_url)throw Error(t.checkoutError);
    window.location.href=data.checkout_url;
   }catch(e){setError(e instanceof Error&&e.message?e.message:t.checkoutError);setPaying(null);}
 }
 const matching=prefs?findMatches(prefs).map(m=>m.plan):null;
 const client=prefs&&prefs.connection!=='app'?CLIENT_GUIDE[prefs.device]:undefined;
 const visible=(matching??PLANS).filter(p=>category==='all'||p.group===category);
 const groups=[{status:'manual',title:t.currentPlans},{status:'coming-soon',title:t.futurePlans}] as const;
 const props={currency,locale};
 return <div className="min-h-screen bg-[#090b12] text-white">
  <section className="relative isolate border-b border-white/10"><div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_65%_10%,rgba(232,138,30,.13),transparent_55%)]"/><div className="relative mx-auto max-w-7xl px-4 py-10 sm:px-7 sm:py-14">
   <div className="flex flex-wrap items-start justify-between gap-5"><div className="max-w-3xl"><span className="inline-flex items-center gap-2 rounded-full border border-orange-400/25 bg-orange-400/10 px-3 py-1.5 text-xs font-bold text-orange-200"><ShieldCheck size={14}/>{t.kicker}</span><h1 className={`mt-4 font-black leading-[1.02] tracking-[-.045em] text-white ${prefs&&!edit?'text-3xl sm:text-4xl':'text-[clamp(2.4rem,6vw,4.8rem)]'}`}>{t.plansTitle}</h1>{(!prefs||edit)&&<p className="mt-4 max-w-2xl text-sm leading-6 text-white/70 sm:text-base">{t.plansDesc}</p>}</div><div className="w-full rounded-xl border border-white/10 bg-[#131620] p-3 sm:w-auto"><label htmlFor="display-currency" className="block text-xs font-bold text-white/75">{t.currency}</label><select id="display-currency" className="mt-2 w-full rounded-lg border border-white/15 bg-[#151822] px-3 py-2 text-sm text-white" value={currency} onChange={e=>setCurrency(e.target.value as Currency)}>{currencies.map(c=><option key={c}>{c}</option>)}</select><p className="mt-2 max-w-[180px] text-[10px] leading-4 text-white/60">{t.currencyNote}</p></div></div>
   {prefs&&!edit?<div className="mt-7 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-400/30 bg-orange-400/[0.055] px-4 py-4 sm:px-6"><div><p className="text-sm font-bold text-orange-200">{t.matchTitle}</p><p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs leading-5 text-white/80"><Globe2 size={14}/>{getCountryName(prefs.country,locale)} · {deviceLabels[prefs.device][locale]} · {prefs.devices} {locale==='zh-CN'?'台设备':'devices'} · {connectionLabels[prefs.connection][locale]} · {allowanceLabels[prefs.allowance][locale]} · {durationLabels[prefs.duration][locale]}{prefs.budget?' · '+money(prefs.budget,currency):''}</p><p className="mt-2 text-xs leading-5 text-white/65">{t.countryNote}</p>{client&&<Link href={`/guide/${client.slug}/`} className="mt-3 flex w-fit items-center gap-2 rounded-lg border border-white/15 bg-white/[.04] px-2.5 py-2 text-xs text-white/85"><Image src={`/clients/${client.slug}.webp`} width={24} height={24} alt="" className="rounded-md"/><span>{locale==='en'?'Client guide example: ':'客户端指南示例：'}<strong>{client.name}</strong><span className="block text-[10px] text-white/65">{locale==='en'?'Confirm compatibility before use':'使用前请确认兼容性'}</span></span><ArrowRight size={14}/></Link>}</div><div className="flex flex-wrap gap-2"><button type="button" onClick={()=>setEdit(true)} className="rounded-xl border border-orange-400/30 px-3 py-2 text-xs font-bold text-orange-200">{t.edit}</button><button type="button" onClick={clear} className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold text-white/80">{t.browseAll}</button></div></div>:<div className="mt-7 grid items-center gap-6 lg:grid-cols-[.85fr_1fr]"><div className="rounded-2xl border border-white/10 bg-[#11141c] p-5 sm:p-6"><div className="flex items-center gap-2 text-orange-200"><Zap size={20}/><h2 className="text-lg font-bold text-white">{t.finder}</h2></div><p className="mt-3 text-sm leading-6 text-white/75">{t.matchDesc}</p><div className="mt-4 grid gap-2 text-xs text-white/75"><p className="flex items-center gap-2"><MonitorSmartphone size={17} className="text-orange-300"/>{t.allDevices}</p><p className="flex items-center gap-2"><Wallet size={17} className="text-orange-300"/>{t.noHidden}</p><p className="flex items-center gap-2"><Clock3 size={17} className="text-orange-300"/>{t.dataNote}</p></div><a href="#plans" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-orange-200 hover:text-white">{t.browseAll}<ArrowRight size={15}/></a></div><PlanFinder locale={locale} initial={prefs??undefined} onComplete={apply}/></div>}
  </div></section>
  <section id="plans" className="scroll-mt-24 mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-7">
    <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-lg font-bold text-white sm:text-xl">{prefs?t.matchTitle:t.explore}</h2><p aria-live="polite" className="text-xs font-semibold text-white/65">{visible.length} {visible.length===1&&locale==='en'?'plan':t.plans}</p></div>
    {preview&&<p role="status" className="mt-4 rounded-xl border border-orange-400/25 bg-orange-400/10 p-3 text-xs font-bold text-orange-200">{locale==='en'?'Preview only: checkout and live account changes disabled.':'仅供预览：已禁用支付与正式账户变更。'}</p>}
    {(!prefs||visible.length>1||category!=='all')&&<div aria-label={t.allGroups} className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={()=>setCategory('all')} aria-pressed={category==='all'} className={`rounded-full border px-3 py-2 text-xs font-bold ${category==='all'?'border-orange-400 bg-orange-400 text-black':'border-white/15 text-white/80'}`}>{t.all}</button>{GROUPS.map(g=><button type="button" key={g} onClick={()=>setCategory(g)} aria-pressed={category===g} className={`rounded-full border px-3 py-2 text-xs font-semibold ${category===g?'border-orange-400 bg-orange-400 text-black':'border-white/15 text-white/80 hover:border-white/40'}`}>{groupLabels[g][locale]}</button>)}</div>}
    {error&&<p role="alert" className="mt-4 rounded-lg border border-red-400/40 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
    {visible.length===0&&<div role="status" className="mt-6 rounded-2xl border border-white/10 bg-[#141721] p-6"><h3 className="text-lg font-bold text-white">{t.noMatch}</h3><p className="mt-2 text-sm leading-6 text-white/70">{t.noMatchBody}</p><div className="mt-4 flex flex-wrap gap-3"><button type="button" onClick={()=>{setCategory('all');if(prefs)setEdit(true);document.getElementById('plan-finder')?.scrollIntoView({behavior:'auto'});}} className="rounded-xl bg-orange-400 px-4 py-2 text-sm font-bold text-black">{t.edit}</button><Link href="/support/" className="rounded-xl border border-white/15 px-4 py-2 text-sm text-white/85">{t.support}</Link></div></div>}
    {groups.map(g=>{const plans=visible.filter(p=>p.status===g.status);if(!plans.length)return null;return <section key={g.status} className="mt-8"><div className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${g.status==='manual'?'bg-emerald-400':'bg-orange-300'}`}/><h2 className="text-xl font-bold text-white">{g.title}</h2></div><p className="mt-2 text-xs leading-5 text-white/65">{g.status==='manual'?t.currentNote:t.futureBody}</p><div className={`mt-4 grid gap-4 ${plans.length===1?'max-w-lg':'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'}`}>{plans.map(plan=><PlanCard key={plan.id} plan={plan} {...props} paying={paying===plan.id} onSelect={()=>{if(!preview)setConfirm(plan);}} preview={preview}/>)}</div></section>;})}
    <div className="mt-9 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#11141c] p-5"><div><h2 className="font-bold text-white">{t.help}</h2><p className="mt-2 max-w-xl text-xs leading-5 text-white/70">{t.helpText}</p></div><Link href="/support/" className="rounded-xl border border-orange-400/30 px-4 py-2 text-sm font-semibold text-orange-200">{t.support}</Link></div>
  </section>
  {confirm&&<dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!paying)closeDialog();}} onClick={e=>{if(e.target===dialog.current&&!paying)closeDialog();}} aria-labelledby="checkout-confirm-title" className="w-[calc(100%-2rem)] max-w-md rounded-2xl border border-white/20 bg-[#151822] p-6 text-white backdrop:bg-black/70"><h2 id="checkout-confirm-title" className="text-xl font-bold text-white">{locale==='en'?confirm.title:confirm.zhTitle}</h2><p className="mt-3 text-sm leading-6 text-white/75">{t.confirmCheck}</p>{confirm.group==='one-time'&&<p className="mt-2 text-xs leading-5 text-orange-200">{t.dataSaverNote}</p>}<p className="mt-4 text-2xl font-bold">{money(confirm.priceCny??0,currency)}</p>{error&&<p role="alert" className="mt-2 text-sm text-red-200">{error}</p>}<div className="mt-5 flex flex-wrap gap-2"><Link href="/support/" className="rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold text-white">{t.check}</Link><button type="button" disabled={!!paying} onClick={()=>checkout(confirm)} className="flex-1 rounded-xl bg-orange-400 px-4 py-3 text-sm font-bold text-black disabled:opacity-50">{paying?t.loading:t.buy}</button></div><button type="button" disabled={!!paying} onClick={closeDialog} className="mt-4 text-sm text-white/75">{t.back}</button></dialog>}
 </div>;
}
function PlanCard({plan,locale,currency,paying,onSelect,preview}:{plan:PublicPlan;locale:L;currency:Currency;paying:boolean;onSelect:()=>void;preview:boolean}){
 const t=COPY[locale];const coming=plan.status==='coming-soon';const Icon=plan.connection==='app'?Smartphone:plan.allowance==='unlimited'?InfinityIcon:plan.allowance==='one-time'?Wallet:Link2;
 return <article data-plan={plan.id} className={`min-w-0 flex flex-col rounded-2xl border bg-[#141720] p-4 shadow-[0_16px_50px_-42px_rgba(0,0,0,.8)] sm:p-5 ${coming?'border-orange-400/20':'border-white/15'}`}>
  <div className="flex items-start justify-between gap-2"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-orange-400/20 bg-orange-400/10 text-orange-200"><Icon size={21}/></span><span className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${coming?'border-orange-300/25 text-orange-200':'border-emerald-300/20 text-emerald-200'}`}>{coming?t.coming:t.manual}</span></div>
  <h3 className="mt-4 min-h-[40px] text-base font-bold leading-5 text-white">{locale==='en'?plan.title:plan.zhTitle}</h3>
  <div className="mt-2 border-b border-white/10 pb-4"><p className="text-[10px] font-bold uppercase tracking-wide text-white/65">{coming?t.target:t.price}</p><p className="mt-1 text-[27px] font-extrabold tracking-tight text-white">{plan.priceCny!==undefined?money(plan.priceCny,currency):t.unknownPrice}</p>{plan.days&&<p className="mt-1 text-xs text-white/65">{plan.days} {t.day}</p>}</div>
  <div className="my-4 space-y-2.5 text-xs text-white/80"><p className="flex items-center gap-2"><Database size={15} className="shrink-0 text-orange-300"/>{dataLabel(plan,locale)}</p><p className="flex items-center gap-2"><MonitorSmartphone size={15} className="shrink-0 text-orange-300"/>{plan.devices?plan.devices+' '+(locale==='en'?'devices':'台设备'):t.deviceLimit}</p><p className="flex items-center gap-2"><CheckCircle2 size={15} className="shrink-0 text-orange-300"/>{plan.connection==='app'?t.appLink:plan.connection==='link'?t.subLink:t.unknownLink}</p></div>
  {plan.platforms&&<div className="mb-4 flex flex-wrap gap-1.5">{plan.platforms.map(d=><span key={d} className="rounded-md border border-white/10 px-1.5 py-1 text-[10px] text-white/75">{deviceLabels[d][locale]}</span>)}</div>}
  <p className="mb-4 text-[11px] leading-5 text-white/60">{coming?t.proposed:plan.group==='one-time'?t.dataSaverNote:t.currentNote}</p>
  <div className="mt-auto">{coming?<span className="block rounded-xl border border-white/10 bg-white/[0.035] px-3 py-3 text-center text-xs font-semibold text-white/60">{t.noCheckout}</span>:<button type="button" disabled={paying||preview} onClick={onSelect} className="w-full rounded-xl bg-orange-400 px-3 py-3 text-center text-xs font-extrabold text-black hover:bg-orange-300 disabled:opacity-50">{preview?(locale==='en'?'Preview only':'仅供预览'):t.buy}</button>}</div>
 </article>;
}
