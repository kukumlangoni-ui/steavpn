// Optional browser smoke test: run with Playwright available and a built out/ directory.
const {chromium}=require('playwright');
const fs=require('fs'), http=require('http'), path=require('path'), assert=require('node:assert/strict');
const out=path.resolve(__dirname,'..','out');
let saved;
const fixture={id:'fake-paid-order',email:'fixture@example.invalid',plan_name:'Monthly',plan_code:null,status:'paid',vpn_link:null,amount_cents:1999,currency:'CNY',created_at:'2026-12-21',dodo_payment_id:null};
const server=http.createServer(async (req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
 if(pathname.startsWith('/api/')){
   res.setHeader('content-type','application/json');
   if(pathname==='/api/admin/auth/status')return res.end(JSON.stringify({authenticated:true}));
   if(pathname==='/api/admin/orders')return res.end(JSON.stringify({orders:[fixture]}));
   if(pathname==='/api/admin/customers')return res.end(JSON.stringify({customers:[]}));
   if(pathname==='/api/admin/orders/fake-paid-order/fulfill'){
      let body='';for await(const chunk of req)body+=chunk;saved=JSON.parse(body);return res.end(JSON.stringify({ok:true}));
   }
   res.statusCode=404;return res.end('{}');
 }
 let name=path.resolve(out,'.'+pathname);if(!name.startsWith(out+'/') && name!==out){res.statusCode=403;return res.end();}
 if(fs.existsSync(name)&&fs.statSync(name).isDirectory())name=path.join(name,'index.html');
 if(!fs.existsSync(name)){res.statusCode=404;return res.end();}
 const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
 res.setHeader('content-type',mime[path.extname(name)]||'application/octet-stream');fs.createReadStream(name).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
 browser=await chromium.launch({...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}),args:['--no-sandbox','--disable-dev-shm-usage'],headless:true});
 for (const viewport of [{width:1440,height:900},{width:390,height:844}]){
 const page=await browser.newPage({viewport,serviceWorkers:'block'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/admin/suppliers/');
 await page.getByRole('heading',{name:'VPN suppliers',exact:true}).waitFor();
 await page.getByRole('button',{name:'Activated suppliers',exact:true}).click();
 await page.getByRole('heading',{name:'Climax VPN',exact:true}).waitFor();
 await page.getByRole('button',{name:'Available suppliers',exact:true}).click();
 await page.getByLabel('Platform',{exact:true}).selectOption('iOS');
 await page.getByRole('heading',{name:'EnovaVPN'}).waitFor();
 assert.equal(await page.getByRole('heading',{name:'Climax VPN',exact:true}).count(),0);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'suppliers horizontal overflow');
 await page.goto(origin+'/admin/orders/');
 await page.getByRole('button',{name:'Fulfill Order'}).click();
 await page.locator('select').filter({has:page.locator('option[value="climax"]')}).selectOption('climax');
 await page.getByText('I verified resale permission', {exact:false}).waitFor();
 await page.getByRole('button',{name:'Mark as Fulfilled'}).click();
 await page.getByText('Confirm the tested, authorized app login was delivered separately.').waitFor();
 assert.equal(saved,undefined);
 await page.getByRole('checkbox').check();
 await page.getByRole('button',{name:'Mark as Fulfilled'}).click();
 await page.getByText('Order fulfilled').waitFor();
 assert.equal(saved.supplier_id,'climax');assert.equal(saved.access_method,'app');assert.equal(saved.vpn_link,'');assert.equal(saved.manual_handoff_confirmed,true);
 saved=undefined;assert.deepEqual(errors,[]);
 await page.close(); console.log('PASS directory, platform filter, app selection and explicit handoff at '+viewport.width+'px');
 }
 } finally {if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
