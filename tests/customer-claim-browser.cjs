// Actual Worker + isolated SQLite and mock email, never production or customer data.
const {chromium}=require('playwright');
const {DatabaseSync}=require('node:sqlite');
const {buildSync}=require('esbuild');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../out'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'stea-customer-claim-'));
const db=new DatabaseSync(':memory:');
for(const f of ['0001_init.sql','0002_trusted_devices.sql','0003_users_email_verified.sql'])db.exec(fs.readFileSync(path.resolve(__dirname,'../migrations',f),'utf8'));
db.exec('CREATE TABLE otp_codes (email TEXT PRIMARY KEY, code TEXT NOT NULL, expires_at INTEGER NOT NULL); CREATE TABLE customers (id TEXT PRIMARY KEY, email TEXT, name TEXT, phone TEXT, plan_name TEXT, start_date TEXT, due_date TEXT, status TEXT, vpn_link TEXT, notes TEXT, last_reminder_sent TEXT, created_at TEXT DEFAULT (datetime(\'now\')));');
db.exec(fs.readFileSync(path.resolve(__dirname,'../migrations/0005_manual_suppliers.sql'),'utf8'));
db.exec(fs.readFileSync(path.resolve(__dirname,'../migrations/0006_climax_stock.sql'),'utf8'));
class Statement{
 constructor(sql,values=[]){this.sql=sql;this.values=values}
 bind(...values){return new Statement(this.sql,values)}
 async first(){return db.prepare(this.sql).get(...this.values)||null}
 async all(){return {success:true,results:db.prepare(this.sql).all(...this.values)}}
 async run(){return {success:true,meta:{changes:Number(db.prepare(this.sql).run(...this.values).changes)}}}
}
const stockFixtures=Array.from({length:30},(_,i)=>({username:'stock-demo-user-'+(i+1),password:'stock-demo-secret-'+(i+1),plan:'1 month',bought:'2026-12-21',status:'unused'}));
const env={CLIMAX_STOCK_JSON:JSON.stringify(stockFixtures),AUTH_SECRET:'isolated-customer-claim-fixture-only-0123456789',ADMIN_API_TOKEN:'fixture-admin-only',RESEND_API_KEY:'fixture-not-a-real-key',DB:{prepare:s=>new Statement(s),batch:async ss=>{db.exec('BEGIN');try{let r=[];for(const s of ss)r.push(await s.run());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}}};
buildSync({entryPoints:[path.resolve(__dirname,'../worker/index.ts')],bundle:true,platform:'node',format:'cjs',outfile:path.join(tmp,'worker.cjs')});
const worker=require(path.join(tmp,'worker.cjs')).default;
const mail=new Set();global.fetch=async(url,opts)=>{assert.equal(String(url),'https://api.resend.com/emails');let b=JSON.parse(opts.body);mail.add(b.to[0]);return new Response('{}',{status:200})};
async function api(route,method='GET',body,headers={}){
 const r=await worker.fetch(new Request('https://fixture.invalid'+route,{method,headers:{'content-type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{})}),env);
 return {status:r.status,data:await r.json(),cookie:r.headers.getSetCookie().map(v=>v.split(';')[0]).join('; '),cache:r.headers.get('cache-control')};
}
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
const server=http.createServer(async(req,res)=>{try{
 let u=new URL(req.url,'http://localhost'),route=u.pathname;
 if(route.startsWith('/api/')){
  let body='';for await(const chunk of req)body+=chunk;const headers=new Headers();for(const[k,v]of Object.entries(req.headers))if(typeof v==='string')headers.set(k,v);
  if(headers.has('origin'))headers.set('origin','https://fixture.invalid');
  const r=await worker.fetch(new Request('https://fixture.invalid'+req.url,{method:req.method,headers,...(body?{body}:{})}),env);
  res.statusCode=r.status;r.headers.forEach((v,k)=>{if(k!=='set-cookie')res.setHeader(k,v)});let cookies=r.headers.getSetCookie();if(cookies.length)res.setHeader('Set-Cookie',cookies);return res.end(await r.text());
 }
 let f=path.join(root,decodeURIComponent(route));if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');if(!fs.existsSync(f)){res.statusCode=404;return res.end()};res.setHeader('Content-Type',mime[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
 }catch(e){console.error(e);res.statusCode=500;res.end('fixture server error')}});
const customerA={email:'first@example.invalid',name:'Demo Customer',plan_name:'1 TB demo',status:'Active',start_date:'2026-12-23',due_date:'2027-12-23',vpn_link:'https://demo.invalid/first-private-test-link',access_method:'link'};
const customerB={...customerA,email:'second@example.invalid',name:'Other Demo',vpn_link:'https://demo.invalid/second-private-test-link'};
const customerC={...customerA,email:'admin-created@example.invalid',name:'Admin Created Demo',vpn_link:'https://demo.invalid/admin-created-private-test-link'};
const otp=email=>db.prepare('SELECT code FROM otp_codes WHERE email=?').get(email)?.code;
(async()=>{
 for(const customer of [customerA,customerB])assert.equal((await api('/api/admin/customers','POST',customer,{authorization:'Bearer '+env.ADMIN_API_TOKEN})).status,201);
 assert.equal((await api('/api/me/plan')).status,401);
 const preclaim='Unverified-Fake-Password',password='Real-Customer-Password';
 assert.equal((await api('/api/auth/signup','POST',{email:customerA.email,password:preclaim})).status,200);
 assert.equal((await api('/api/auth/login','POST',{email:customerA.email,password:preclaim})).status,401);
 assert.equal((await api('/api/auth/verify-otp','POST',{email:customerA.email,code:otp(customerA.email)==='000000'?'111111':'000000',password:preclaim})).status,401);
 const requestB=await api('/api/auth/request-code','POST',{email:customerB.email});assert.equal(requestB.status,200);
 let codeB=otp(customerB.email),signedB=await api('/api/auth/verify-otp','POST',{email:customerB.email,code:codeB,rememberDevice:false});assert.equal(signedB.status,200);
 assert.equal((await api('/api/auth/verify-otp','POST',{email:customerB.email,code:codeB})).status,401);
 const planB=await api('/api/me/plan','GET',undefined,{cookie:signedB.cookie});assert.equal(planB.data.customer.vpn_link,customerB.vpn_link);assert.equal(planB.cache,'no-store');assert(!JSON.stringify(planB.data).includes(customerA.vpn_link));
 console.log('PASS unauthenticated access blocked, preclaim rejected, OTP single use, customer B isolated');
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const admin=await b.newContext({viewport:{width:1440,height:900},timezoneId:'UTC',serviceWorkers:'block',extraHTTPHeaders:{authorization:'Bearer '+env.ADMIN_API_TOKEN}});
  await admin.addInitScript(()=>{localStorage.setItem('stea-locale','en');sessionStorage.setItem('stea-vpn-splash-shown','1')});await admin.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  const ap=await admin.newPage();await ap.goto(origin+'/admin/customers/');await ap.getByRole('button',{name:'New Customer',exact:true}).click();
  const af=ap.locator('#customer-form');await af.getByLabel('Name',{exact:true}).fill(customerC.name);await af.getByLabel('Email',{exact:true}).fill(customerC.email);
  await af.getByRole('button',{name:'Generate password',exact:true}).click();const initial=await af.getByLabel('Initial login password (optional)').inputValue();assert(initial.length>=16);
  await af.locator('input[list=customer-plan-options]').fill(customerC.plan_name);await af.getByLabel('VPN link',{exact:false}).fill(customerC.vpn_link);
  await ap.getByRole('button',{name:'Add Customer',exact:true}).click();await ap.getByText('Customer saved. Password sign-in ready; no email sent.').waitFor();assert(!mail.has(customerC.email));
  const record=db.prepare('SELECT id FROM customers WHERE email=?').get(customerC.email);assert(record);
  assert.equal((await api('/api/admin/customers/'+record.id,'PATCH',{name:customerC.name,initial_password:'Different-Password'},{authorization:'Bearer '+env.ADMIN_API_TOKEN})).status,409);
  assert.equal((await api('/api/auth/login','POST',{email:customerC.email,password:'Different-Password'})).status,401);
  // Existing account password replacement: the clipped modal now has an independently
  // scrollable body and a fixed header/footer, and the password-only action is explicit.
  await ap.locator('tr').filter({hasText:customerC.email}).getByRole('button',{name:'Edit'}).click();
  const dlg=ap.getByRole('dialog');await dlg.waitFor();const bounds=await dlg.evaluate(el=>({outer:el.getBoundingClientRect().height,inner:el.firstElementChild.getBoundingClientRect().height,viewport:innerHeight,header:el.firstElementChild.firstElementChild.getBoundingClientRect().top,footer:el.firstElementChild.lastElementChild.getBoundingClientRect().bottom,scroll:el.querySelector('[data-modal-body]').scrollHeight>el.querySelector('[data-modal-body]').clientHeight}));
  assert(bounds.header>=0&&bounds.footer<=bounds.viewport&&bounds.inner<=bounds.viewport&&bounds.scroll);
  const renewed='New-Demo-Password-782';await af.getByLabel('Initial login password (optional)').fill(renewed);
  await af.getByRole('button',{name:'Save password',exact:true}).click();await af.getByText('This email already has an account. Confirm password replacement or leave it blank.',{exact:true}).waitFor();
  await af.getByRole('checkbox',{name:/If this email already has an account/}).check();await af.getByRole('button',{name:'Save password',exact:true}).click();await af.getByText('Password saved. The customer can sign in now.',{exact:true}).waitFor();
  assert.equal((await api('/api/auth/login','POST',{email:customerC.email,password:initial})).status,401);
  assert.equal((await api('/api/auth/login','POST',{email:customerC.email,password:renewed})).status,200);
  assert(!mail.has(customerC.email));assert.equal(db.prepare('SELECT vpn_link FROM customers WHERE id=?').get(record.id).vpn_link,customerC.vpn_link);
  await dlg.getByRole('button',{name:'Close'}).click();
  console.log('PASS tall admin modal bounded, direct password replacement confirmed and persisted, no email or plan mutation');
  await ap.goto(origin+'/admin/climax/');await ap.locator('[data-stock-slot="1"]').waitFor();assert.equal(await ap.locator('[data-stock-slot]').count(),30);assert.equal(await ap.getByText(stockFixtures[0].password,{exact:true}).count(),0);
  await ap.locator('[data-stock-slot="1"]').getByRole('button',{name:'Details'}).click();await ap.getByRole('button',{name:'Inspect unused login'}).click();await ap.getByLabel('Password',{exact:true}).waitFor();assert.equal(await ap.getByLabel('Password',{exact:true}).inputValue(),stockFixtures[0].password);await ap.getByRole('button',{name:'Hide login'}).click();
  await ap.locator('[data-stock-slot="1"]').getByRole('link',{name:'Assign',exact:true}).click();
  await ap.getByRole('dialog').waitFor();const cf=ap.locator('#customer-form');await cf.getByLabel('Name',{exact:true}).fill('Climax Demo');await cf.getByLabel('Email',{exact:true}).fill('climax-demo@example.invalid');await cf.getByLabel('Initial login password (optional)').fill('Climax-Portal-Password-1');await cf.getByRole('checkbox',{name:/I confirmed the supplier/}).check();
  await ap.getByRole('button',{name:'Add Customer',exact:true}).click();await ap.waitForURL(u=>u.pathname.replace(/\/$/, '')==='/admin/supplier-operations'&&u.searchParams.has('customer'));const cId=new URL(ap.url()).searchParams.get('customer');
  await ap.getByRole('button',{name:'Reveal selected login'}).click();assert.equal(await ap.getByLabel('Password',{exact:true}).inputValue(),stockFixtures[0].password);
  await ap.getByRole('checkbox',{name:/I have delivered/}).check();await ap.getByRole('button',{name:'Mark delivered'}).click();await ap.getByText('Delivered. This slot is locked against reuse.').waitFor();
  assert.equal(db.prepare('SELECT status FROM customers WHERE id=?').get(cId).status,'Active');
  const climax=await api('/api/auth/login','POST',{email:'climax-demo@example.invalid',password:'Climax-Portal-Password-1'});assert.equal(climax.status,200);
  const login=await api('/api/me/climax-login','GET',undefined,{cookie:climax.cookie});assert.equal(login.status,200);assert.equal(login.data.password,stockFixtures[0].password);assert.equal((await api('/api/me/climax-login','GET',undefined,{cookie:signedB.cookie})).status,404);assert(!JSON.stringify(db.prepare('SELECT * FROM climax_stock_assignments').all()).includes(stockFixtures[0].password));
  console.log('PASS 30-slot inventory, private inspect, one-click new customer reservation, delivery activates matching customer, authenticated credential isolation');
  await admin.close();
  const direct=await b.newContext({viewport:{width:390,height:844},serviceWorkers:'block',permissions:['clipboard-read','clipboard-write']});await direct.addInitScript(()=>{localStorage.setItem('stea-locale','en');sessionStorage.setItem('stea-vpn-splash-shown','1')});await direct.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  const dp=await direct.newPage();await dp.goto(origin+'/dashboard/');await dp.getByRole('heading',{name:'Customer Login'}).waitFor();assert.equal(new URL(dp.url()).pathname,'/dashboard/');
  for (const width of [1440,390]) {
    await dp.setViewportSize({width,height:900});
    for(const theme of ['light','dark']){
      await dp.evaluate(t=>document.documentElement.setAttribute('data-theme',t),theme);
      const rect=await dp.locator('[data-dashboard-auth] section > div').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,view:document.documentElement.clientWidth,display:getComputedStyle(el.parentElement).display,overflow:document.documentElement.scrollWidth}));
      assert(Math.abs((rect.left+rect.right)/2-rect.view/2)<2,JSON.stringify(rect));
      assert.equal(rect.display,'flex');assert(rect.overflow<=rect.view+1);
    }
  }
  await dp.setViewportSize({width:390,height:844});console.log('PASS dashboard login is centered on desktop/mobile in both themes');
  await dp.getByLabel('Email',{exact:true}).fill(customerC.email);await dp.getByLabel('Your password').fill(renewed);await dp.getByRole('button',{name:'Sign in',exact:true}).click();await dp.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();await dp.getByText(customerC.name,{exact:true}).waitFor();await dp.getByText(customerC.vpn_link,{exact:true}).waitFor();
  assert(!mail.has(customerC.email));assert.equal(await dp.getByText(customerA.vpn_link,{exact:true}).count(),0);
  assert.equal(await dp.getByRole('link',{name:'Open VPN Access'}).count(),0);
  assert.equal(await dp.locator('[data-dashboard-setup-clients] a').count(),3);
  for(const id of ['ios','android','macos'])assert.equal(await dp.locator('[data-dashboard-setup-clients] a[href="/guide/'+id+'/"]').count(),1);
  assert.equal(await dp.getByText('Currently active',{exact:true}).count(),1);
  assert.equal(await dp.getByText('1 TB',{exact:true}).count(),2);
  assert(await dp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  // Manual customers have no order rows. Focus/visibility refreshes previously
  // removed the plan card and replaced it with a spinner on each event.
  await dp.evaluate(()=>{window.__planCard=document.querySelector('[data-dashboard-setup-clients]');});
  let refreshCalls=0;let failPlan=true;
  await dp.route('**/api/orders',async r=>{refreshCalls++;await new Promise(resolve=>setTimeout(resolve,400));await r.continue();});
  await dp.route('**/api/me/plan',async r=>{await new Promise(resolve=>setTimeout(resolve,400));if(failPlan)await r.fulfill({status:503,contentType:'application/json',body:'{"error":"temporary"}'});else await r.continue();});
  await dp.waitForTimeout(1600);
  await dp.evaluate(()=>{window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));});
  await dp.waitForTimeout(100);
  assert.equal(await dp.getByText(customerC.vpn_link,{exact:true}).count(),1);
  await dp.getByText('Could not refresh all account details.',{exact:false}).waitFor();
  assert.equal(refreshCalls,1);assert(await dp.evaluate(()=>window.__planCard===document.querySelector('[data-dashboard-setup-clients]')));
  failPlan=false;await dp.getByRole('button',{name:'Retry',exact:true}).click();await dp.getByText('Could not refresh all account details.',{exact:false}).waitFor({state:'hidden'});
  assert(await dp.evaluate(()=>window.__planCard===document.querySelector('[data-dashboard-setup-clients]')));
  await dp.setViewportSize({width:1440,height:900});assert(await dp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await dp.setViewportSize({width:390,height:844});
  console.log('PASS manual dashboard plan count and allowance, three guide cards, stable card during duplicate focus and transient error, retry recovery');
  await dp.getByRole('button',{name:'Copy VPN access link'}).click();assert.equal(await dp.evaluate(()=>navigator.clipboard.readText()),customerC.vpn_link);await direct.close();
  console.log('PASS real admin add/generate password -> direct customer sign-in -> own plan + link + copy; no email sent');
  const c=await b.newContext({viewport:{width:390,height:844},serviceWorkers:'block',permissions:['clipboard-read','clipboard-write']});await c.addInitScript(()=>{localStorage.setItem('stea-locale','en');sessionStorage.setItem('stea-vpn-splash-shown','1')});await c.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());let p=await c.newPage();
  await p.goto(origin+'/register/');await p.getByLabel('Email',{exact:true}).fill('FIRST@example.invalid');await p.getByLabel('Password (8–72 characters)').fill(password);await p.getByRole('button',{name:'Continue',exact:true}).click();
  await p.getByLabel('6-digit code').waitFor();assert(mail.has(customerA.email));const codeA=otp(customerA.email);assert(/^\d{6}$/.test(codeA));await p.getByLabel('6-digit code').fill(codeA);await p.getByRole('button',{name:/verify|sign in/i}).last().click();
  await p.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();await p.getByText(customerA.name,{exact:true}).waitFor();await p.getByText(customerA.vpn_link,{exact:true}).waitFor();assert.equal(await p.getByText(customerB.vpn_link,{exact:true}).count(),0);
  await p.getByRole('button',{name:'Copy VPN access link'}).click();assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),customerA.vpn_link);
  assert.equal((await api('/api/auth/verify-otp','POST',{email:customerA.email,code:codeA,password:preclaim})).status,401);
  assert.equal((await api('/api/auth/login','POST',{email:customerA.email,password:preclaim})).status,401);
  await c.clearCookies();await p.goto(origin+'/login/');await p.getByRole('button',{name:'Password',exact:true}).click();await p.getByLabel('Email',{exact:true}).fill(customerA.email);await p.getByLabel('Your password').fill('Wrong-Password');await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.getByText('Invalid email or password.',{exact:true}).waitFor();
  await p.getByLabel('Your password').fill(password);await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();await p.getByText(customerA.vpn_link,{exact:true}).waitFor();assert.equal(await p.getByText(customerB.vpn_link,{exact:true}).count(),0);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  console.log('PASS admin customer -> registration with own password -> verified email -> dashboard name/plan/link -> copy -> returning password sign-in, wrong and other account rejected');
  await c.close();
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server.close();db.close();fs.rmSync(tmp,{recursive:true,force:true})});
