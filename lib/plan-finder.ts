import { COUNTRY_NAMES } from './country-names';
// Customer-facing catalog. No supplier names, wholesale rates, API keys, or account credentials.
export type Device = 'android'|'ios'|'windows'|'mac'|'linux'|'tv'|'other';
export type Connection = 'app'|'link'|'either';
export type Allowance = 'capped'|'unlimited'|'one-time'|'either';
export type Duration = '7'|'14'|'30'|'60'|'90'|'180'|'365'|'one-time'|'flexible';
export type PlanGroup = 'monthly'|'yearly'|'one-time'|'unlimited-link'|'unlimited-app'|'flex-data'|'app-login';
export type Purpose = 'travel'|'student'|'resident'|'everyday'|'occasional';
export const PURPOSES:readonly Purpose[]=['travel','student','resident','everyday','occasional'];
export const PURPOSE_DURATION:Record<Purpose,Duration>={travel:'7',student:'365',resident:'90',everyday:'30',occasional:'one-time'};
export function isPurpose(v:unknown):v is Purpose{return typeof v==='string'&&PURPOSES.includes(v as Purpose);}
export type Preferences = {purpose?:Purpose;country:string;device:Device;devices:number;connection:Connection;allowance:Allowance;duration:Duration;budget?:number};
export type PlanStatus = 'manual'|'coming-soon'|'inquiry';
export type PublicPlan = {id:string;title:string;zhTitle:string;group:PlanGroup;status:PlanStatus;connection:'app'|'link'|'unconfirmed';allowance:Exclude<Allowance,'either'>|'unconfirmed';dataGb?:number;dataPeriod?:'monthly'|'total';days?:number;priceCny?:number;devices?:number;unlimitedDevices?:boolean;platforms?:Device[];productId?:string;estimate?:boolean};
const manual=(p:Omit<PublicPlan,'status'|'connection'>):PublicPlan=>({...p,status:'manual',connection:'link',unlimitedDevices:true});
const coming=(p:Omit<PublicPlan,'status'|'productId'>):PublicPlan=>({...p,status:'coming-soon'});
export const PLANS:readonly PublicPlan[]=[
 {id:'android-app-monthly',title:'Android App · 1 Month',zhTitle:'安卓应用 · 一个月',group:'app-login',status:'inquiry',connection:'app',allowance:'unconfirmed',days:30,priceCny:12.99,estimate:true,platforms:['android']},
 manual({id:'lite-monthly',title:'Lite Monthly',zhTitle:'轻量月付',group:'monthly',allowance:'capped',dataGb:60,dataPeriod:'monthly',days:30,priceCny:5.99,productId:'pdt_0NtRkdLOhh4CppcjmyLXS'}),
 manual({id:'basic-monthly',title:'Basic Monthly',zhTitle:'基础月付',group:'monthly',allowance:'capped',dataGb:250,dataPeriod:'monthly',days:30,priceCny:9.99,productId:'pdt_0NtRkl9xUC9xfn1S03EHx'}),
 manual({id:'advanced-monthly',title:'Advanced Monthly',zhTitle:'进阶月付',group:'monthly',allowance:'capped',dataGb:500,dataPeriod:'monthly',days:30,priceCny:14.99,productId:'pdt_0NtRktJsee8iVGHhqGb8w'}),
 manual({id:'3-months',title:'3 Months',zhTitle:'三个月套餐',group:'monthly',allowance:'capped',dataGb:120,dataPeriod:'monthly',days:90,priceCny:27.99,productId:'pdt_0NtRjuPsXz5LEEpLFlbLB'}),
 manual({id:'pro-yearly',title:'1 Year Pro',zhTitle:'年度专业版',group:'yearly',allowance:'capped',dataGb:120,dataPeriod:'monthly',days:365,priceCny:49.99,productId:'pdt_0NtRk3mQymdgobqLMu3fi'}),
 manual({id:'ultra-yearly',title:'1 Year Ultra',zhTitle:'年度旗舰版',group:'yearly',allowance:'capped',dataGb:500,dataPeriod:'monthly',days:365,priceCny:89.99,productId:'pdt_0NtRkDAMip01NKpLq1oKI'}),
 manual({id:'enterprise-yearly',title:'1 Year Enterprise',zhTitle:'年度企业版',group:'yearly',allowance:'capped',dataGb:1000,dataPeriod:'monthly',days:365,priceCny:149.99,productId:'pdt_0NtRkOEXa96GfUQjuzSlu'}),
 // Current one-time checkout is preserved; expiry is not independently verified.
 manual({id:'data-saver',title:'Data Saver',zhTitle:'一次性流量包',group:'one-time',allowance:'one-time',dataGb:1000,dataPeriod:'total',priceCny:69.99,productId:'pdt_0NtRkVcaScqUss5ZVHNXm'}),
 ...([[7,7.99],[30,17.99],[60,31.99],[90,44.99]] as const).map(([days,priceCny])=>coming({id:`unlimited-link-${days}`,title:`${days}-day VPN · Setup link`,zhTitle:`${days} 天 VPN · 设置链接`,group:'unlimited-link',allowance:'unlimited',connection:'link',days,priceCny,estimate:true,devices:2,platforms:['android','ios','windows','mac','linux']})),
 coming({id:'app-login-14-planned',title:'14-day app access · Planned',zhTitle:'14 天应用登录 · 计划中',group:'app-login',allowance:'unconfirmed',connection:'app',days:14,platforms:['android','ios']}),
 ...([[30,19.99],[90,54.99],[180,99.99],[365,179.99]] as const).map(([days,priceCny])=>coming({id:`unlimited-app-${days}`,title:`${days}-day VPN · App login`,zhTitle:`${days} 天 VPN · 应用登录`,group:'unlimited-app',allowance:'unlimited',connection:'app',days,priceCny,estimate:true,devices:10,platforms:['android','windows','mac','tv']})),
 coming({id:'flex-data',title:'No-expiry data (coming soon)',zhTitle:'无到期日流量（即将推出）',group:'flex-data',allowance:'one-time',connection:'unconfirmed'}),
];
export const DEVICES:readonly Device[]=['android','ios','windows','mac','linux','tv','other'];
export const CONNECTIONS:readonly Connection[]=['app','link','either'];
export const ALLOWANCES:readonly Allowance[]=['capped','unlimited','one-time','either'];
export const DURATIONS:readonly Duration[]=['7','14','30','60','90','180','365','one-time','flexible'];
const PREFERRED_COUNTRIES='CN TZ AE IN US GB HK SG MY TH VN JP KR ID PH NG KE ZA GH UG RW ET AU NZ CA DE FR NL IT ES PT BR MX SA QA OM TR PK BD EG MA'.split(' ');
const ALL_ISO='AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
export const COUNTRIES:readonly string[]=[...new Set([...PREFERRED_COUNTRIES,...ALL_ISO]),'OTHER'];
export const GROUPS:readonly PlanGroup[]=['monthly','yearly','one-time','unlimited-link','unlimited-app','flex-data','app-login'];
export function validPreferences(v:unknown):v is Preferences{
 if(!v||typeof v!=='object')return false;
 const p=v as Preferences;
 return (p.purpose===undefined||isPurpose(p.purpose))&&typeof p.country==='string'&&COUNTRIES.includes(p.country)&&DEVICES.includes(p.device)&&Number.isInteger(p.devices)&&p.devices>=1&&p.devices<=50&&CONNECTIONS.includes(p.connection)&&ALLOWANCES.includes(p.allowance)&&DURATIONS.includes(p.duration)&&(p.budget===undefined||(Number.isFinite(p.budget)&&p.budget>0&&p.budget<=100000));
}
export type Match = {plan:PublicPlan;needsConfirmation:boolean};
export function findMatches(p:Preferences,catalog:readonly PublicPlan[]=PLANS):Match[]{
 if(!validPreferences(p))return [];
 return catalog.filter(plan=>{
  if(plan.status==='inquiry'&&(p.devices!==1||p.allowance!=='either'||(!['30','flexible'].includes(p.duration)&&!(p.purpose==='travel'&&Number(p.duration)<=30))))return false;
  if(p.connection!=='either'&&plan.connection!==p.connection)return false;
  if(p.allowance!=='either'&&plan.allowance!==p.allowance)return false;
  if(p.duration==='one-time'&&plan.allowance!=='one-time')return false;
  if(p.duration!=='one-time'&&p.duration!=='flexible'){
   // Travel/study/residence: a plan may cover a stay without matching its exact length.
   // Never show shorter coverage, and do not silently substitute a longer subscription for other intents.
   if(p.purpose==='travel'||p.purpose==='student'||p.purpose==='resident'){
    if(plan.days===undefined||plan.days<Number(p.duration))return false;
   }else if(plan.days!==Number(p.duration))return false;
 }
  if(p.budget!==undefined&&(plan.priceCny===undefined||plan.priceCny>p.budget))return false;
  if(plan.devices!==undefined&&plan.devices<p.devices)return false;
  if(plan.platforms&&!plan.platforms.includes(p.device))return false;
  return true;
 }).map(plan=>({plan,needsConfirmation:true})).sort((a,b)=>{
  const rank={manual:0,inquiry:1,'coming-soon':2};
  const available=rank[a.plan.status]-rank[b.plan.status];
  const target=Number(p.duration);
  const fit=Number.isFinite(target)?((a.plan.days??Infinity)-target)-((b.plan.days??Infinity)-target):0;
  return available||(Number.isFinite(fit)?fit:0)||((a.plan.priceCny??Infinity)-(b.plan.priceCny??Infinity));
 });
}
export function checkoutProduct(plan:PublicPlan):string|undefined {
 // Strict allowlist: a planned offer can never start checkout.
 return plan.status==='manual'&&PLANS.some(p=>p.status==='manual'&&p.id===plan.id&&p.productId===plan.productId)?plan.productId:undefined;
}
export function getCountryName(code:string,locale:string){
 return COUNTRY_NAMES[code]?.[locale==='zh-CN'?1:0]??code;
}
