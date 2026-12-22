import type { SupplierBrief, Focus } from '../vpn-supplier-briefs';
import type { Comparison } from '../vpn-supplier-filters';

export type SupplierStage = 'focus' | 'reply' | 'waiting' | 'hold';
export type Offer = {
  stage?: SupplierStage;
  badge?: string;
  brief?: Partial<Omit<SupplierBrief, 'links'>>;
  comparison?: Partial<Comparison>;
  monthly?: { yuan: number; basis: string };
  platforms?: string[];
  plans?: { label: string; yuan: number; basis: string }[];
};
export type SupplierOffers = Record<string, Offer>;
export const stages: Record<SupplierStage, { label: string; description: string }> = {
  focus: {label:'Start here',description:'Free tests, current providers and low-cash opportunities.'},
  reply: {label:'Reply received',description:'Supplier has responded. Review the quoted terms.'},
  waiting: {label:'Waiting / research',description:'No confirmed commercial offer yet.'},
  hold: {label:'On hold',description:'Costs, restrictions or data limits do not fit right now.'},
};
const priority = ['vpn07','enova','resellvpn','climax','sanmao','artemida','sonnet'];
const received = ['worldvpn','vpnresellers','vpnhood','lumsub'];
export function defaultStage(id: string, focus: Focus): SupplierStage {
  if(priority.includes(id)) return 'focus';
  if(focus==='hold') return 'hold';
  if(received.includes(id)) return 'reply';
  return 'waiting';
}
export function rankSupplier(id:string, stage:SupplierStage) {
  const n=priority.indexOf(id);
  return (['focus','reply','waiting','hold'].indexOf(stage)*1000)+(n<0?100:n);
}
export function margin(cost:number|undefined, selling:number) {
  if(cost===undefined||!Number.isFinite(cost)||cost<0||!Number.isFinite(selling)||selling<=0)return null;
  return {gross:selling-cost,percent:(selling-cost)/selling*100};
}
// Only copy validated, known fields from server data. No HTML or credential fields.
export function parseSupplierOffers(input:unknown):SupplierOffers {
  if(!input || typeof input!=='object'||Array.isArray(input))return {};
  const out:SupplierOffers=Object.create(null);
  const string=(v:unknown)=>typeof v==='string'&&v.length<=3000?v:undefined;
  const money=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:undefined;
  for(const [id,value] of Object.entries(input)){
    if(!/^[a-z0-9-]{1,40}$/.test(id)||!value||typeof value!=='object'||Array.isArray(value))continue;
    const v=value as Record<string,unknown>; const item:Offer={};
    if(typeof v.stage==='string'&&Object.prototype.hasOwnProperty.call(stages,v.stage))item.stage=v.stage as SupplierStage;
    const badge=string(v.badge); if(badge)item.badge=badge;
    if(v.brief&&typeof v.brief==='object'){
      const b=v.brief as Record<string,unknown>;
      const clean:Offer['brief']={};
      for(const key of ['wholesale','startup','devices','data','fulfillment','trial','next','evidence'] as const){const x=string(b[key]);if(x)clean[key]=x;}
      item.brief=clean;
    }
    if(v.comparison&&typeof v.comparison==='object'){
      const c=v.comparison as Record<string,unknown>;const clean:Offer['comparison']={};
      if(['app','link','both','unknown'].includes(String(c.delivery)))clean.delivery=c.delivery as Comparison['delivery'];
      if(['after-sale','one-account','wallet','bulk','provider-checkout','retail','metered','unknown'].includes(String(c.funding)))clean.funding=c.funding as Comparison['funding'];
      if(['unlimited','capped','unknown'].includes(String(c.data)))clean.data=c.data as Comparison['data'];
      for(const k of ['startup','equivalent'] as const){const x=money(c[k]);if(x!==undefined)clean[k]=x;}
      const basis=string(c.basis);if(basis)clean.basis=basis;item.comparison=clean;
    }
    if(v.monthly&&typeof v.monthly==='object'){const m=v.monthly as Record<string,unknown>;const y=money(m.yuan),b=string(m.basis);if(y!==undefined&&b)item.monthly={yuan:y,basis:b};}
    if(Array.isArray(v.platforms))item.platforms=v.platforms.map(string).filter((x):x is string=>!!x).slice(0,12);
    if(Array.isArray(v.plans))item.plans=v.plans.flatMap(p=>{if(!p||typeof p!=='object')return [];const y=money(p.yuan),label=string(p.label),basis=string(p.basis);return y!==undefined&&label&&basis?[{label,yuan:y,basis}]:[];}).slice(0,8);
    out[id]=item;
  }
  return out;
}
