const {chromium}=require('playwright'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../out');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain','.jpg':'image/jpeg','.jpeg':'image/jpeg'};
const user={id:'fixture-user',email:'fixture@example.invalid',role:'customer'};
let authed=false,admin=false;
const server=http.createServer((req,res)=>{
 const route=new URL(req.url,'http://localhost').pathname;
 if(route.startsWith('/api/')){
  res.setHeader('Content-Type','application/json');
  const json=(status,data)=>{res.statusCode=status;res.end(JSON.stringify(data));};
  // Read-only fixture data; no real account or checkout is contacted.
  if(req.method!=='GET')return json(400,{error:'fixture only'});
  if(route==='/api/auth/me')return json(authed?200:401,authed?{user}:{error:'Not authenticated'});
  if(route==='/api/admin/auth/status')return json(200,{authenticated:admin});
  if(route==='/api/admin/access')return json(admin?200:401,{authenticated:admin});
  if(route==='/api/orders')return json(authed?200:401,{orders:[]});
  if(route==='/api/me/plan')return json(authed?200:401,{email:user.email,customer:null});
  if(route==='/api/admin/customers')return json(200,{customers:[]});
  if(route==='/api/admin/orders')return json(200,{orders:[]});
  if(route==='/api/admin/supplier-research')return json(200,{configured:true,offers:{}});
  if(route==='/api/admin/climax-stock')return json(200,{configured:false,rows:[],retiredAssignments:0});
  if(route==='/api/admin/supplier-operations')return json(200,{updatedAt:new Date().toISOString(),connections:{},rows:[]});
  return json(404,{error:'fixture unavailable'});
 }
 let f=path.resolve(root,'.'+decodeURIComponent(route));if(f!==root&&!f.startsWith(root+'/')){res.statusCode=403;return res.end();}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
 if(!fs.existsSync(f)&&fs.existsSync(f+'.html'))f+='.html';
 if(!fs.existsSync(f)){res.statusCode=404;f=path.join(root,'404.html')}
 res.setHeader('Content-Type',mime[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
});
const publicRoutes=['/','/pricing/','/vpn-for-china/','/servers/','/guide/','/guide/android/','/guide/ios/','/guide/linux/','/guide/windows/','/guide/macos/','/download/','/about/','/faq/','/support/','/privacy/','/terms/','/login/','/register/','/reset-password/','/trial/','/trial/claim/','/trial/expired/','/trial/success/','/success/','/checkout/pending/','/checkout/lite-monthly/','/admin/login/'];
const privateRoutes=['/dashboard/','/dashboard/orders/','/dashboard/referrals/','/dashboard/settings/','/admin/dashboard/','/admin/customers/','/admin/orders/','/admin/suppliers/','/admin/reminders/','/admin/settings/'];
function contrast(a,b){
 const channel=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
 const l=x=>x.match(/[\d.]+/g).slice(0,3).map(v=>channel(Number(v)/255)).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
 const x=l(a),y=l(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
async function sampleTheme(p,theme){
 await p.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);
 await p.waitForTimeout(350);
 const info=await p.evaluate(()=>{
  let selectors=['body','header','main','h1','[data-plan-comparison] article','input:not([type=checkbox]):not([type=radio])','[role=alert]','footer'];
  const e=(x)=>{const c=getComputedStyle(x);return {color:c.color,background:c.backgroundColor,scheme:c.colorScheme}};
  return {theme:document.documentElement.dataset.theme,scheme:getComputedStyle(document.documentElement).colorScheme,toolbar:document.querySelector('meta[name=theme-color]')?.content||null,overflow:document.documentElement.scrollWidth>innerWidth+1,styles:Object.fromEntries(selectors.map(s=>[s,document.querySelector(s)?e(document.querySelector(s)):null]))};
 });
 assert.equal(info.scheme,theme);
 return info;
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
 for(const width of [1440,390]){
  const c=await browser.newContext({viewport:{width,height:900},locale:'en-US',serviceWorkers:'block',colorScheme:'dark'});
  await c.route('**/*',r=>r.request().url().startsWith(origin)||r.request().url().startsWith('data:')?r.continue():r.abort());
  const p=await c.newPage(),errors=[];p.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.stack||e.message);});p.setDefaultTimeout(6500);
  authed=false;admin=false;await p.goto(origin+'/');await p.locator('[data-stea-splash]').waitFor({state:'hidden'});
  assert.equal((await sampleTheme(p,'light')).theme,'light');
  await p.getByRole('button',{name:'Switch to dark theme'}).click();await sampleTheme(p,'dark');
  const dark=await sampleTheme(p,'dark');assert.match(dark.styles.header.background,/rgba?\((?:[0-9]|1[0-9]),/);
  // True Next client navigation: a page-lifetime marker catches hard reloads.
  const marker=await p.evaluate(()=>window.__themeSpaMarker='theme-spa-'+Math.random());
  const assertSpa=async(theme,path,locale='en')=>{
   await p.waitForURL(u=>u.pathname.replace(/\/$/,'')===path);
   await p.waitForFunction(t=>document.querySelector('meta[name=theme-color]')?.content===(t==='dark'?'#050713':'#F8F6F2'),theme);
   console.log('NAV',width,path,await p.evaluate(()=>({root:document.documentElement.dataset.theme,stored:localStorage.getItem('stea_theme'),meta:document.querySelector('meta[name=theme-color]')?.content,label:document.querySelector('.stea-theme-toggle')?.getAttribute('aria-label'),body:document.body.innerText.slice(0,160)})));
   await sampleTheme(p,theme);
   assert.equal(await p.evaluate(()=>window.__themeSpaMarker),marker,'expected SPA navigation, not a hard reload');
   assert.equal(await p.locator('meta[name=theme-color]').count(),1);
   assert(!await p.getByText('Application error: a client-side exception has occurred').isVisible());
   assert.deepEqual(errors,[]);
   const seo=await p.evaluate(()=>({title:document.title,lang:document.documentElement.lang,description:document.querySelector('meta[name=description]')?.content,canonical:document.querySelector('link[rel=canonical]')?.href,ogLocale:document.querySelector('meta[property="og:locale"]')?.content,titles:document.querySelectorAll('title').length,descriptions:document.querySelectorAll('meta[name=description]').length,canonicals:document.querySelectorAll('link[rel=canonical]').length}));
   assert.equal(seo.lang,locale);assert.equal(seo.ogLocale,locale==='en'?'en_US':'zh_CN');
   assert.equal(seo.canonical&&new URL(seo.canonical).pathname.replace(/\/$/,''),path);
   assert.equal(seo.titles,1);assert.equal(seo.descriptions,1);assert.equal(seo.canonicals,1);
   assert(seo.title&&seo.description);if(locale!=='en')assert(/[\u3400-\u9fff]/.test(seo.title+seo.description));
  };
  const nav=async (name)=>{
   if(width<1024){
    await p.getByRole('button',{name:/Open navigation menu|打开导航菜单/}).click();
    const menu=p.getByRole('dialog',{name:/Mobile navigation|移动端导航/});
    await menu.getByRole('link',{name,exact:true}).click();
    await menu.waitFor({state:'hidden'});
   }else await p.getByRole('link',{name,exact:true}).first().click();
  };
  await nav('Shop');await assertSpa('dark','/pricing');
  await nav('Websites');await assertSpa('dark','/websites');
  await p.getByRole('button',{name:'Switch to light theme'}).click();
  await nav('Support');await assertSpa('light','/support');
  await p.goBack();await assertSpa('light','/websites');
  await p.goForward();await assertSpa('light','/support');
  if(width>=1024){await p.getByRole('button',{name:'Change language'}).click();await p.getByRole('option',{name:'简体中文'}).click();}
  else await p.getByRole('button',{name:'切换到中文'}).click();
  await p.getByRole('button',{name:'切换到深色主题'}).waitFor();
  await nav('商店');await assertSpa('light','/pricing','zh-CN');
  if(width>=1024){await p.getByRole('button',{name:/Change language|切换语言/}).click();await p.getByRole('option',{name:'English'}).click();}
  else await p.getByRole('button',{name:'Switch language to English'}).click();
  await p.getByRole('button',{name:'Switch to dark theme'}).waitFor();
  console.log('PASS real client link navigation/back/forward with persistent metadata in EN and Chinese',width);
  await p.getByRole('button',{name:'Switch to dark theme'}).click();
  await p.reload();await p.getByRole('button',{name:'Switch to light theme'}).waitFor();await sampleTheme(p,'dark');
  await p.getByRole('button',{name:'Switch to light theme'}).click();
  await p.goto(origin+'/support/');
  await p.evaluate(()=>sessionStorage.removeItem('stea_pwa_prompt_shown'));
  await p.reload();await p.locator('[data-stea-install-banner][aria-hidden=false]').waitFor();
  const banner=p.locator('[data-stea-install-banner] .relative.overflow-hidden');
  const bannerStyle=await banner.evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.match(bannerStyle,/rgba?\(255, 255, 255/);
  await p.getByRole('button',{name:'Dismiss',exact:true}).click();
  await p.goto(origin+'/login/?notice=purchase');
  const field=p.getByRole('textbox',{name:'Email',exact:true});await field.fill('theme-fixture@example.invalid');
  const cta=p.getByRole('button',{name:'Continue',exact:true});
  const buttonStyle=await cta.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,fg:getComputedStyle(el).color}));
  assert(contrast(buttonStyle.fg,buttonStyle.bg)>=4.5,JSON.stringify(buttonStyle));
  await cta.click();
  const alert=p.getByRole('alert').filter({hasText:'fixture only'});
  await alert.waitFor();
  const alertStyle=await alert.evaluate(el=>getComputedStyle(el).color);
  assert(contrast(alertStyle,'rgb(255, 255, 255)')>=4.5,alertStyle);
  console.log('PASS install notification and login error contrast',width,{bannerStyle,buttonStyle,alertStyle});
  if(process.env.THEME_SPA_ONLY){await c.close();continue;}
  for(const route of publicRoutes){
   await p.goto(origin+route,{waitUntil:'domcontentloaded'});await p.waitForTimeout(150);
   const info=await sampleTheme(p,'light');
   // report baseline overflow separately; theme must not introduce horizontal scrolling.
   console.log('ROUTE',width,route,JSON.stringify(info));
  }
  authed=true;admin=true;
  for(const route of privateRoutes){
   await p.goto(origin+route,{waitUntil:'domcontentloaded'});await p.waitForTimeout(300);
   console.log('ROUTE',width,route,JSON.stringify(await sampleTheme(p,'light')));
  }
  authed=false;admin=false;await p.goto(origin+'/pricing/');
  const g=p.getByRole('region',{name:'Find your VPN',exact:true});
  await g.getByLabel('Where will you use it?').selectOption('CN');await g.getByLabel('Your main device').selectOption('android');await g.getByRole('button',{name:'Continue',exact:true}).click();await g.getByRole('button',{name:'Show my matches',exact:true}).click();await p.getByRole('heading',{name:'Compare your options'}).waitFor();
  const light=await sampleTheme(p,'light');assert(!light.overflow);assert.equal(light.styles['[data-plan-comparison] article'].background,'rgb(255, 255, 255)');
  if(process.env.THEME_SCREENSHOTS)await p.screenshot({path:process.env.THEME_SCREENSHOTS+'-shop-light-'+width+'.png'});
  await p.getByRole('button',{name:'Switch to dark theme'}).click();
  const shopDark=await sampleTheme(p,'dark');assert(!shopDark.overflow);assert.equal(shopDark.styles['[data-plan-comparison] article'].background,'rgb(20, 23, 32)');
  if(process.env.THEME_SCREENSHOTS)await p.screenshot({path:process.env.THEME_SCREENSHOTS+'-shop-dark-'+width+'.png'});
  await p.getByRole('button',{name:'Switch to light theme'}).click();
  await p.goto(origin+'/websites/');const frame=p.frames().find(f=>f.url().includes('/sites-directory/'));assert(frame);await frame.waitForFunction(()=>document.documentElement.classList.contains('light-mode'));
  await p.getByRole('button',{name:'Switch to dark theme'}).click();await frame.waitForFunction(()=>document.documentElement.classList.contains('dark'));
  await p.getByRole('button',{name:'Switch to light theme'}).click();await frame.waitForFunction(()=>document.documentElement.classList.contains('light-mode'));
  await p.goto(origin+'/');await p.locator('[data-stea-splash]').waitFor({state:'hidden'});
  if(width>=1024){await p.getByRole('button',{name:'Change language'}).click();await p.getByRole('option',{name:'简体中文'}).click();}
  else await p.getByRole('button',{name:'切换到中文'}).click();
  await p.getByRole('button',{name:'切换到深色主题'}).waitFor();await p.getByRole('button',{name:'切换到深色主题'}).click();
  await p.getByRole('button',{name:'切换到浅色主题'}).waitFor();await sampleTheme(p,'dark');await p.reload();await p.getByRole('button',{name:'切换到浅色主题'}).waitFor();
  await p.getByRole('button',{name:'切换到浅色主题'}).click();await sampleTheme(p,'light');
  if(process.env.THEME_SCREENSHOTS)await p.screenshot({path:process.env.THEME_SCREENSHOTS+'-home-zh-light-'+width+'.png'});
  console.log('PASS theme persistence, shop cards, iframe sync, Chinese toggle at',width,'errors',JSON.stringify(errors));
  assert.deepEqual(errors,[]);await c.close();
 }
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
