// Independent, fail-closed inventory foundation. NOT routed to a live gateway.
// A compliant gateway adapter must validate the payment independently, supply
// verified reservation and settlement details, and prove that voids are final.
import type { Env } from './env';
import { parseClimaxStock } from './climax-stock';

type Sale = {
 sale_id:string;stock_id:string;user_id:string;gateway:string;product_id:string;
 amount_minor:number;currency:string;state:'reserved'|'paid'|'void';
 payment_id:string|null;reserved_at:string;paid_at:string|null;
};
type Approval = {
 enabled:boolean; gateway:string; productId:string; amountMinor:number; currency:string;
 // Individually verified, still sellable accounts. Expiry is not guessed from
 // the date the account was bought. Caller checks supplier permission/market.
 eligibleStockIds:ReadonlySet<string>;
};
type ReserveRequest={saleId:string;userId:string};
type PaymentProof={
 verified:boolean; gateway:string; saleId:string; userId:string; productId:string;
 paymentId:string; amountMinor:number; currency:string; quantity:number; status:'succeeded';
};
type VoidProof={verified:boolean;gateway:string;saleId:string;finalUnpaid:true};
type Decision={ok:true;state:Sale['state'];saleId:string;remaining?:number}|{ok:false;reason:string};
const refuse=(reason:string):Decision=>({ok:false,reason});
const idOK=(v:string)=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const ref=(saleId:string)=>'auto:'+saleId;
const getSale=(env:Env,saleId:string)=>env.DB.prepare('SELECT * FROM climax_auto_sales WHERE sale_id=?').bind(saleId).first<Sale>();
const validApproval=(a:Approval)=>a.enabled&&idOK(a.gateway)&&idOK(a.productId)&&Number.isSafeInteger(a.amountMinor)&&a.amountMinor>0&&/^[A-Z]{3}$/.test(a.currency);
const matches=(s:Sale,a:Approval,r:ReserveRequest)=>s.user_id===r.userId&&s.gateway===a.gateway&&s.product_id===a.productId&&s.amount_minor===a.amountMinor&&s.currency===a.currency;

export async function verifiedStockAvailability(env:Env, eligible:ReadonlySet<string>) {
 const stock=await parseClimaxStock(env.CLIMAX_STOCK_JSON);
 const assignments=await env.DB.prepare('SELECT stock_id FROM climax_stock_assignments').all<{stock_id:string}>();
 if(!assignments.success)throw Error('Inventory unavailable');
 const assigned=new Set(assignments.results.map(r=>r.stock_id));
 const ready=stock.filter(s=>eligible.has(s.id)&&!assigned.has(s.id));
 return {imported:stock.length,verifiedEligible:stock.filter(s=>eligible.has(s.id)).length,
  remaining:ready.length,low:ready.length>0&&ready.length<=5,soldOut:stock.length>0&&stock.every(s=>assigned.has(s.id))};
}

export async function reserveClimaxSale(env:Env,a:Approval,r:ReserveRequest):Promise<Decision>{
 if(!validApproval(a)||env.STEA_PREVIEW==='1')return refuse('automatic-sales-disabled');
 if(!idOK(r.saleId)||!idOK(r.userId))return refuse('invalid-reference');
 const existing=await getSale(env,r.saleId);
 if(existing){
  if(!matches(existing,a,r)||existing.state==='void')return refuse('reference-conflict');
  if(existing.state==='reserved'&&!a.eligibleStockIds.has(existing.stock_id))return refuse('stock-validity-unconfirmed');
  return {ok:true,state:existing.state,saleId:r.saleId};
 }
 const stock=await parseClimaxStock(env.CLIMAX_STOCK_JSON);
 // Unique stock_id AND reference in the existing manual assignment table
 // protect concurrent manual orders and automated reservations in one pool.
 for(const item of stock.filter(s=>a.eligibleStockIds.has(s.id))){
  const now=new Date().toISOString();
  const results=await env.DB.batch([
   env.DB.prepare(`INSERT OR IGNORE INTO climax_stock_assignments(stock_id,reference,reserved_at)
    SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM climax_auto_sales WHERE sale_id=?)`).bind(item.id,ref(r.saleId),now,r.saleId),
   env.DB.prepare(`INSERT OR IGNORE INTO climax_auto_sales(sale_id,stock_id,user_id,gateway,product_id,amount_minor,currency,state,reserved_at)
    SELECT ?,stock_id,?,?,?,?,?,'reserved',? FROM climax_stock_assignments WHERE stock_id=? AND reference=?`)
    .bind(r.saleId,r.userId,a.gateway,a.productId,a.amountMinor,a.currency,now,item.id,ref(r.saleId)),
  ]);
  if(results.some(x=>!x.success))return refuse('reservation-unavailable');
  const sale=await getSale(env,r.saleId);
  if(sale){
   if(!matches(sale,a,r)||sale.state==='void')return refuse('reference-conflict');
   const stockStatus=await verifiedStockAvailability(env,a.eligibleStockIds);
   return {ok:true,state:sale.state,saleId:r.saleId,remaining:stockStatus.remaining};
  }
 }
 return refuse('no-verified-stock');
}

