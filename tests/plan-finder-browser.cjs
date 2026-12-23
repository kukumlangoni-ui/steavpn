const {chromium}=require('playwright');const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..','out');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain'};
let checkoutRequests=[];
const server=http.createServer(async(req,res)=>{
 const route=new URL(req.url,'http://localhost').pathname;
 if(route.startsWith('/api/')){
  res.setHeader('content-type','application/json');
  if(route==='/api/plan-controls')return res.end(JSON.stringify({plans:[{planId:'lite-monthly',amountMinor:599,mode:'legacy',revision:0},{planId:'basic-monthly',amountMinor:999,mode:'legacy',revision:0},{planId:'advanced-monthly',amountMinor:1499,mode:'legacy',revision:0},{planId:'3-months',amountMinor:2799,mode:'legacy',revision:0},{planId:'pro-yearly',amountMinor:4999,mode:'legacy',revision:0},{planId:'ultra-yearly',amountMinor:8999,mode:'legacy',revision:0},{planId:'enterprise-yearly',amountMinor:14999,mode:'legacy',revision:0},{planId:'data-saver',amountMinor:6999,mode:'legacy',revision:0}]}));if(route==='/api/auth/me')return res.end(JSON.stringify({authenticated:true,user:{id:'fixture',email:'fixture@example.invalid'}}));
  if(route==='/api/create-checkout'){let b='';for await(const c of req)b+=c;checkoutRequests.push(JSON.parse(b));return res.end(JSON.stringify({checkout_url:'/success/?test=1'}));}
  res.statusCode=404;return res.end('{}');
 }
 let file=path.resolve(root,'.'+decodeURIComponent(route));if(!file.startsWith(root+'/')&&file!==root){res.statusCode=403;return res.end();}
 if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file)&&fs.existsSync(file+'.html'))file+='.html';
 if(!fs.existsSync(file)){res.statusCode=404;return res.end();}
 res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r)); const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try {for(const width of [1440,768,390]){
  const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block',locale:'en-US'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/pricing/');const finder=page.getByRole('region',{name:'Find your VPN',exact:true});await finder.waitFor();
  assert.equal(await page.locator('article[data-plan]').count(),0,'fresh Shop must show only the guide');
  await finder.getByRole('button',{name:/Short trip/}).click();await finder.getByLabel('Where will you use it?').selectOption('CN');await finder.getByLabel('Your main device').selectOption('ios');
  await finder.getByRole('button',{name:'Continue',exact:true}).click();await finder.getByRole('button',{name:'14 days',exact:true}).click();await finder.getByRole('button',{name:'App login',exact:true}).click();
  await finder.getByRole('button',{name:'Show my matches',exact:true}).click();
  await page.getByText('No available plan matches these filters',{exact:true}).waitFor();assert.equal(await page.locator('[data-plan-comparison] article').count(),0);
  assert(await page.locator('[data-plan="app-login-14-planned"]').isVisible());assert.equal(await page.locator('[data-plan="app-login-14-planned"]').getByRole('button').count(),0);
  await page.getByRole('button',{name:'Compare 30-day plans',exact:true}).click();await page.locator('[data-plan="lite-monthly"]').waitFor();
  assert.equal(await page.locator('#plan-finder').count(),0);assert(await page.locator('[data-plan="lite-monthly"]').getByText('Uses a private setup link instead of app sign-in.',{exact:false}).isVisible());assert(await page.locator('[data-plan="lite-monthly"]').getByText('30 days',{exact:true}).isVisible());
  assert.equal(await page.locator('[data-plan="app-login-14-planned"]').count(),0);
  assert(await page.locator('[data-plan="basic-monthly"]').getByText('¥9.99',{exact:true}).isVisible());
  assert(await page.locator('[data-plan="advanced-monthly"]').getByText('¥14.99',{exact:true}).isVisible());
  assert.equal(checkoutRequests.length,0);
  await page.locator('[data-plan="advanced-monthly"]').getByRole('button',{name:'Continue to checkout'}).click();
  await page.getByRole('dialog').getByText('¥14.99',{exact:true}).waitFor();
  assert(await page.getByRole('dialog').getByRole('heading',{name:'Advanced Monthly'}).isVisible());
  await page.keyboard.press('Escape');
  await page.locator('[data-plan="lite-monthly"]').getByRole('button',{name:'Continue to checkout'}).click();await page.getByRole('dialog').waitFor();assert(await page.getByRole('dialog').getByText('Uses a private setup link instead of app sign-in.',{exact:false}).isVisible());
  if(width===1440){await page.getByRole('dialog').getByRole('button',{name:'Continue to checkout'}).click();await page.waitForURL('**/success/?test=1');assert.deepEqual(checkoutRequests,[{productId:'pdt_0NtRkdLOhh4CppcjmyLXS'}]);checkoutRequests=[];await page.goto(origin+'/pricing/?match=1');}
  else{await page.keyboard.press('Escape');}
  await page.reload();await page.getByText('Your recommended plans',{exact:true}).waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.getByRole('button',{name:'Edit preferences',exact:true}).click();await page.getByRole('region',{name:'Find your VPN',exact:true}).waitFor();assert.equal(await page.locator('article[data-plan]').count(),0);
  await page.goto(origin+'/pricing/?plan=android-app-monthly');const android=page.getByRole('region',{name:'Find your VPN',exact:true});await android.waitFor();assert.equal(await page.locator('article[data-plan]').count(),0);
  await page.waitForFunction(()=>document.querySelector('#plan-finder select[aria-label="Your main device"]')?.value==='android');await android.getByLabel('Where will you use it?').selectOption('TZ');await android.getByRole('button',{name:'Continue',exact:true}).click();await android.getByRole('button',{name:'Either works',exact:true}).click();await android.getByRole('button',{name:'Show my matches',exact:true}).click();
  const app=page.locator('[data-plan="android-app-monthly"]');await app.waitFor();assert(await app.getByText('¥12.99',{exact:true}).isVisible());assert.equal(await app.getByRole('button',{name:'Continue to checkout'}).count(),0);assert.equal(await app.getByText('Covers your stay',{exact:true}).count(),0);
  const ids=await page.locator('[data-plan-comparison] article').evaluateAll(cards=>cards.map(x=>x.dataset.plan));
  assert.deepEqual(ids,['lite-monthly','basic-monthly','advanced-monthly']);assert(await page.locator('[data-plan-inquiries] [data-plan="android-app-monthly"]').isVisible());
  assert(await page.getByText('Data allowance: confirm with support').isVisible());
  assert((await page.locator('article[data-plan]').evaluateAll(nodes=>nodes.map(x=>x.dataset.duration))).every(x=>x==='30'));
  await page.locator('#shop-duration').selectOption('90');await page.locator('[data-plan="3-months"]').waitFor();
  assert((await page.locator('article[data-plan]').evaluateAll(nodes=>nodes.map(x=>x.dataset.duration))).every(x=>x==='90'));
  await page.locator('#shop-duration').selectOption('365');await page.locator('[data-plan="pro-yearly"]').waitFor();
  assert((await page.locator('article[data-plan]').evaluateAll(nodes=>nodes.map(x=>x.dataset.duration))).every(x=>x==='365'));
  await page.getByRole('button',{name:'Reset filters'}).click();assert.equal(await page.locator('#shop-duration').inputValue(),'30');
  await page.locator('#shop-data').selectOption('monthly:250');await page.locator('[data-plan="basic-monthly"]').waitFor();
  assert.deepEqual(await page.locator('[data-plan-comparison] article').evaluateAll(nodes=>nodes.map(x=>x.dataset.plan)),['basic-monthly']);
  await page.locator('#shop-price').selectOption('10');await page.locator('#display-currency').selectOption('USD');
  assert(await page.locator('[data-plan="basic-monthly"]').getByText('$1.40',{exact:true}).isVisible());
  await page.reload();await page.locator('[data-plan="basic-monthly"]').waitFor();
  assert.equal(await page.locator('#shop-data').inputValue(),'monthly:250');assert.equal(await page.locator('#display-currency').inputValue(),'USD');
  await page.locator('#display-currency').selectOption('CNY');await page.getByRole('button',{name:'Reset filters'}).click();
  await page.getByRole('button',{name:'Switch to dark theme'}).click();assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  await page.locator('#shop-data').selectOption('unlimited');await page.getByText('No available plan matches these filters',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-plan-comparison] article').count(),0);assert(await page.locator('[data-plan="unlimited-app-30"]').isVisible());assert.equal(await page.locator('[data-plan-inquiries] article').count(),1);
  assert(await page.getByText('May fit · confirm data & device limit',{exact:true}).isVisible());
  const unknown=page.locator('[data-plan-inquiries] [data-plan="android-app-monthly"]');
  assert(await unknown.getByText('Data allowance: confirm with support',{exact:true}).isVisible());
  assert.equal(await unknown.getByRole('button').count(),0);
  assert.equal(await unknown.getByRole('link',{name:'Request Android access'}).getAttribute('href'),'/support/?plan=android-app-monthly');
  assert(await page.evaluate(()=>document.querySelector('#inquiry-options').compareDocumentPosition(document.querySelector('#future-options'))&Node.DOCUMENT_POSITION_FOLLOWING));
  await page.locator('#shop-price').selectOption('10');assert.equal(await page.locator('[data-plan-inquiries] article').count(),0);
  await page.locator('#shop-price').selectOption('20');await unknown.waitFor();
  await page.locator('#shop-duration').selectOption('90');assert.equal(await page.locator('[data-plan-inquiries] article').count(),0);
  await page.locator('#shop-duration').selectOption('30');await unknown.waitFor();
  if(process.env.CAPTURE_INQUIRY){await page.locator('#plans').evaluate(el=>el.scrollIntoView({block:'start'}));await page.waitForTimeout(350);await page.screenshot({path:process.env.CAPTURE_INQUIRY+'-dark-'+width+'.png'});}
  await page.getByRole('button',{name:'Reset filters'}).click();await page.getByRole('button',{name:'Switch to light theme'}).click();
  if(process.env.CAPTURE_COMPARISON){await page.waitForTimeout(350);await page.locator('#plans').evaluate(el=>el.scrollIntoView({block:'start'}));await page.waitForTimeout(350);await page.screenshot({path:process.env.CAPTURE_COMPARISON+'-'+width+'.png'});}
  await page.getByRole('button',{name:'Edit preferences',exact:true}).click();
  const f=page.getByRole('region',{name:'Find your VPN',exact:true});
  await f.getByRole('button',{name:'Continue',exact:true}).click();
  await f.getByRole('button',{name:'App login',exact:true}).click();
  await f.getByRole('button',{name:'Fine-tune my plan (optional)',exact:true}).click();
  await f.getByRole('button',{name:'No data limit',exact:true}).click();
  await f.getByRole('button',{name:'Show my matches',exact:true}).click();
  await page.getByText('No available plan matches these filters',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-plan="android-app-monthly"]').count(),1);assert.equal(await page.locator('[data-plan="lite-monthly"]').count(),0);await page.locator('#shop-price').selectOption('20');
  assert(await page.locator('[data-plan="unlimited-app-30"]').isVisible());
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(width>=1024){await page.getByRole('button',{name:'Change language'}).click();await page.getByRole('option',{name:'简体中文'}).click();}else await page.getByRole('button',{name:'切换到中文'}).click();
  await page.getByText('没有符合筛选条件的可购买套餐',{exact:true}).waitFor();assert(await page.getByText('可能适合 · 请确认流量与设备限制',{exact:true}).isVisible());assert.equal(await page.locator('[data-plan-inquiries] article').count(),1);if(process.env.CAPTURE_INQUIRY){await page.locator('#plans').evaluate(el=>el.scrollIntoView({block:'start'}));await page.waitForTimeout(350);await page.screenshot({path:process.env.CAPTURE_INQUIRY+'-zh-'+width+'.png'});}assert(await page.getByLabel('使用期限').isVisible());assert(await page.getByLabel('流量',{exact:true}).isVisible());
  assert.deepEqual(errors,[]);await page.close();console.log('PASS guided-first shop, iPhone 14-day alternative, planned request, dynamic total and Android quote at '+width);
 }}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
