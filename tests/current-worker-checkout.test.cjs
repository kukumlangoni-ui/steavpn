const {test}=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{buildSync}=require('esbuild'),{mkdtempSync,readFileSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os'),{join}=require('node:path');
const root=join(__dirname,'..'),tmp=mkdtempSync(join(tmpdir(),'stea-auth-'));
buildSync({entryPoints:[join(root,'worker/index.ts')],bundle:true,platform:'node',format:'cjs',outfile:join(tmp,'worker.cjs')});
const worker=require(join(tmp,'worker.cjs')).default;
test('actual Worker existing signup, OTP, session and Dodo cart work against isolated DB and mocked providers',async()=>{
 const db=new DatabaseSync(':memory:');const originalFetch=global.fetch;let mail=0,checkout=0;
 class Statement{constructor(sql,values=[]){this.sql=sql;this.values=values}bind(...values){return new Statement(this.sql,values)}async first(){return db.prepare(this.sql).get(...this.values)||null}async all(){return{success:true,results:db.prepare(this.sql).all(...this.values)}}async run(){return{success:true,meta:{changes:Number(db.prepare(this.sql).run(...this.values).changes)}}}}
 const env={AUTH_SECRET:'test-isolated-not-a-real-key',RESEND_API_KEY:'fixture-resend',DODO_PAYMENTS_API_KEY:'fixture-dodo',DODO_PAYMENTS_ENVIRONMENT:'test_mode',SITE_URL:'https://fixture.invalid',DB:{prepare:s=>new Statement(s)}};
 let cookie='';
 async function api(path,method='GET',body){const response=await worker.fetch(new Request('https://fixture.invalid'+path,{method,headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);return {response,data:await response.json()}}
 try{
  for(const f of ['0001_init.sql','0002_trusted_devices.sql','0003_users_email_verified.sql','0008_plan_controls.sql'])db.exec(readFileSync(join(root,'migrations',f),'utf8'));
  db.exec('CREATE TABLE otp_codes(email TEXT PRIMARY KEY, code TEXT NOT NULL, expires_at INTEGER NOT NULL); CREATE TABLE customers(id TEXT PRIMARY KEY,email TEXT,name TEXT,phone TEXT,plan_name TEXT,start_date TEXT,due_date TEXT,status TEXT,vpn_link TEXT,supplier_id TEXT,access_method TEXT,created_at TEXT DEFAULT (datetime(\'now\'))); ALTER TABLE orders ADD COLUMN supplier_id TEXT; ALTER TABLE orders ADD COLUMN access_method TEXT DEFAULT \'link\';');
  global.fetch=async(input,init)=>{const req=new Request(input,init);const url=new URL(req.url);const body=await req.json();
   if(url.hostname==='api.resend.com'){mail++;assert.deepEqual(body.to,['fixture@example.invalid']);return Response.json({id:'fixture-mail'});}
   if(url.hostname.includes('dodopayments')){checkout++;assert.equal(body.product_cart[0].product_id,'pdt_0NtRkdLOhh4CppcjmyLXS');assert.equal(body.customer.email,'fixture@example.invalid');return Response.json({checkout_url:'https://checkout.fixture.invalid/fixture',session_id:'fixture-session'});}
   throw Error('Unexpected external call '+url.hostname);
  };
  const existing=await api('/api/auth/me');assert.equal(existing.response.status,401);
  assert.equal((await api('/api/create-checkout','POST',{productId:'pdt_0NtRkdLOhh4CppcjmyLXS'})).response.status,401);
  const signup=await api('/api/auth/signup','POST',{email:'fixture@example.invalid',password:'fixture-only-very-safe'});assert.equal(signup.response.status,200);assert.equal(mail,1);
  const otp=db.prepare('SELECT code FROM otp_codes WHERE email=?').get('fixture@example.invalid').code;
  assert.equal((await api('/api/auth/verify-otp','POST',{email:'fixture@example.invalid',code:otp==='123456'?'654321':'123456',rememberDevice:false})).response.status,401);
  const verified=await api('/api/auth/verify-otp','POST',{email:'fixture@example.invalid',code:otp,rememberDevice:false});assert.equal(verified.response.status,200);assert.equal(verified.data.user.email,'fixture@example.invalid');
  cookie=verified.response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
  const me=await api('/api/auth/me');assert.equal(me.response.status,200);assert.equal(me.data.user.email,'fixture@example.invalid');
  assert.equal((await api('/api/create-checkout','POST',{productId:'unavailable-plan'})).response.status,400);
  const order=await api('/api/create-checkout','POST',{productId:'pdt_0NtRkdLOhh4CppcjmyLXS'});assert.equal(order.response.status,200);assert.equal(order.data.checkout_url,'https://checkout.fixture.invalid/fixture');assert.equal(checkout,1);
  assert.deepEqual((await api('/api/orders')).data,{orders:[]});assert.equal((await api('/api/me/plan')).data.customer,null);
  assert.equal(db.prepare('SELECT count(*) n FROM orders').get().n,0);
 }finally{global.fetch=originalFetch;db.close();rmSync(tmp,{recursive:true,force:true});}
});
