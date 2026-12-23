const {chromium}=require('playwright'), fs=require('node:fs'), http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../out');const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain'};
let row,writes,checkout=0;
const reset=()=>{row={id:'fixture-stock-slot',slot:1,bought:'2026-12-21',plan:'1 month',state:'unassigned',reference:null,revealed:false};writes=0;};
reset();
const server=http.createServer(async(req,res)=>{
 const route=new URL(req.url,'http://localhost').pathname;
 if(route.startsWith('/api/')){
  res.setHeader('Content-Type','application/json');
  if(route==='/api/admin/auth/status')return res.end('{"authenticated":true}');
  if(route==='/api/admin/supplier-research')return res.end('{"configured":true,"offers":{}}');
  if(route==='/api/admin/supplier-operations')return res.end(JSON.stringify({updatedAt:new Date().toISOString(),connections:{},rows:[]}));
  if(route==='/api/admin/climax-stock'){
   if(req.method==='GET')return res.end(JSON.stringify({configured:true,rows:[row],retiredAssignments:0}));
   writes++;let raw='';for await(const c of req)raw+=c;const x=JSON.parse(raw);
   assert.equal(x.id,row.id);
   if(x.action==='reserve'){assert(x.confirmed);row.state='reserved';row.reference=x.reference;}
   if(x.action==='reveal'){assert.equal(row.state,'reserved');row.revealed=true;return res.end(JSON.stringify({username:'fixture-account',password:'fixture-secret'}));}
   if(x.action==='deliver'){assert(x.confirmed);assert(row.revealed);row.state='delivered';}
   return res.end('{"ok":true}');
  }
  if(route==='/api/create-checkout')checkout++;
  res.statusCode=401;return res.end('{}');
 }
 let f=path.resolve(root,'.'+route);if(f!==root&&!f.startsWith(root+'/')){res.statusCode=403;return res.end();}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');if(!fs.existsSync(f)){res.statusCode=404;return res.end();}
 res.setHeader('Content-Type',mime[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
try{for(const width of [1440,390]){reset();const c=await browser.newContext({viewport:{width,height:900},locale:'en-US',serviceWorkers:'block'});const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));await c.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
 await p.goto(origin+'/');await p.getByRole('heading',{name:'Android App · 1 Month'}).waitFor({state:'visible'});await p.getByRole('heading',{name:'Android App · 1 Month'}).locator('..').getByRole('link').click();await p.waitForURL('**/pricing/?plan=android-app-monthly');const finder=p.getByRole('region',{name:'Find your VPN',exact:true});await finder.getByLabel('Where will you use it?').selectOption('TZ');await finder.getByLabel('Your main device').selectOption('android');await finder.getByRole('button',{name:'Continue',exact:true}).click();await finder.getByRole('button',{name:'Show my matches',exact:true}).click();const card=p.locator('[data-plan="android-app-monthly"]');await card.getByRole('link',{name:'Request Android access'}).click();await p.waitForURL(u=>u.pathname.replace(/\/$/,'')==='/support'&&u.searchParams.get('plan')==='android-app-monthly');await p.locator('textarea').waitFor();assert.match(await p.locator('textarea').inputValue(),/one-month Android app login/);assert.equal(checkout,0);
 await p.goto(origin+'/admin/climax/');const area=p.getByRole('region',{name:'Climax account inventory'});await area.getByText('Credential stock loaded securely').waitFor();assert.equal(await area.getByLabel('Password',{exact:true}).count(),0);
 await area.getByLabel('Choose an account slot').selectOption(row.id);await area.getByLabel('Order or customer reference (not credentials)').fill('ORDER-01');await area.getByRole('checkbox').check();await area.getByRole('button',{name:'Reserve account'}).click();await area.getByRole('button',{name:'Reveal selected login'}).waitFor();await area.getByRole('button',{name:'Reveal selected login'}).click();await area.getByLabel('Password',{exact:true}).waitFor();assert.equal(await area.getByLabel('Password',{exact:true}).inputValue(),'fixture-secret');await area.getByRole('button',{name:'Hide login'}).click();assert.equal(await area.getByLabel('Password',{exact:true}).count(),0);await area.getByRole('checkbox').check();await area.getByRole('button',{name:'Mark delivered'}).click();await area.getByText('Delivered. This slot is locked against reuse.').waitFor();assert.equal(writes,3);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);await c.close();console.log('PASS public inquiry, prefilled support, secure reserve/reveal/hide/deliver at '+width);
}}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
