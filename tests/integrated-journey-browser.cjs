const {chromium}=require('playwright');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../out');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain'};
const apiLog=[];let authed=false;
const user={id:'fixture-user',email:'fixture@example.invalid',role:'customer'};
const server=http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://localhost');let route=u.pathname;
 if(route.startsWith('/api/')){
  let raw='';for await(const c of req)raw+=c;let body={};try{body=JSON.parse(raw)}catch{};apiLog.push({route,method:req.method});
  res.setHeader('content-type','application/json');
  const json=(status,data)=>{res.statusCode=status;res.end(JSON.stringify(data));};
  if(route==='/api/plan-controls')return json(200,{plans:[{planId:'lite-monthly',amountMinor:599,mode:'legacy',revision:0},{planId:'basic-monthly',amountMinor:999,mode:'legacy',revision:0},{planId:'advanced-monthly',amountMinor:1499,mode:'legacy',revision:0},{planId:'3-months',amountMinor:2799,mode:'legacy',revision:0},{planId:'pro-yearly',amountMinor:4999,mode:'legacy',revision:0},{planId:'ultra-yearly',amountMinor:8999,mode:'legacy',revision:0},{planId:'enterprise-yearly',amountMinor:14999,mode:'legacy',revision:0},{planId:'data-saver',amountMinor:6999,mode:'legacy',revision:0}]});if(route==='/api/auth/me')return json(authed?200:401,authed?{user}:{error:'Not authenticated'});
  if(route==='/api/auth/signup'){assert.equal(body.email,user.email);assert.ok(body.password.length>=8);return json(200,{otp_required:true,email:user.email});}
  if(route==='/api/auth/request-code')return json(200,{otp_required:true,email:user.email});
  if(route==='/api/auth/verify-otp'){assert.equal(body.code,'123456');authed=true;return json(200,{user});}
  if(route==='/api/auth/logout'){authed=false;return json(200,{ok:true});}
  if(route==='/api/create-checkout'){assert.equal(authed,true);assert.equal(body.productId,'pdt_0NtRkdLOhh4CppcjmyLXS');return json(200,{checkout_url:'/success/?fixture=1'});}
  if(route==='/api/orders')return json(authed?200:401,authed?{orders:[]}:{error:'Not authenticated'});
  if(route==='/api/me/plan')return json(authed?200:401,authed?{email:user.email,customer:null}:{error:'Not authenticated'});
  return json(404,{error:'Not found.'});
 }
 let f=path.resolve(root,'.'+decodeURIComponent(route));if(!f.startsWith(root+'/')&&f!==root){res.statusCode=403;return res.end();}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory()){if(!route.endsWith('/')){res.writeHead(307,{Location:route+'/'+u.search});return res.end();}f=path.join(f,'index.html');}
 if(!fs.existsSync(f)&&fs.existsSync(f+'.html'))f+='.html';
 if(!fs.existsSync(f)){res.statusCode=404;f=path.join(root,'404.html');}
 res.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
 for(const width of [1440,390]){
   authed=false;apiLog.length=0;
   const c=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',locale:'en-US'});
   await c.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
   const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.goto(origin+'/');
   await p.waitForFunction(()=>sessionStorage.getItem('stea-vpn-splash-shown')==='1');
   await p.locator('[data-stea-splash]').waitFor({state:'hidden'});
   await p.locator('#home').getByRole('link',{name:'Find my VPN'}).click();
   const finder=p.getByRole('region',{name:'Find your VPN',exact:true});
   await finder.getByRole('button',{name:/Short trip/}).click();
   await finder.getByLabel('Where will you use it?').selectOption('TZ');
   await finder.getByLabel('Your main device').selectOption('android');
   await finder.getByRole('button',{name:'Continue',exact:true}).click();
   await finder.getByRole('button',{name:'Show my matches'}).click();
   await p.waitForURL('**/pricing/?match=1');
   const plan=p.locator('[data-plan="lite-monthly"]');
   await plan.getByRole('button',{name:'Continue to checkout'}).click();
   await p.getByRole('dialog').getByRole('button',{name:'Continue to checkout'}).click();
   await p.waitForURL('**/login/**');
   assert.equal(new URL(p.url()).searchParams.get('next'),'/pricing/?match=1');
   await p.getByRole('link',{name:'Create an account'}).click();
   await p.getByRole('heading',{name:'Create your account'}).waitFor();
   await p.getByLabel('Email',{exact:true}).fill(user.email);
   await p.getByLabel('Password (8–72 characters)').fill('fixture-only-safe');
   await p.getByRole('button',{name:'Continue',exact:true}).click();
   await p.getByLabel('6-digit code').fill('123456');
   await p.getByRole('button',{name:/verify|sign in|continue/i}).last().click();
   await p.waitForURL('**/pricing/?match=1');
   await p.getByText('Short trip ·',{exact:false}).first().waitFor();
   await p.locator('[data-plan="lite-monthly"]').getByRole('button',{name:'Continue to checkout'}).click();
   await p.getByRole('dialog').getByRole('button',{name:'Continue to checkout'}).click();
   await p.waitForURL('**/success/?fixture=1');
   await p.getByRole('link',{name:'Open my dashboard'}).click();
   await p.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
   assert.equal(await p.getByText(user.email,{exact:true}).count(),1);
   assert.equal(apiLog.filter(x=>x.route==='/api/create-checkout').length,1);
   for(const route of ['/','/pricing/','/vpn-for-china/','/websites/','/servers/','/guide/','/guide/ios/','/guide/android/','/guide/windows/','/guide/macos/','/guide/linux/','/download/','/faq/','/support/','/about/','/privacy/','/terms/']){
    const resp=await p.goto(origin+route,{waitUntil:'domcontentloaded'});assert.equal(resp.status(),200,route);
    await p.waitForFunction(()=>document.querySelector('h1')!==null);
    await p.waitForTimeout(250);
    const expected='https://steavpn.stea.africa'+route;
    assert.deepEqual(await p.locator('head link[rel=canonical]').evaluateAll(e=>e.map(x=>x.href)),[expected],route);
    assert.equal(await p.locator('head meta[name=description]').count(),1,route);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route+' overflow '+width);
   }
   for(const route of ['/dashboard/orders/','/dashboard/referrals/','/dashboard/settings/','/checkout/lite-monthly/','/trial/','/reset-password/','/change-password/']){
    await p.goto(origin+route);await p.waitForTimeout(150);
    assert.equal(await p.locator('head meta[name=robots]').getAttribute('content'),'noindex, nofollow',route);
   }
   assert.deepEqual(errors,[]);await c.close();
   console.log('PASS full public + new customer registration, matched checkout, dashboard, private metadata at '+width);
 }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
