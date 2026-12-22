import type { Env } from './env';
import { VPN_SUPPLIERS } from '../lib/vpn-suppliers';
import { emptySupplierRow, type SupplierOperationsRow, type SupplierOperationsSnapshot, type ProviderConnection } from '../lib/admin/supplier-operations';

interface OrderGroup { supplier_id:string|null; status:string; currency:string|null; order_count:number; amount_count:number; amount_total:number|null }
interface CustomerGroup { supplier_id:string|null; customer_count:number; active_count:number }
const knownSuppliers = new Set(VPN_SUPPLIERS.map(s=>s.id));
const normalizeSupplier = (id:string|null) => id && knownSuppliers.has(id) ? id : null;

// Official documented read-only endpoint. Do not forward redirects, credentials,
 // raw provider bodies, or errors to the browser. No secret means no request.
export async function readArtemidaBalance(env:Env): Promise<ProviderConnection> {
  const key=env.ARTEMIDA_API_KEY?.trim();
  if(env.STEA_PREVIEW==='1'||!key)return {state:'not-connected'};
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),3500);
  try {
    const response=await fetch('https://artemida.cc/v1/balance',{
      method:'GET',headers:{Authorization:`Bearer ${key}`,Accept:'application/json'},
      signal:controller.signal,redirect:'error',
    });
    if(!response.ok || !response.headers.get('content-type')?.includes('application/json'))return {state:'connection-failed'};
    const data=await response.json() as {ok?:unknown;data?:{balance?:unknown;currency?:unknown}};
    const value=data?.data?.balance;
    if(data?.ok!==true||typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER/100||data.data?.currency!=='RUB')return {state:'connection-failed'};
    return {state:'connected',balance:value,currency:'RUB',checkedAt:new Date().toISOString()};
  } catch { return {state:'connection-failed'}; }
  finally {clearTimeout(timer);}
}

// ResellPortal official read-only balance endpoint; both secrets are required.
export async function readResellPortalBalance(env:Env): Promise<ProviderConnection> {
  const key=env.RESELLPORTAL_API_KEY?.trim(),secret=env.RESELLPORTAL_API_SECRET?.trim();
  if(env.STEA_PREVIEW==='1'||!key||!secret)return {state:'not-connected'};
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),3500);
  try {
    const response=await fetch('https://panel.resellportal.com/wp-json/resellportal/v1/balance',{
      method:'GET',headers:{'X-API-Key':key,'X-API-Secret':secret,Accept:'application/json'},
      signal:controller.signal,redirect:'error',
    });
    if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))return {state:'connection-failed'};
    const data=await response.json() as {success?:unknown;balance?:unknown;currency?:unknown};
    if(data?.success!==true||typeof data.balance!=='number'||!Number.isFinite(data.balance)||Math.abs(data.balance)>Number.MAX_SAFE_INTEGER/100||data.currency!=='USD')return {state:'connection-failed'};
    return {state:'connected',balance:data.balance,currency:'USD',checkedAt:new Date().toISOString()};
  } catch {return {state:'connection-failed'};}
  finally {clearTimeout(timer);}
}

// No customer-level records, links, notes, payment IDs or provider responses are requested.
export async function readSupplierOperations(env:Env): Promise<SupplierOperationsSnapshot> {
  const [orders,customers]=await Promise.all([
    env.DB.prepare(`SELECT supplier_id,
       CASE WHEN lower(status)='paid' THEN 'paid'
            WHEN lower(status) IN ('delivered','fulfilled') THEN 'delivered' ELSE 'other' END AS status,
       upper(trim(currency)) AS currency, count(*) AS order_count,
       count(amount_cents) AS amount_count, sum(amount_cents) AS amount_total
       FROM orders GROUP BY supplier_id, 2, 3`).all<OrderGroup>(),
    env.DB.prepare(`SELECT supplier_id, count(*) AS customer_count,
       sum(CASE WHEN lower(status)='active' THEN 1 ELSE 0 END) AS active_count
       FROM customers GROUP BY supplier_id`).all<CustomerGroup>(),
  ]);
  if (!orders.success || !customers.success) throw new Error('Supplier operations unavailable.');
  const map = new Map<string|null,SupplierOperationsRow>();
  function row(id:string|null) {
    const key=normalizeSupplier(id);
    if(!map.has(key))map.set(key,emptySupplierRow(key));
    return map.get(key)!;
  }
  for (const group of orders.results) {
    const r=row(group.supplier_id);
    r.orders+=group.order_count;
    if(group.status==='other'){r.other+=group.order_count;continue;}
    const isPaid=group.status==='paid';
    if(isPaid)r.paid+=group.order_count;else r.delivered+=group.order_count;
    const validCurrency=group.currency && /^[A-Z]{3}$/.test(group.currency) ? group.currency : null;
    if(!validCurrency || group.amount_total===null || !Number.isSafeInteger(group.amount_total)){
      r.missingAmounts+=group.order_count;continue;
    }
    r.missingAmounts+=group.order_count-group.amount_count;
    const amounts=isPaid?r.paidAmounts:r.deliveredAmounts;
    const existing=amounts.find(a=>a.currency===validCurrency);
    if(existing){
      if(!Number.isSafeInteger(existing.amountCents+group.amount_total))throw new Error('Supplier amount total exceeds safe integer range.');
      existing.amountCents+=group.amount_total;existing.ordersWithAmount+=group.amount_count;
    }else amounts.push({currency:validCurrency,amountCents:group.amount_total,ordersWithAmount:group.amount_count});
  }
  for(const group of customers.results){const r=row(group.supplier_id);r.customers+=group.customer_count;r.activeCustomers+=group.active_count;}
  const [artemida,resellvpn]=await Promise.all([readArtemidaBalance(env),readResellPortalBalance(env)]);
  return {updatedAt:new Date().toISOString(),connections:{artemida,resellvpn},rows:[...map.values()].map(r=>({...r,paidAmounts:r.paidAmounts.sort((a,b)=>a.currency.localeCompare(b.currency)),deliveredAmounts:r.deliveredAmounts.sort((a,b)=>a.currency.localeCompare(b.currency))}))};
}
