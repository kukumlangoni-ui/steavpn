'use client';
import { useCallback, useEffect, useState } from 'react';
import { KeyRound, PackageCheck, RefreshCw, Smartphone, Eye, EyeOff } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/I18nProvider';
type Row={id:string;slot:number;bought:string;plan:string;state:'unassigned'|'reserved'|'delivered';reference:string|null;revealed:boolean};
type Stock={configured:boolean;rows:Row[];retiredAssignments:number};
export default function ClimaxStock({initialReference=''}:{initialReference?:string}){
 const {locale}=useTranslation(); const tr=(a:string,b:string)=>locale==='zh-CN'?b:a;
 const [stock,setStock]=useState<Stock|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const [slot,setSlot]=useState(''),[reference,setReference]=useState(initialReference),[confirmed,setConfirmed]=useState(false),[delivery,setDelivery]=useState(false);
 const [credentials,setCredentials]=useState<{username:string;password:string}|null>(null);
 const load=useCallback(async()=>{setBusy(true);setError(false);setCredentials(null);try{
 const r=await fetch('/api/admin/climax-stock',{cache:'no-store',credentials:'same-origin'});if(!r.ok)throw Error();const d:Stock=await r.json();if(!Array.isArray(d.rows))throw Error();setStock(d);
 }catch{setError(true);}finally{setBusy(false);}},[]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{setReference(initialReference);},[initialReference]);
 useEffect(()=>{const hide=()=>{if(document.hidden)setCredentials(null);};document.addEventListener('visibilitychange',hide);return()=>document.removeEventListener('visibilitychange',hide);},[]);
 const visibleRows=stock?.rows.filter(r=>!initialReference||r.state==='unassigned'||r.reference===initialReference)??[];
 const picked=visibleRows.find(r=>r.id===slot);
 useEffect(()=>{if(!initialReference||!stock)return;const assigned=stock.rows.find(r=>r.reference===initialReference);if(assigned)setSlot(assigned.id);},[initialReference,stock]);
 async function action(kind:'reserve'|'reveal'|'deliver'){
  if(!picked||busy)return;
  setBusy(true);setError(false);setCredentials(null);
  try{
   const r=await fetch('/api/admin/climax-stock',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({id:picked.id,action:kind,reference,confirmed:kind==='reserve'?confirmed:delivery})});
   if(!r.ok)throw Error();const data=await r.json();
   if(kind==='reveal'){if(typeof data.username!=='string'||typeof data.password!=='string')throw Error();setCredentials({username:data.username,password:data.password});setStock(v=>v?{...v,rows:v.rows.map(r=>r.id===picked.id?{...r,revealed:true}:r)}:v);}
   else{setReference(initialReference);setConfirmed(false);setDelivery(false);await load();}
  }catch{setError(true);}finally{setBusy(false);}
 }
 const count=(state:Row['state'])=>stock?.rows.filter(r=>r.state===state).length??0;
 const control='mt-1.5 min-h-11 w-full rounded-lg border border-white/15 bg-[#0b0b0d] px-3 text-sm text-white [color-scheme:dark]';
 return <section aria-labelledby="climax-stock-title" className="mb-5 rounded-2xl border border-emerald-400/20 bg-[#151517] p-4 sm:p-5">
  <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="flex items-center gap-2 text-xs font-bold text-emerald-200"><Smartphone size={16}/> Android · Climax VPN</p><h2 id="climax-stock-title" className="mt-1 text-xl font-bold text-white">{tr('Climax account inventory','Climax 账户库存')}</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-white/65">{tr('One-month app logins. Stock is manually assigned, never automatically purchased. Confirm validity, data limits, permitted resale and payment before delivery. Unassigned does not guarantee an account is active.','一个月的应用登录账户。手动分配库存，不自动购买。交付前确认有效期、流量、转售许可和付款情况。未分配不代表账户仍有效。')}</p></div><button type="button" disabled={busy} onClick={()=>void load()} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 px-3 text-xs font-bold text-white/85 disabled:opacity-50"><RefreshCw size={14}/>{tr('Refresh stock','刷新库存')}</button></div>
  {error&&<p role="alert" className="mt-3 text-sm text-red-200">{tr('Could not complete the action. Refresh and check the assignment before trying again.','操作未完成。请刷新并检查分配状态后重试。')}</p>}
  {!stock&&!error&&<p role="status" className="mt-3 text-xs text-white/65">{tr('Loading inventory…','正在加载库存…')}</p>}
  {stock&&<><p className="mt-3 text-xs font-semibold text-emerald-200">{stock.configured?tr('Credential stock loaded securely','凭据库存已安全加载'):tr('No credential stock configured','未配置凭据库存')}</p>
  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{[[tr('Total imported','已导入'),stock.rows.length],[tr('Unassigned','未分配'),count('unassigned')],[tr('Reserved','已预留'),count('reserved')],[tr('Delivered','已交付'),count('delivered')]].map(([label,value])=><div key={label} className="rounded-xl border border-white/10 bg-black/25 p-3"><p className="text-xs text-white/65">{label}</p><p className="mt-1 text-xl font-bold text-white">{value}</p></div>)}</div>
  {initialReference&&<p className="mt-3 rounded-lg border border-orange-300/30 p-2 text-xs text-white">{tr('Linked record:','关联记录：')} {initialReference}</p>}
  {stock.configured&&count('unassigned')===0&&<p role="alert" className="mt-3 rounded-lg border border-red-400/30 p-3 text-xs text-red-200">{tr('No unassigned accounts remain. Refill and validate inventory before accepting new sales.','没有剩余未分配账户。接受新销售前请补充并验证库存。')}</p>}
  {stock.configured&&count('unassigned')>0&&count('unassigned')<=5&&<p role="status" className="mt-3 rounded-lg border border-amber-400/30 p-3 text-xs text-amber-200">{tr('Low stock: five or fewer unassigned accounts. Confirm actual validity before selling.','库存不足：未分配账户不超过五个。销售前确认实际有效性。')}</p>}
  {stock.retiredAssignments>0&&<p className="mt-2 text-xs text-amber-200">{stock.retiredAssignments} {tr('historical assignments retained outside the current stock.','条历史分配记录已保留。')}</p>}
  {!!stock.rows.length&&<div className="mt-4 rounded-xl border border-white/10 p-3">
   <label className="block text-xs font-bold text-white/80">{tr('Choose an account slot','选择账户库存编号')}<select className={control} value={slot} onChange={e=>{setSlot(e.target.value);setCredentials(null);setReference(initialReference);setConfirmed(false);setDelivery(false);}}><option value="">{tr('Select a slot','选择编号')}</option>{visibleRows.map(r=><option key={r.id} value={r.id}>#{r.slot} · {tr(r.state,r.state==='unassigned'?'未分配':r.state==='reserved'?'已预留':'已交付')}</option>)}</select></label>
   {picked&&<div className="mt-3 space-y-3"><p className="text-xs text-white/70">{tr('Purchased','购买日期')}: {picked.bought} · {tr('1-month account; expiry must be confirmed','一月账户，有效期需确认')}{picked.reference&&<> · {tr('Reference','参考编号')}: {picked.reference}</>}</p>
   {picked.state==='unassigned'?<><label className="block text-xs font-semibold text-white/80">{tr('Order or customer reference (not credentials)','订单或客户编号（不是凭据）')}<input value={reference} readOnly={!!initialReference} onChange={e=>setReference(e.target.value)} maxLength={100} className={control}/></label><label className="flex gap-2 text-xs leading-5 text-white/80"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{tr('I verified the account terms, customer compatibility, and order/payment or approved free allocation. Reserve this account only once.','我已确认账户条款、客户设备兼容性及订单/付款或批准的免费分配。账户仅分配一次。')}</label><button type="button" disabled={!reference.trim()||!confirmed||busy} onClick={()=>void action('reserve')} className="rounded-lg bg-emerald-300 px-4 py-2 text-sm font-bold text-black disabled:opacity-50"><KeyRound size={14} className="mr-1 inline"/>{tr('Reserve account','预留账户')}</button></>:picked.state==='reserved'?<>
   <button type="button" disabled={busy} onClick={()=>credentials?setCredentials(null):void action('reveal')} className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-sm text-white">{credentials?<EyeOff size={15}/>:<Eye size={15}/>} {credentials?tr('Hide login','隐藏登录信息'):tr('Reveal selected login','查看所选登录信息')}</button>
   {credentials&&<div className="rounded-xl border border-amber-300/30 bg-black/40 p-3"><p className="text-xs text-amber-200">{tr('Private: deliver only to the assigned customer. Do not put this in order notes or public messages.','私密信息：仅交付给已分配的客户。请勿放入订单备注或公开消息。')}</p><label className="mt-2 block text-xs text-white/75">{tr('Username','用户名')}<input className={control} readOnly value={credentials.username}/></label><label className="mt-2 block text-xs text-white/75">{tr('Password','密码')}<input className={control} readOnly value={credentials.password}/></label></div>}
   <label className="flex gap-2 text-xs leading-5 text-white/80"><input type="checkbox" checked={delivery} onChange={e=>setDelivery(e.target.checked)}/>{tr('I have delivered the private login to the assigned customer.','我已将私密登录信息交付给所分配的客户。')}</label><button type="button" disabled={!delivery||(!picked.revealed&&!credentials)||busy} onClick={()=>void action('deliver')} className="rounded-lg bg-orange-300 px-4 py-2 text-sm font-bold text-black disabled:opacity-50"><PackageCheck size={14} className="mr-1 inline"/>{tr('Mark delivered','标记已交付')}</button>
   </>:<p className="text-xs font-bold text-emerald-200">{tr('Delivered. This slot is locked against reuse.','已交付。此账户已锁定，禁止重复分配。')}</p>}</div>}
  </div>}
  <p className="mt-3 text-xs leading-5 text-white/55">{tr('No passwords are shown in the stock list. No automatic charges, renewals or external messages. Reserving and delivery cannot be undone here to prevent duplicate sales.','库存列表不显示密码。不自动收费、续费或对外发送消息。为防止重复销售，此处不可撤销预留或交付。')}</p></>}
 </section>;
}
