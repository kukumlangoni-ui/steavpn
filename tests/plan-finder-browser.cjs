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
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try {for(const width of [1440,768,390]){
  const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block',locale:'en-US'});
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:/Your VPN/}).waitFor();
  const finder=page.getByRole('region',{name:'Find your VPN',exact:true});
  await finder.getByLabel('Where will you use it?').selectOption('TZ');
  await finder.getByRole('button',{name:'Android',exact:true}).click();
  await finder.getByLabel('How many devices?').selectOption('2');
  if(process.env.SCREENSHOT_DIR){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'finder-home-'+width+'.png')});}
  await finder.getByRole('button',{name:'Continue',exact:true}).click();
  await finder.getByRole('button',{name:'Subscription link',exact:true}).click();
  await finder.getByRole('button',{name:'Unlimited data',exact:true}).click();
  await finder.getByRole('button',{name:'Continue',exact:true}).click();
  await finder.getByRole('button',{name:'7 days',exact:true}).click();
  await finder.getByRole('button',{name:'Show my matches',exact:true}).click();
  await page.waitForURL('**/pricing/?match=1');await page.getByRole('heading',{name:'Unlimited Link · 7 days',exact:true}).waitFor();
  assert.equal(await page.locator('article[data-plan]').count(),1);
  assert.equal(await page.getByRole('button',{name:'Continue to checkout',exact:true}).count(),0);
  assert.equal(checkoutRequests.length,0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'match overflow');
  if(process.env.SCREENSHOT_DIR){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'finder-match-'+width+'.png')});}
  await page.getByRole('button',{name:'Browse all plans',exact:true}).click();
  await page.locator('[data-plan="lite-monthly"]').waitFor();
  await page.getByRole('button',{name:'Yearly',exact:true}).click();
  assert.equal(await page.locator('article[data-plan]').count(),3);
  await page.getByRole('button',{name:'All',exact:true}).click();
  assert.equal(await page.locator('article[data-plan]').count(),17);
  if(process.env.SCREENSHOT_DIR){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'finder-pricing-'+width+'.png')});}
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'pricing overflow');
  await page.locator('[data-plan="lite-monthly"]').getByRole('button',{name:'Continue to checkout'}).click();
  await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').count(),0);
  assert.deepEqual(errs,[]);
  if(width===1440){
   await page.locator('[data-plan="lite-monthly"]').getByRole('button',{name:'Continue to checkout'}).click();
   await page.getByRole('dialog').getByRole('button',{name:'Continue to checkout'}).click();
   await page.waitForURL('**/success/?test=1');
   assert.deepEqual(checkoutRequests,[{productId:'pdt_0NtRkdLOhh4CppcjmyLXS'}]);checkoutRequests=[];
  }
  await page.close();console.log('PASS home finder, no-charge planned recommendation, filter and checkout dialog at '+width);
 }
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN',serviceWorkers:'block'});
 await page.goto(origin+'/?lang=zh-CN');await page.getByRole('heading',{name:/你的 VPN/}).waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.close();console.log('PASS localized mobile homepage');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
