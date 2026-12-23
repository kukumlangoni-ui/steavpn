const {chromium}=require('playwright'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../out');
const html=fs.readFileSync(root+'/index.html','utf8');
const build=fs.readFileSync(path.resolve(__dirname,'../.next/BUILD_ID'),'utf8').trim();
const tag=html.match(/<head><script id="stea-chunk-recovery"[^>]*data-build="([^"]+)"/);
assert.equal(tag?.[1],build,'recovery must be installed before initial resources');
const js=html.match(/<script src="([^"]*webpack-[a-f0-9]{8,}\.js)"/)?.[1];
const css=html.match(/<link rel="stylesheet" href="([^"]*\/_next\/static\/css\/[a-f0-9]{8,}\.css)"|<link rel="stylesheet" href="(\/_next\/static\/css\/[a-f0-9]{8,}\.css)"/)?.slice(1).find(Boolean);
assert(js);assert(css);
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain'};
let documents=0,mode='',failures=0;
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://127.0.0.1').pathname;
 if(p==='/')documents++;
 if((p===js&&(mode==='js-transient'||mode==='js-permanent'))||(p===css&&mode==='css-transient')){
  if(mode==='js-permanent'||failures===0){failures++;res.writeHead(503,{'Content-Type':'text/plain','Cache-Control':'no-store'});return res.end('temporary chunk failure');}
 }
 if(p.startsWith('/api/')){res.writeHead(401,{'Content-Type':'application/json'});return res.end('{}');}
 let f=path.resolve(root,'.'+decodeURIComponent(p));
 if(f!==root&&!f.startsWith(root+'/')){res.statusCode=403;return res.end();}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
 if(!fs.existsSync(f)&&fs.existsSync(f+'.html'))f+='.html';
 if(!fs.existsSync(f)){res.statusCode=404;return res.end();}
 res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type',mime[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 async function fresh(){
  const c=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  await c.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await c.addInitScript(()=>{localStorage.setItem('stea_theme','dark');sessionStorage.setItem('keep-me','present');});
  return {c,p:await c.newPage()};
 }
 try{
  for(const failureMode of ['js-transient','css-transient','js-permanent']){
   mode=failureMode;documents=0;failures=0;
   const {c,p}=await fresh();
   await p.goto(origin+'/',{waitUntil:'domcontentloaded'}).catch(()=>{});
   await p.waitForTimeout(2800);
   assert.equal(documents,2,failureMode+' must trigger precisely one reload');
   assert(await p.evaluate((key)=>sessionStorage.getItem(key)==='1','stea-chunk-retry:'+build+':/'));
   assert.equal(await p.evaluate(()=>sessionStorage.getItem('keep-me')),'present');
   if(mode!=='js-permanent'){
    await p.getByRole('button',{name:'Switch to light theme'}).waitFor();
    assert.equal(await p.locator('html').getAttribute('data-theme'),'dark');
    await p.getByRole('button',{name:'Switch to light theme'}).click();
    await p.getByRole('button',{name:'Switch to dark theme'}).waitFor();
   }else{await p.waitForTimeout(1700);assert.equal(documents,2,'persistent error cannot loop');}
   console.log('PASS',failureMode,documents,'documents and retained session');await c.close();
  }
  mode='';documents=0;failures=0;
  const {c,p}=await fresh();
  await c.route('**'+js,async r=>{await c.setOffline(true);await r.abort('internetdisconnected').catch(()=>{});});
  await p.goto(origin+'/',{waitUntil:'domcontentloaded'}).catch(()=>{});
  await p.waitForTimeout(2000);assert.equal(await p.evaluate(()=>navigator.onLine),false);
  assert.equal(documents,1,'no reload while browser is offline');await c.setOffline(false);await c.close();
  console.log('PASS real offline chunk failure, no reload');
  mode='';documents=0;
  const runtime=await fresh();
  await runtime.p.goto(origin+'/');await runtime.p.getByRole('button',{name:'Switch to light theme'}).waitFor();
  await runtime.p.evaluate(url=>window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection',{promise:Promise.resolve(),reason:Object.assign(new Error('Loading chunk 725 failed. (error: '+url+')'),{name:'ChunkLoadError',request:url})})),origin+js);
  await runtime.p.waitForTimeout(1700);assert.equal(documents,2,'recognized runtime ChunkLoadError reloads once');
  await runtime.c.close();
  console.log('PASS recognized runtime chunk rejection');
  mode='';documents=0;
  const safe=await fresh();
  await safe.p.goto(origin+'/');await safe.p.getByRole('button',{name:'Switch to light theme'}).waitFor();
  const check=await safe.p.evaluate(url=>({
    ordinary:window.__steaRecoverChunk({name:'Error',message:'Unexpected error',request:url}),
    external:window.__steaRecoverChunk({name:'ChunkLoadError',request:'https://external.invalid'+new URL(url).pathname}),
    api:window.__steaRecoverChunk({name:'ChunkLoadError',request:location.origin+'/api/pricing'}),
  }),origin+js);
  assert.deepEqual(check,{ordinary:false,external:false,api:false});await safe.p.waitForTimeout(1100);assert.equal(documents,1);
  await safe.p.getByRole('button',{name:'Switch to light theme'}).click();
  assert.equal(await safe.p.evaluate(url=>window.__steaRecoverChunk({name:'ChunkLoadError',request:url}),origin+js),false);
  await safe.p.waitForTimeout(1100);assert.equal(documents,1,'user action marks page dirty, no automatic reset');
  await safe.c.close();
  console.log('PASS unrelated and cross-origin errors ignored; interaction prevents reload');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
