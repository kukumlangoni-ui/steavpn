const {chromium}=require('playwright');
const fs=require('node:fs'), http=require('node:http'), path=require('node:path');
const out=path.resolve(__dirname,'../out');
const old=fs.readFileSync(process.env.OLD_SW_FILE||'/tmp/steavpn.stea.africa-sw'), next=fs.readFileSync(out+'/sw.js');let upgraded=false;
const cacheName=s=>s.toString().match(/stea-vpn-offline-[a-f0-9]{12}/)[0];const oldName=cacheName(old),newName=cacheName(next);
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const s=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost'),p=url.pathname;
 if(p==='/sw.js'){res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});return res.end(upgraded?next:old)}
 if(p!=='/index.html'&&p.endsWith('/index.html')){res.writeHead(307,{Location:p.slice(0,-10)+url.search});return res.end()}
 let f=path.join(out,p);
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory()){
  if(!p.endsWith('/')){res.writeHead(307,{Location:p+'/'+url.search});return res.end()}
  f=path.join(f,'index.html');
 }else if(!fs.existsSync(f)&&fs.existsSync(f+'.html'))f+='.html';
 const exists=fs.existsSync(f)&&fs.statSync(f).isFile();if(!exists)f=out+'/404.html';
 res.writeHead(exists?200:404,{'Content-Type':types[path.extname(f)]??'application/octet-stream'});fs.createReadStream(f).pipe(res);
});
(async()=>{await new Promise(r=>s.listen(0,'127.0.0.1',r));const o='http://127.0.0.1:'+s.address().port;
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
 const c=await b.newContext(); const p=await c.newPage();await p.goto(o,{waitUntil:'domcontentloaded'});
 await p.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;});
 await p.waitForFunction(()=>navigator.serviceWorker.controller);
 const before=await p.evaluate(()=>caches.keys());console.log('old caches',before);if(!before.includes(oldName))throw Error('old cache absent');
 const q=await c.newPage();try{await q.goto(o+'/guide',{waitUntil:'domcontentloaded',timeout:11000});console.log('old flow responded',q.url())}catch(e){console.log('old failed as expected',e.message.split('\n')[0]);}
 upgraded=true;
 const after=await p.evaluate(async()=>{const first=navigator.serviceWorker.controller;const change=new Promise(r=>navigator.serviceWorker.addEventListener('controllerchange',r,{once:true}));const reg=await navigator.serviceWorker.getRegistration();await reg.update();if(navigator.serviceWorker.controller===first)await Promise.race([change,new Promise((_,j)=>setTimeout(()=>j(Error('update timeout')),18000))]);return caches.keys()});
 await p.waitForFunction(async n=>!(await caches.keys()).includes(n),oldName,{timeout:10000});
 console.log('updated caches',await p.evaluate(()=>caches.keys()));if(!after.includes(newName))throw Error('old cache survived or new cache absent');
 for(const pth of ['/guide','/guide/','/pricing','/pricing/','/download','/not-a-real-page-for-test']){
  const response=await q.goto(o+pth,{waitUntil:'domcontentloaded'});const status=response.status();console.log(pth,status,q.url(),await q.title());if(status!==(pth.includes('not-a-real')?404:200))throw Error('bad navigation');
 }
 await c.setOffline(true);const cached=await q.goto(o+'/guide/',{waitUntil:'domcontentloaded'});if(cached?.status()!==200)throw Error('offline cache');console.log('offline',cached.status(),await q.title());await c.setOffline(false);
 const z=await b.newPage();await z.goto(o+'/guide',{waitUntil:'domcontentloaded'});console.log('fresh',await z.title());if(!(await z.title()))throw Error('empty fresh title');
 }finally{await b.close();s.close()}
})().catch(e=>{console.error(e);s.close();process.exitCode=1});
