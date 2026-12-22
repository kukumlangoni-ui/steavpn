'use client';
import { useId, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CircleDollarSign, Database, Globe2, Infinity as InfinityIcon, Link2, Monitor, Laptop, Smartphone, TabletSmartphone, Tv, Wifi, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ALLOWANCES, CONNECTIONS, COUNTRIES, DEVICES, DURATIONS, getCountryName, validPreferences, type Preferences, type Device, type Connection, type Allowance, type Duration } from '@/lib/plan-finder';
import { allowanceLabels, connectionLabels, COPY, deviceLabels, durationLabels, type L } from './copy';

type State={country:string;device:Device|'';devices:string;connection:Connection|'';allowance:Allowance|'';duration:Duration|'';budget:string};
const empty:State={country:'',device:'',devices:'',connection:'',allowance:'',duration:'',budget:''};
const icons:Record<Device,LucideIcon>={android:Smartphone,ios:TabletSmartphone,windows:Monitor,mac:Laptop,linux:Monitor,tv:Tv,other:Wifi};
const connectionIcons:Record<Connection,LucideIcon>={app:Smartphone,link:Link2,either:Check};
const dataIcons:Record<Allowance,LucideIcon>={capped:Database,unlimited:InfinityIcon,'one-time':CircleDollarSign,either:Zap};
const field='w-full min-w-0 rounded-xl border border-white/15 bg-[#151822] px-3 py-3 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-orange-400/70';
function Choice({value,label,active,onClick,Icon}:{value:string;label:string;active:boolean;onClick:(value:string)=>void;Icon?:LucideIcon}){
 return <button type="button" aria-pressed={active} onClick={()=>onClick(value)} className={`flex min-h-[48px] min-w-0 items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-300 ${active?'border-orange-400 bg-orange-400/15 text-orange-100':'border-white/10 bg-white/[0.035] text-white/80 hover:border-white/30'}`}>{Icon&&<Icon size={17} className="shrink-0" aria-hidden/>}<span className="min-w-0 break-words">{label}</span>{active&&<Check size={13} className="ml-auto shrink-0" aria-hidden/>}</button>;
}
export default function PlanFinder({locale,initial,onComplete}:{locale:L;initial?:Preferences;onComplete:(p:Preferences)=>void}){
 const t=COPY[locale], uid=useId();
 const [step,setStep]=useState(0);
 const [state,setState]=useState<State>(initial?{...initial,devices:String(initial.devices),budget:initial.budget===undefined?'':String(initial.budget)}:empty);
 const set=<K extends keyof State>(key:K,value:State[K])=>setState(s=>({...s,[key]:value}));
 const preferences={...state,devices:Number(state.devices),budget:state.budget.trim()===''?undefined:Number(state.budget)};
 const valid=step===0?!!(state.country&&state.device&&state.devices):step===1?!!(state.connection&&state.allowance):validPreferences(preferences);
 const steps=[t.where,t.how,t.when];
 return <section id="plan-finder" aria-label={t.finder} className="relative min-w-0 rounded-[26px] border border-white/15 bg-[#10121a]/95 p-4 shadow-[0_30px_90px_-50px_rgba(232,138,30,.55)] sm:p-6">
   <div className="flex items-start justify-between gap-3"><div><p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-orange-300"><Globe2 size={14}/>{t.finder}</p><h2 className="mt-2 text-xl font-extrabold leading-snug text-white sm:text-2xl">{steps[step]}</h2><p className="mt-1 text-xs leading-5 text-white/65">{t.finderSub}</p></div><span className="shrink-0 whitespace-nowrap rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-white/75">{t.step} {step+1} {t.of} 3</span></div>
   <div className="my-4 flex gap-1.5" aria-hidden>{[0,1,2].map(i=><span key={i} className={`h-1 flex-1 rounded-full ${i<=step?'bg-orange-400':'bg-white/10'}`}/>)}</div>
   <div className="min-h-[226px]">
   {step===0&&<div className="space-y-4">
     <label htmlFor={uid+'country'} className="block text-xs font-semibold text-white/80">{t.country}</label><select id={uid+'country'} className={field} value={state.country} onChange={e=>set('country',e.target.value)}><option value="">{t.countryPrompt}</option>{COUNTRIES.map(c=><option key={c} value={c}>{getCountryName(c,locale)}</option>)}</select>
     <fieldset><legend className="mb-2 text-xs font-semibold text-white/80">{t.device}</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{DEVICES.map(d=><Choice key={d} value={d} label={deviceLabels[d][locale]} active={state.device===d} onClick={()=>set('device',d)} Icon={icons[d]}/>)}</div></fieldset>
     <label htmlFor={uid+'count'} className="block text-xs font-semibold text-white/80">{t.deviceCount}</label><select id={uid+'count'} value={state.devices} onChange={e=>set('devices',e.target.value)} className={field}><option value="">{t.deviceCountPrompt}</option>{Array.from({length:10},(_,i)=>i+1).map(n=><option value={n} key={n}>{n}</option>)}<option value="11">11+</option></select>
   </div>}
   {step===1&&<div className="space-y-5"><fieldset><legend className="mb-2 text-xs font-semibold text-white/80">{t.connection}</legend><div className="grid gap-2 sm:grid-cols-3">{CONNECTIONS.map(x=><Choice key={x} value={x} active={state.connection===x} onClick={()=>set('connection',x)} label={connectionLabels[x][locale]} Icon={connectionIcons[x]}/>)}</div></fieldset><fieldset><legend className="mb-2 text-xs font-semibold text-white/80">{t.allowance}</legend><div className="grid grid-cols-2 gap-2">{ALLOWANCES.map(x=><Choice key={x} value={x} active={state.allowance===x} onClick={()=>set('allowance',x)} label={allowanceLabels[x][locale]} Icon={dataIcons[x]}/>)}</div></fieldset></div>}
   {step===2&&<div className="space-y-5"><fieldset><legend className="mb-2 text-xs font-semibold text-white/80">{t.duration}</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{DURATIONS.map(x=><Choice key={x} value={x} active={state.duration===x} onClick={()=>set('duration',x)} label={durationLabels[x][locale]}/>)}</div></fieldset><label className="block text-xs font-semibold text-white/80" htmlFor={uid+'budget'}>{t.budget}<input className={`${field} mt-2`} id={uid+'budget'} inputMode="decimal" type="number" min="0.01" max="100000" step="0.01" value={state.budget} placeholder={t.budgetPlaceholder} onChange={e=>set('budget',e.target.value)}/></label></div>}
   </div>
   <div className="mt-5 flex items-center gap-2">{step>0&&<button type="button" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-semibold text-white/85 hover:bg-white/10" onClick={()=>setStep(step-1)}><ArrowLeft size={16}/>{t.back}</button>}<button type="button" disabled={!valid} onClick={()=>{if(step<2)setStep(step+1);else if(validPreferences(preferences))onComplete(preferences);}} className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#f5a641] px-4 py-3 text-sm font-extrabold text-[#16100a] shadow-[0_12px_30px_-16px_#f5a641] transition hover:bg-[#ffbd70] disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/45 disabled:shadow-none">{step===2?t.show:t.next}<ArrowRight size={16}/></button></div>
   <p className="mt-3 text-center text-[11px] leading-5 text-white/60">{t.privacy}</p>
 </section>;
}
