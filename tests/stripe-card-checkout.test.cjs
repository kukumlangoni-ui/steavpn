const {test}=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{buildSync}=require('esbuild'),{mkdtempSync,readFileSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os'),{join}=require('node:path'),{createHmac}=require('node:crypto');
const root=join(__dirname,'..'),tmp=mkdtempSync(join(tmpdir(),'stea-stripe-'));
buildSync({entryPoints:[join(root,'worker/index.ts')],bundle:true,platform:'node',format:'cjs',outfile:join(tmp,'worker.cjs')});
const worker=require(join(tmp,'worker.cjs')).default;
test('Stripe card checkout actual Worker: authenticated catalog, exact amount, signed webhook, replay/refund and isolation',async()=>{
 const db=new DatabaseSync(':memory:'), originalFetch=global.fetch;let mails=0, stripeCalls=0, checkout, expected=599;
 class Statement{ constructor(sql,values=[]){this.sql=sql;this.values=values;} bind(...values){return new Statement(this.sql,values)} async first(){return db.prepare(this.sql).get(...this.values)||null} async all(){return{success:true,results:db.prepare(this.sql).all(...this.values)}} async run(){return{success:true,meta:{changes:Number(db.prepare(this.sql).run(...this.values).changes)}}} }
 const env={AUTH_SECRET:'test-only-fixture',ADMIN_API_TOKEN:'fixture-admin-token',RESEND_API_KEY:'fixture-resend',STRIPE_CARD_MODE:'test',STRIPE_CARD_CHECKOUT_ENABLED:'1',STRIPE_SECRET_KEY:'sk_test_fixture-only',STRIPE_WEBHOOK_SECRET:'whsec_fixture-only',SITE_URL:'https://fixture.invalid',DB:{prepare:s=>new Statement(s),batch:async rows=>{db.exec('BEGIN');try{const results=await Promise.all(rows.map(r=>r.run()));db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}}}};
 let cookie='';
 async function api(path,method='GET',body,moreHeaders={},host='https://fixture.invalid'){const response=await worker.fetch(new Request(host+path,{method,headers:{'Content-Type':'application/json',...(cookie?{cookie}:{}),...moreHeaders},...(body!==undefined?{body:JSON.stringify(body)}:{})}),env);return {response,data:await response.json()}}
 async function signed(event,{secret=env.STRIPE_WEBHOOK_SECRET,age=0}={}){const t=Math.floor(Date.now()/1000)-age;const raw=JSON.stringify(event);const sig=createHmac('sha256',secret).update(`${t}.${raw}`).digest('hex');return api('/api/webhooks/stripe','POST',event,{'stripe-signature':`t=${t},v1=${sig}`});}
 const orders=()=>db.prepare('SELECT * FROM orders ORDER BY created_at').all();
 try{
  for(const f of ['0001_init.sql','0002_trusted_devices.sql','0003_users_email_verified.sql','0007_stripe_checkout_sessions.sql','0008_plan_controls.sql'])db.exec(readFileSync(join(root,'migrations',f),'utf8'));
  db.exec("CREATE TABLE otp_codes(email TEXT PRIMARY KEY, code TEXT NOT NULL, expires_at INTEGER NOT NULL); CREATE TABLE customers(id TEXT PRIMARY KEY,email TEXT,name TEXT,phone TEXT,plan_name TEXT,start_date TEXT,due_date TEXT,status TEXT,vpn_link TEXT,supplier_id TEXT,access_method TEXT,created_at TEXT DEFAULT (datetime('now'))); ALTER TABLE orders ADD COLUMN supplier_id TEXT; ALTER TABLE orders ADD COLUMN access_method TEXT DEFAULT 'link';");
  global.fetch=async(input,init)=>{const req=new Request(input,init);const url=new URL(req.url);
   if(url.hostname==='api.resend.com'){mails++;return Response.json({id:'fixture-mail'});}
   if(url.hostname==='api.stripe.com'&&url.pathname==='/v1/checkout/sessions'){stripeCalls++;assert.equal(req.headers.get('Authorization'),'Bearer sk_test_fixture-only'); checkout=Object.fromEntries(new URLSearchParams(await req.text()));assert.equal(checkout['payment_method_types[0]'],'card');assert.equal(checkout['line_items[0][price_data][unit_amount]'],String(expected));assert.equal(checkout['line_items[0][price_data][currency]'],'cny');assert.equal(checkout.mode,'payment');assert.equal(checkout.customer_email,'fixture@example.invalid');assert.match(checkout['line_items[0][price_data][product_data][name]'],/STEA VPN/);return Response.json({id:'cs_test_fixture'+stripeCalls,url:'https://checkout.stripe.com/c/pay/cs_test_fixture'+stripeCalls});}
   if(url.hostname==='api.stripe.com'&&url.pathname==='/v1/payment_intents/pi_refundfirst'){return Response.json({id:'pi_refundfirst',metadata:{integration:'steavpn-card-v1',order_reference:checkout.client_reference_id}})}
   throw Error('Unexpected external call '+url.hostname+url.pathname);};
  assert.equal((await api('/api/payment-methods')).data.stripe_card,true);
  assert.equal((await api('/api/payment-methods','GET',undefined,{},'https://steavpn.stea.africa')).data.stripe_card,false);
  assert.equal((await api('/api/stripe/create-checkout','POST',{planId:'lite-monthly'})).response.status,401);
  assert.equal((await api('/api/stripe/create-checkout','POST',{planId:'lite-monthly'}, {},'https://preview.workers.dev')).response.status,403);
  const sandbox='https://steavpn-stripe-sandbox.kukumlangoni.workers.dev';env.STEA_STRIPE_SANDBOX='1';env.SITE_URL=sandbox;
  assert.equal((await api('/api/payment-methods','GET',undefined,{},sandbox)).data.stripe_sandbox,true);
  assert.equal((await api('/api/create-checkout','POST',{productId:'pdt_0NtRkdLOhh4CppcjmyLXS'}, {},sandbox)).response.status,403);
  assert.equal((await api('/api/admin/orders','GET',undefined,{},sandbox)).response.status,403);
  assert.equal((await api('/api/payment-methods','GET',undefined,{},'https://other.workers.dev')).response.status,403);
  env.STRIPE_CARD_MODE='live';assert.equal((await api('/api/payment-methods','GET',undefined,{},sandbox)).response.status,403);env.STRIPE_CARD_MODE='test';env.SITE_URL='https://fixture.invalid';delete env.STEA_STRIPE_SANDBOX;

  assert.equal((await api('/api/auth/signup','POST',{email:'fixture@example.invalid',password:'fixture-only-very-safe'})).response.status,200);assert.equal(mails,1);
  const otp=db.prepare('SELECT code FROM otp_codes WHERE email=?').get('fixture@example.invalid').code;
  const logged=await api('/api/auth/verify-otp','POST',{email:'fixture@example.invalid',code:otp,rememberDevice:false});assert.equal(logged.response.status,200);cookie=logged.response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
  for(const planId of ['android-app-monthly','unlimited-app-30','nonexistent']) assert.equal((await api('/api/stripe/create-checkout','POST',{planId})).response.status,400);
  assert.equal((await api('/api/stripe/create-checkout','POST',{planId:'lite-monthly'},{origin:'https://evil.invalid'})).response.status,403);
  const disabled=await (async()=>{env.STRIPE_CARD_CHECKOUT_ENABLED='0';const result=await api('/api/stripe/create-checkout','POST',{planId:'lite-monthly'});env.STRIPE_CARD_CHECKOUT_ENABLED='1';return result})();assert.equal(disabled.response.status,503);
  assert.equal(stripeCalls,0);
  const result=await api('/api/stripe/create-checkout','POST',{planId:'lite-monthly',amount:1,currency:'usd',locale:'zh-CN'});assert.equal(result.response.status,200);assert.match(result.data.checkout_url,/^https:\/\/checkout.stripe.com/);assert.equal(checkout.locale,'zh');assert.equal(stripeCalls,1);assert.equal(orders().length,0);
  const event={type:'checkout.session.completed',livemode:false,data:{object:{id:'cs_test_fixture1',mode:'payment',status:'complete',payment_status:'paid',amount_total:599,currency:'cny',payment_intent:'pi_fixture1',client_reference_id:checkout.client_reference_id,metadata:{integration:'steavpn-card-v1',order_reference:checkout.client_reference_id}}}};
  const patch=patch=>({...event,data:{object:{...event.data.object,...patch}}});
  assert.equal((await signed(event,{secret:'wrong'})).response.status,401);assert.equal((await signed(event,{age:400})).response.status,401);
  assert.equal((await signed({...event,livemode:true})).response.status,400);
  assert.equal((await signed(patch({amount_total:1}))).response.status,400);
  assert.equal((await signed(patch({currency:'usd'}))).response.status,400);
  assert.equal((await signed(patch({id:'cs_test_wrong'}))).response.status,400);
  assert.equal((await signed(patch({payment_status:'unpaid'}))).response.status,200);
  assert.equal((await signed(patch({metadata:{integration:'other'}}))).response.status,200);
  assert.equal(orders().length,0);
  env.STRIPE_CARD_CHECKOUT_ENABLED='0'; // late payment must settle even after checkout paused
  assert.equal((await signed(event)).response.status,200);assert.equal((await signed(event)).response.status,200);assert.equal(orders().length,1);
  assert.equal(orders()[0].status,'paid');assert.equal(orders()[0].id,'stripe_pi_fixture1');assert.equal(orders()[0].amount_cents,599);assert.equal(orders()[0].currency,'CNY');assert.equal(orders()[0].vpn_link,null);assert.equal(orders()[0].dodo_payment_id,null);
  assert.equal((await api('/api/orders')).data.orders[0].id,'stripe_pi_fixture1');
  const refund={type:'charge.refunded',livemode:false,data:{object:{payment_intent:'pi_fixture1',refunded:true}}};
  assert.equal((await signed(refund)).response.status,200);assert.equal(orders()[0].status,'refunded');assert.equal((await signed(event)).response.status,200);assert.equal(orders()[0].status,'refunded');
  env.STRIPE_CARD_CHECKOUT_ENABLED='1';
  assert.equal((await api('/api/stripe/create-checkout','POST',{planId:'lite-monthly'})).response.status,200);
  const firstRefund={type:'charge.refunded',livemode:false,data:{object:{payment_intent:'pi_refundfirst',refunded:true}}};
  assert.equal((await signed(firstRefund)).response.status,200);
  const late=patch({id:'cs_test_fixture2',payment_intent:'pi_refundfirst',client_reference_id:checkout.client_reference_id,metadata:{integration:'steavpn-card-v1',order_reference:checkout.client_reference_id}});
  assert.equal((await signed(late)).response.status,200);assert.equal(db.prepare("SELECT status FROM orders WHERE id='stripe_pi_refundfirst'").get().status,'refunded');
  const admin={'Authorization':'Bearer fixture-admin-token'};const route='/api/admin/plan-controls/lite-monthly';
  assert.equal((await api('/api/admin/plan-controls')).response.status,401);
  assert.equal((await api(route,'PATCH',{amountMinor:2000,mode:'both',revision:0}, {...admin,origin:'https://evil.invalid'})).response.status,403);
  assert.equal((await api(route,'PATCH',{amountMinor:2000,mode:'both',revision:0},admin)).response.status,200);
  assert.equal((await api(route,'PATCH',{amountMinor:1000,mode:'card',revision:0},admin)).response.status,409);
  assert.equal((await api('/api/plan-controls')).data.plans.find(p=>p.planId==='lite-monthly').amountMinor,2000);
  assert.equal((await api('/api/stripe/create-checkout','POST',{planId:'lite-monthly',expectedAmount:599})).response.status,409);
  assert.equal((await api('/api/create-checkout','POST',{productId:'pdt_0NtRkdLOhh4CppcjmyLXS'})).response.status,409);
  expected=2000;assert.equal((await api('/api/stripe/create-checkout','POST',{planId:'lite-monthly',expectedAmount:2000})).response.status,200);
  const newRef=checkout.client_reference_id;
  assert.equal((await api(route,'PATCH',{amountMinor:2500,mode:'contact',revision:1},admin)).response.status,200);
  assert.equal((await api('/api/stripe/create-checkout','POST',{planId:'lite-monthly',expectedAmount:2500})).response.status,409);
  const newEvent=patch({id:'cs_test_fixture3',payment_intent:'pi_pricechanged',amount_total:2000,client_reference_id:newRef,metadata:{integration:'steavpn-card-v1',order_reference:newRef}});
  assert.equal((await signed(newEvent)).response.status,200);assert.equal(db.prepare("SELECT amount_cents FROM orders WHERE id='stripe_pi_pricechanged'").get().amount_cents,2000);
  assert.equal((await api(route,'PATCH',{amountMinor:2500,mode:'paused',revision:2},admin)).response.status,200);
  assert.equal((await api('/api/admin/plan-controls/android-app-monthly','PATCH',{amountMinor:1299,mode:'card',revision:0},admin)).response.status,400);
  assert.equal((await api('/api/stripe/create-checkout','POST',{planId:'lite-monthly',expectedAmount:2500})).response.status,409);
 }finally{global.fetch=originalFetch;db.close();rmSync(tmp,{recursive:true,force:true});}
});
