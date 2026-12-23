const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const root=path.resolve(__dirname,'../out');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain','.jpg':'image/jpeg'};
const server=http.createServer((req,res)=>{
 const route=new URL(req.url,'http://localhost').pathname;
 if(route.startsWith('/api/')){res.statusCode=401;res.setHeader('content-type','application/json');return res.end('{}');}
 let file=path.resolve(root,'.'+decodeURIComponent(route));
 if(file!==root&&!file.startsWith(root+'/')){res.statusCode=403;return res.end();}
 if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
 if(!fs.existsSync(file)){res.statusCode=404;return res.end();}
 res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
 for(const width of [1440,1024,768,390,320]){
  const c=await browser.newContext({viewport:{width,height:width<768?844:900},reducedMotion:'reduce',serviceWorkers:'block'});
  await c.route('**/*',r=>r.request().url().startsWith(origin)||r.request().url().startsWith('data:')?r.continue():r.abort());
  const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(origin+'/');await p.getByRole('button',{name:'Switch to dark theme'}).waitFor();await p.waitForTimeout(1400);await p.locator('[data-stea-splash]').waitFor({state:'hidden'});
  await p.getByRole('heading',{level:1,name:/Your world\.\s*Your VPN\./}).waitFor();
  const inspect=()=>p.evaluate(()=>{
   const hero=document.querySelector('#home'),h=hero.querySelector('h1'),globe=hero.querySelector('img[src="/earth-optimized.png"]'),apps=hero.querySelector('img[src="/social-optimized.png"]'),finder=document.querySelector('#plan-finder');
   const rect=e=>{let r=e.getBoundingClientRect();return {x:r.x,right:r.right,y:r.y,bottom:r.bottom,width:r.width,height:r.height}};
   return {h:rect(h),globe:rect(globe),apps:rect(apps),finder:!!finder,globeLoaded:globe.complete&&globe.naturalWidth>0,appsLoaded:apps.complete&&apps.naturalWidth>0,overflow:document.documentElement.scrollWidth>innerWidth+1,secondary:[...document.querySelectorAll('main div')].filter(el=>el.style.backgroundImage.includes('earth-optimized.png')).map(el=>({rect:rect(el),opacity:getComputedStyle(el).opacity})),theme:document.documentElement.dataset.theme,lang:document.documentElement.lang};
  });
  await p.waitForFunction(()=>[...document.querySelectorAll('#home img')].every(e=>e.complete&&e.naturalWidth>0));
  let data=await inspect();assert.equal(data.overflow,false);assert(data.globeLoaded&&data.appsLoaded&&data.finder&&data.globe.width>100);
  assert.equal(await p.locator('img[src="/social-optimized.png"]').count(),1,'original app logos appear only in hero');
  assert.match(await p.locator('#home img.stea-hero-app-icons').evaluate(el=>getComputedStyle(el).filter),/stea-light-logo-ink/);
  if(width>=1024)assert(data.h.right<=data.globe.x+12,'hero copy must not cross into the globe');
  else assert(data.h.bottom<data.globe.y,'mobile copy must precede globe');
  await p.screenshot({path:'/tmp/hero-refined-'+width+'.png'});
  if(width===1440){await p.locator('#plan-finder').scrollIntoViewIfNeeded();await p.screenshot({path:'/tmp/hero-refined-finder.png'});assert(data.secondary.some(x=>x.rect.height>=200&&x.opacity==='1'));}
  await p.getByRole('button',{name:'Switch to dark theme'}).click();await p.waitForFunction(()=>document.documentElement.dataset.theme==='dark');assert.equal((await inspect()).overflow,false);assert.equal(await p.locator('#home img.stea-hero-app-icons').evaluate(el=>getComputedStyle(el).filter),'none');
  if(width===1440||width===390){await p.locator('#home').scrollIntoViewIfNeeded();await p.screenshot({path:'/tmp/hero-refined-dark-'+width+'.png'});}
  if(width>=1024){await p.getByRole('button',{name:'Change language'}).click();await p.getByRole('option',{name:'简体中文'}).click();}
  else await p.getByRole('button',{name:'切换到中文'}).click();
  await p.getByRole('heading',{level:1,name:/你的世界。\s*你的 VPN。/}).waitFor();data=await inspect();assert.equal(data.overflow,false);assert.equal(data.lang,'zh-CN');
  assert.deepEqual(errors,[]);console.log('PASS',width,'EN/ZH, both modes, globe/icons and layout');
  await c.close();
 }
 const c=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
 await c.route('**/*',r=>r.request().url().startsWith(origin)||r.request().url().startsWith('data:')?r.continue():r.abort());
 const p=await c.newPage();await p.goto(origin+'/');await p.waitForTimeout(1400);
 const destination=p.locator('#home').getByText('Find plans for',{exact:true}).locator('..');
 const before=await destination.innerText();await p.waitForTimeout(3500);assert.notEqual(await destination.innerText(),before,'destination rotates');
 await p.getByRole('link',{name:'Find my VPN',exact:true}).click();await p.waitForURL('**/#plan-finder');assert(await p.locator('#plan-finder').isVisible());
 await p.locator('#home').getByRole('link',{name:'View Plans',exact:true}).click();await p.waitForURL(u=>u.pathname.replace(/\/$/,'')==='/pricing'&&u.searchParams.get('browse')==='1');await p.getByRole('heading',{name:'All VPN plans',exact:true}).waitFor();
 console.log('PASS normal motion and both plan entry points');await c.close();
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
