import { PLANS, findMatches, validPreferences, type Preferences, type PublicPlan } from './plan-finder';

export type Difference = 'longer'|'connection'|'allowance'|'unconfirmed-allowance'|'budget'|'compatibility';
export type ShopOption = {plan:PublicPlan; differences:Difference[]};
const supportedSetupDevices=['android','ios','windows','mac','linux'];
export function guidedRecommendations(p:Preferences,catalog:readonly PublicPlan[]=PLANS):{available:ShopOption[]; inquiries:ShopOption[]; planned:ShopOption[]} {
 if(!validPreferences(p))return {available:[],inquiries:[],planned:[]};
 const timed=p.duration!=='one-time';
 const target=Number(p.duration);
 const options:ShopOption[]=catalog.filter(plan=>plan.status!=='coming-soon').flatMap(plan=>{
  // Never substitute a shorter term, or an unrelated one-time data model.
  if(timed?(plan.allowance==='one-time'):(plan.allowance!=='one-time'))return [];
  if(timed&&Number.isFinite(target)&&(!plan.days||plan.days<target))return [];
  if(plan.platforms&&!plan.platforms.includes(p.device))return [];
  if(plan.connection==='link'&&!plan.platforms&&!supportedSetupDevices.includes(p.device))return [];
  if(plan.devices!==undefined&&plan.devices<p.devices)return [];
  if(plan.status==='inquiry'&&p.device!=='android')return [];
  const differences:Difference[]=[];
  if(timed&&Number.isFinite(target)&&plan.days!>target)differences.push('longer');
  if(p.connection!=='either'&&plan.connection!==p.connection)differences.push('connection');
  if(p.allowance!=='either'&&plan.allowance!==p.allowance)differences.push(plan.allowance==='unconfirmed'?'unconfirmed-allowance':'allowance');
  if(p.budget!==undefined&&(plan.priceCny===undefined||plan.priceCny>p.budget))differences.push('budget');
  if(!plan.platforms||!plan.devices||plan.status==='inquiry')differences.push('compatibility');
  return [{plan,differences}];
 });
 const weight=(o:ShopOption)=>o.differences.reduce((n,d)=>n+({compatibility:0,longer:1,connection:4,allowance:6,'unconfirmed-allowance':6,budget:20}[d]),0);
 const sort=(a:ShopOption,b:ShopOption)=>weight(a)-weight(b)||(a.plan.days??Infinity)-(b.plan.days??Infinity)||(a.plan.priceCny??Infinity)-(b.plan.priceCny??Infinity);
 const available=options.filter(o=>o.plan.status==='manual').sort(sort);
 const matching=available.filter(o=>!o.differences.includes('budget'));
 // If every choice is above budget, show only nearest as an explicitly over-budget alternative.
 const ready=matching.length?matching:available.slice(0,1);
 const inquiries=options.filter(o=>o.plan.status==='inquiry'&&!o.differences.includes('connection')&&!o.differences.includes('budget')).sort(sort);
 const planned=findMatches(p,catalog).filter(m=>m.plan.status==='coming-soon').map(m=>({plan:m.plan,differences:[] as Difference[]}));
 return {available:ready,inquiries,planned};
}

// Keep every current option discoverable. The first available match and an
// applicable app inquiry are adjacent, rather than burying the app under a
// dropdown or making the inquiry appear to be a confirmed subscription.
export function compareCurrentOptions(result:ReturnType<typeof guidedRecommendations>):ShopOption[] {
 const [first,...rest]=result.available;
 return first?[first,...result.inquiries,...rest]:result.inquiries;
}
