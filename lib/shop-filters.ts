import { DURATIONS, PLANS, type Allowance, type Duration, type Preferences, type PublicPlan, type Device, type Connection } from './plan-finder';
import { guidedRecommendations, type ShopOption } from './guided-shop';

export type DataFilter='any'|'capped'|'unlimited'|'one-time'|`monthly:${number}`|`total:${number}`;
export type ShopFilters={duration:Duration;data:DataFilter;maxPrice:number|null};
export const DATA_VALUES:readonly DataFilter[]=['any','capped','unlimited','one-time',...Array.from(new Set(PLANS.flatMap(p=>p.dataGb&&p.dataPeriod?[`${p.dataPeriod}:${p.dataGb}` as DataFilter]:[]))).sort((a,b)=>{const [ap,av]=a.split(':'),[bp,bv]=b.split(':');return ap.localeCompare(bp)||Number(av)-Number(bv);})];
export const PRICE_VALUES=[10,20,30,50,100,200];
export function initialShopFilters(p:Preferences):ShopFilters {
 return {duration:p.duration,data:p.allowance==='either'?'any':p.allowance,maxPrice:p.budget??null};
}
export function validShopFilters(filter:unknown):filter is ShopFilters {
 if(!filter||typeof filter!=='object')return false;
 const f=filter as ShopFilters;
 return DURATIONS.includes(f.duration)&&DATA_VALUES.includes(f.data)&&(f.maxPrice===null||(Number.isFinite(f.maxPrice)&&f.maxPrice>0&&f.maxPrice<=100000));
}
export function matchesFilters(p:PublicPlan,f:ShopFilters):boolean {
 if(f.duration==='one-time'){if(p.allowance!=='one-time')return false;}
 else if(f.duration!=='flexible'&&p.days!==Number(f.duration))return false;
 if(f.data==='capped'&&p.allowance!=='capped')return false;
 if(f.data==='unlimited'&&p.allowance!=='unlimited')return false;
 if(f.data==='one-time'&&p.allowance!=='one-time')return false;
 if(f.data.includes(':')) {const [period,gb]=f.data.split(':');if(p.dataPeriod!==period||p.dataGb!==Number(gb))return false;}
 return f.maxPrice===null||(p.priceCny!==undefined&&p.priceCny<=f.maxPrice);
}
export function filterShopOptions(p:Preferences,f:ShopFilters,catalog:readonly PublicPlan[]=PLANS):ReturnType<typeof guidedRecommendations> {
 const allowance:Allowance=f.data==='any'?'either':f.data==='unlimited'?'unlimited':f.data==='one-time'||f.data.startsWith('total:')?'one-time':'capped';
 // Build compatible candidates without a budget fallback, then apply strict
 // equal terms and exact data values. The filters cannot silently broaden.
 const result=guidedRecommendations({...p,duration:f.duration,allowance,budget:undefined},catalog);
 // 'Any duration' is an explicit invitation to include one-time offers too.
 const oneTime=f.duration==='flexible'&&(f.data==='any'||allowance==='one-time')?guidedRecommendations({...p,duration:'one-time',allowance:'one-time',budget:undefined},catalog):{available:[],inquiries:[],planned:[]};
 const filter=(options:ShopOption[])=>{const seen=new Set<string>();return options.filter(({plan})=>{if(seen.has(plan.id)||!matchesFilters(plan,f))return false;seen.add(plan.id);return true;});};
 const inquiryCandidates=[...result.inquiries,...oneTime.inquiries];
 const inquiries=filter(inquiryCandidates);
 // Unknown allowance is never an exact data match or orderable. Keep a
 // separate confirmation-only alternative if that is the only filter
 // preventing an otherwise compatible, exact-term Android app inquiry.
 for(const option of inquiryCandidates){
  const plan=option.plan;
  if(plan.id!=='android-app-monthly'||plan.status!=='inquiry'||plan.allowance!=='unconfirmed'||p.device!=='android'||(p.connection!=='app'&&p.connection!=='either'))continue;
  if(f.duration!==String(plan.days)||!(f.data==='unlimited'||f.data==='capped'||f.data.startsWith('monthly:')))continue;
  if(!option.differences.includes('unconfirmed-allowance')||option.differences.some(d=>d==='longer'||d==='connection'||d==='budget'))continue;
  if(!matchesFilters(plan,{...f,data:'any'})||inquiries.some(o=>o.plan.id===plan.id))continue;
  inquiries.push(option);
 }
 return {available:filter([...result.available,...oneTime.available]),inquiries,planned:filter([...result.planned,...oneTime.planned])};
}

// Catalog browsing deliberately does not invent a country, device or user profile.
export const initialBrowseFilters=():ShopFilters=>({duration:'flexible',data:'any',maxPrice:null});
export function browseShopOptions(f:ShopFilters,device:Device|'any'='any',connection:Connection='either',catalog:readonly PublicPlan[]=PLANS):ReturnType<typeof guidedRecommendations>{
 const supportedSetupDevices:Device[]=['android','ios','windows','mac','linux'];
 const opts:ShopOption[]=catalog.filter(p=>matchesFilters(p,f)&&(connection==='either'||p.connection===connection)&&(device==='any'||(p.platforms?p.platforms.includes(device):p.connection==='link'&&supportedSetupDevices.includes(device)))).map(plan=>({plan,differences:[]}));
 const price=(a:ShopOption,b:ShopOption)=>(a.plan.priceCny??Infinity)-(b.plan.priceCny??Infinity)||(a.plan.days??Infinity)-(b.plan.days??Infinity);
 return {available:opts.filter(o=>o.plan.status==='manual').sort(price),inquiries:opts.filter(o=>o.plan.status==='inquiry'),planned:opts.filter(o=>o.plan.status==='coming-soon')};
}
