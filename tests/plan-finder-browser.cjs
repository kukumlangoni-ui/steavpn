const {chromium}=require('playwright');const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..','out');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain'};
let checkoutRequests=[];
const server=http.createServer(async(req,res)=>{
 const route=new URL(req.url,'http://localhost').pathname;
 if(route.startsWith('/api/')){
  res.setHeader('content-type','application/json');
  if(route==='/api/auth/me')return res.end(JSON.stringify({authenticated:true,user:{id:'fixture',email:'fixture@example.invalid'}}));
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
  await finder.getByRole('button',{name:'Show my matches',exact:true}).click();await page.locator('[data-plan="lite-monthly"]').waitFor();
  assert.equal(await page.locator('#plan-finder').count(),0);assert(await page.getByText('Uses a private setup link instead of app sign-in.',{exact:false}).isVisible());assert(await page.getByText('Longer plan covers your requested period. Full price shown.',{exact:false}).isVisible());
  await page.getByText('Planned options matching your request',{exact:true}).click();assert(await page.locator('[data-plan="app-login-14-planned"]').isVisible());assert.equal(await page.locator('[data-plan="app-login-14-planned"]').getByRole('button').count(),0);
  const selector=page.getByLabel('Data, duration and total');await selector.selectOption('basic-monthly');await page.locator('[data-plan="basic-monthly"]').waitFor();assert(await page.locator('[data-plan="basic-monthly"]').getByText('¥9.99',{exact:true}).isVisible());assert.equal(checkoutRequests.length,0);
  await selector.selectOption('lite-monthly');await page.locator('[data-plan="lite-monthly"]').getByRole('button',{name:'Continue to checkout'}).click();await page.getByRole('dialog').waitFor();assert(await page.getByRole('dialog').getByText('Uses a private setup link instead of app sign-in.',{exact:false}).isVisible());
  if(width===1440){await page.getByRole('dialog').getByRole('button',{name:'Continue to checkout'}).click();await page.waitForURL('**/success/?test=1');assert.deepEqual(checkoutRequests,[{productId:'pdt_0NtRkdLOhh4CppcjmyLXS'}]);checkoutRequests=[];await page.goto(origin+'/pricing/?match=1');}
  else{await page.keyboard.press('Escape');}
  await page.reload();await page.getByText('Your recommended plans',{exact:true}).waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.getByRole('button',{name:'Edit preferences',exact:true}).click();await page.getByRole('region',{name:'Find your VPN',exact:true}).waitFor();assert.equal(await page.locator('article[data-plan]').count(),0);
  await page.goto(origin+'/pricing/?plan=android-app-monthly');const android=page.getByRole('region',{name:'Find your VPN',exact:true});await android.waitFor();assert.equal(await page.locator('article[data-plan]').count(),0);
  await page.waitForFunction(()=>document.querySelector('#plan-finder select[aria-label="Your main device"]')?.value==='android');await android.getByLabel('Where will you use it?').selectOption('TZ');await android.getByRole('button',{name:'Continue',exact:true}).click();await android.getByRole('button',{name:'Show my matches',exact:true}).click();
  const app=page.locator('[data-plan="android-app-monthly"]');await app.waitFor();assert(await app.getByText('¥12.99',{exact:true}).isVisible());assert.equal(await app.getByRole('button',{name:'Continue to checkout'}).count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);await page.close();console.log('PASS guided-first shop, iPhone 14-day alternative, planned request, dynamic total and Android quote at '+width);
 }}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
