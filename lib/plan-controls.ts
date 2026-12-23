import { PLANS, type PublicPlan } from './plan-finder';
export type PaymentMode = 'legacy'|'contact'|'card'|'both'|'paused';
export type EditableMode = Exclude<PaymentMode,'legacy'>;
export type PlanControl = {planId:string;amountMinor:number;mode:PaymentMode;revision:number};
export const modes:readonly EditableMode[]=['contact','card','both','paused'];
export const liveBasePlans=PLANS.filter(p=>p.status==='manual'&&p.productId&&typeof p.priceCny==='number');
export const baseControl=(p:PublicPlan):PlanControl=>({planId:p.id,amountMinor:Math.round(p.priceCny!*100),mode:'legacy',revision:0});
export const defaultPlanControls=()=>liveBasePlans.map(baseControl);
export function validEdit(v:unknown):v is {amountMinor:number;mode:EditableMode;revision:number} {
 if(!v||typeof v!=='object')return false;
 const x=v as {amountMinor:number;mode:EditableMode;revision:number};
 return Number.isSafeInteger(x.amountMinor)&&x.amountMinor>=1&&x.amountMinor<=10000000&&modes.includes(x.mode)&&Number.isSafeInteger(x.revision)&&x.revision>=0&&(!['card','both'].includes(x.mode)||x.amountMinor>=500);
}
export const hasCard=(m:PaymentMode)=>m==='legacy'||m==='card'||m==='both';
export const hasContact=(m:PaymentMode)=>m==='legacy'||m==='contact'||m==='both';
export function buildCatalog(controls:readonly PlanControl[]):PublicPlan[] {
 const map=new Map(controls.map(c=>[c.planId,c]));
 return PLANS.flatMap(p=>{if(p.status!=='manual')return [p];const c=map.get(p.id);return !c||c.mode==='paused'?[]:[{...p,priceCny:c.amountMinor/100}];});
}
