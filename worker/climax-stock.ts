import type { Env } from './env';

type Account = { username:string; password:string; plan:string; bought:string; status:string };
type Stock = Account & { id:string };
type Assignment = {stock_id:string;reference:string;reserved_at:string;revealed_at:string|null;delivered_at:string|null};
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','Pragma':'no-cache','X-Robots-Tag':'noindex, nofollow'}});
const identifier=async(username:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('stea:climax:'+username.trim().toLowerCase()))),b=>b.toString(16).padStart(2,'0')).join('');
export async function parseClimaxStock(raw:string|undefined):Promise<Stock[]>{
 if(!raw)return [];
 const data:unknown=JSON.parse(raw);
 if(!Array.isArray(data)||data.length>500)throw Error('Invalid inventory');
 const seen=new Set<string>();
 const result:Stock[]=[];
 for(const a of data){
  if(!a||typeof a.username!=='string'||!a.username.trim()||typeof a.password!=='string'||!a.password||a.username.length>256||a.password.length>512||a.plan!=='1 month'||a.status!=='unused'||!/^\d{4}-\d{2}-\d{2}$/.test(a.bought))throw Error('Invalid account');
  const id=await identifier(a.username);
  if(seen.has(id))throw Error('Duplicate inventory');
  seen.add(id);result.push({id,username:a.username,password:a.password,plan:a.plan,bought:a.bought,status:a.status});
 }
 return result;
}
export async function climaxStockHandler(request:Request,env:Env):Promise<Response>{
 if(env.STEA_PREVIEW==='1'||new URL(request.url).hostname.endsWith('.workers.dev'))return response({error:'Preview only'},403);
 try{
  const stock=await parseClimaxStock(env.CLIMAX_STOCK_JSON);
  if(request.method==='GET'){
   const q=await env.DB.prepare('SELECT stock_id,reference,reserved_at,revealed_at,delivered_at FROM climax_stock_assignments ORDER BY reserved_at DESC').all<Assignment>();
   if(!q.success)throw Error('Inventory unavailable');
   const assigned=new Map(q.results.map(r=>[r.stock_id,r]));
   // Never return account identifiers, passwords, or raw supplier data.
   const rows=stock.map((s,i)=>{const r=assigned.get(s.id);return {id:s.id,slot:i+1,bought:s.bought,plan:s.plan,state:r?.delivered_at?'delivered':r?'reserved':'unassigned',reference:r?.reference??null,revealed:!!r?.revealed_at};});
   return response({configured:!!env.CLIMAX_STOCK_JSON,rows,retiredAssignments:q.results.filter(r=>!stock.some(s=>s.id===r.stock_id)).length});
  }
  if(request.method!=='POST')return response({error:'Method not allowed'},405);
  // Cookie-authenticated mutation must be same-origin; no external forms can allocate accounts.
  if(request.headers.get('Origin')!==new URL(request.url).origin||!request.headers.get('Content-Type')?.includes('application/json'))return response({error:'Invalid request origin'},403);
  const body:unknown=await request.json();
  if(!body||typeof body!=='object'||Array.isArray(body))return response({error:'Invalid request'},400);
  const {id,action,reference,confirmed}=body as Record<string,unknown>;
  const account=stock.find(s=>s.id===id);
  if(!account)return response({error:'Account not available'},404);
  const now=new Date().toISOString();
  if(action==='reserve'){
   if(confirmed!==true||typeof reference!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9 ._:/#-]{0,99}$/.test(reference.trim()))return response({error:'A verified order or customer reference and confirmation are required'},400);
   const linked=/^(customer|order):([A-Za-z0-9_-]{1,80})$/.exec(reference.trim());
   if(linked?.[1]==='customer'){
    const customer=await env.DB.prepare("SELECT id FROM customers WHERE id=? AND supplier_id='climax' AND access_method='app' AND status IN ('Pending','Active')").bind(linked[2]).first();
    if(!customer)return response({error:'Selected Climax customer not available'},409);
   }else if(linked?.[1]==='order'){
    const order=await env.DB.prepare("SELECT id FROM orders WHERE id=? AND lower(status)='paid'").bind(linked[2]).first();
    if(!order)return response({error:'Selected paid order not available'},409);
   }else if(/^(customer|order):/i.test(reference.trim())){
    return response({error:'Invalid linked record'},400);
   }
   const result=await env.DB.prepare('INSERT OR IGNORE INTO climax_stock_assignments(stock_id,reference,reserved_at) VALUES (?,?,?)').bind(id,reference.trim(),now).run();
   if(!result.success||result.meta?.changes!==1)return response({error:'Account or reference already assigned; refresh inventory'},409);
   return response({ok:true});
  }
  if(action==='reveal'){
   // Only reserved, undelivered accounts can be read. No account material in error responses.
   const result=await env.DB.prepare('UPDATE climax_stock_assignments SET revealed_at=COALESCE(revealed_at,?) WHERE stock_id=? AND delivered_at IS NULL').bind(now,id).run();
   if(!result.success||result.meta?.changes!==1)return response({error:'Reserve an undelivered account before revealing'},409);
   return response({username:account.username,password:account.password});
  }
  if(action==='deliver'){
   if(confirmed!==true)return response({error:'Delivery confirmation required'},400);
   const result=await env.DB.prepare('UPDATE climax_stock_assignments SET delivered_at=? WHERE stock_id=? AND revealed_at IS NOT NULL AND delivered_at IS NULL').bind(now,id).run();
   if(!result.success||result.meta?.changes!==1)return response({error:'Account not eligible for delivery'},409);
   return response({ok:true});
  }
  return response({error:'Invalid action'},400);
 }catch{return response({error:'Climax stock unavailable'},503);}
}