export async function confirmClimaxPayment(env:Env,p:PaymentProof):Promise<Decision>{
 if(env.STEA_PREVIEW==='1'||!p.verified||p.status!=='succeeded'||p.quantity!==1||!idOK(p.saleId)||!idOK(p.paymentId))return refuse('payment-not-verified');
 const s=await getSale(env,p.saleId);
 if(!s||s.user_id!==p.userId||s.gateway!==p.gateway||s.product_id!==p.productId||s.amount_minor!==p.amountMinor||s.currency!==p.currency||s.state==='void')return refuse('payment-mismatch');
 if(s.state==='paid')return s.payment_id===p.paymentId?{ok:true,state:'paid',saleId:p.saleId}:refuse('payment-conflict');
 const now=new Date().toISOString();
 // Conditional update + unique gateway payment prevents replay or competing
 // payments from unlocking more than one account. No email or API-body trust.
 const res=await env.DB.prepare(`UPDATE OR IGNORE climax_auto_sales SET state='paid',payment_id=?,paid_at=?
 WHERE sale_id=? AND state='reserved' AND EXISTS(
 SELECT 1 FROM climax_stock_assignments WHERE stock_id=climax_auto_sales.stock_id AND reference=?)`).bind(p.paymentId,now,p.saleId,ref(p.saleId)).run();
 if(!res.success)return refuse('payment-unavailable');
 const after=await getSale(env,p.saleId);
 return after?.state==='paid'&&after.payment_id===p.paymentId?{ok:true,state:'paid',saleId:p.saleId}:refuse('payment-conflict');
}

export async function cancelClimaxReservation(env:Env,p:VoidProof):Promise<Decision>{
 if(env.STEA_PREVIEW==='1'||!p.verified||!p.finalUnpaid||!idOK(p.saleId))return refuse('cancellation-not-verified');
 const s=await getSale(env,p.saleId);
 if(!s||s.gateway!==p.gateway||s.state==='paid')return refuse('cancellation-conflict');
 // Never release based on a timer or return URL alone. Gateway must prove
 // the session has terminally closed without any payment.
 const results=await env.DB.batch([
  env.DB.prepare("UPDATE climax_auto_sales SET state='void' WHERE sale_id=? AND state='reserved'").bind(p.saleId),
  env.DB.prepare(`DELETE FROM climax_stock_assignments WHERE stock_id=? AND reference=?
   AND revealed_at IS NULL AND delivered_at IS NULL AND EXISTS(SELECT 1 FROM climax_auto_sales WHERE sale_id=? AND state='void')`).bind(s.stock_id,ref(p.saleId),p.saleId),
 ]);
 if(results.some(x=>!x.success))return refuse('cancellation-unavailable');
 const after=await getSale(env,p.saleId);
 return after?.state==='void'?{ok:true,state:'void',saleId:p.saleId}:refuse('cancellation-conflict');
}

// Must only be called by a future no-store, authenticated session endpoint.
// The exact authenticated user ID, not a customer-provided email, owns access.
export async function revealPaidClimaxLogin(env:Env,userId:string,saleId:string):Promise<{username:string;password:string}|null>{
 if(env.STEA_PREVIEW==='1'||!idOK(userId)||!idOK(saleId))return null;
 const sale=await getSale(env,saleId);
 if(!sale||sale.state!=='paid'||sale.user_id!==userId)return null;
 const stock=await parseClimaxStock(env.CLIMAX_STOCK_JSON);
 const item=stock.find(s=>s.id===sale.stock_id);
 if(!item)return null;
 const now=new Date().toISOString();
 const res=await env.DB.prepare(`UPDATE climax_stock_assignments
 SET revealed_at=COALESCE(revealed_at,?),delivered_at=COALESCE(delivered_at,?)
 WHERE stock_id=? AND reference=?`).bind(now,now,item.id,ref(saleId)).run();
 if(!res.success||res.meta?.changes!==1)return null;
 return {username:item.username,password:item.password};
}
