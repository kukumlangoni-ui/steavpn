// Test the real Worker and browser with isolated in-memory R2; no production media.
const {chromium}=require('playwright'),{buildSync}=require('esbuild'),{createHash}=require('node:crypto'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../out'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'stea-guide-test-'));
buildSync({entryPoints:[path.resolve(__dirname,'../worker/index.ts')],bundle:true,platform:'node',format:'cjs',outfile:path.join(tmp,'worker.cjs')});
const worker=require(path.join(tmp,'worker.cjs')).default,store=new Map();
const env={AUTH_SECRET:'fixture-only-0123456789012345',ADMIN_API_TOKEN:'fixture-admin',DB:{prepare(){throw Error('no DB needed for guide media')}},GUIDE_MEDIA:{
 async head(k){return store.get(k)?.meta??null;},
 async put(k,value){const bytes=Buffer.from(value),etag=createHash('md5').update(bytes).digest('hex'),meta={size:bytes.length,etag,httpEtag:'"'+etag+'"',uploaded:new Date()};store.set(k,{meta,bytes});return meta;},
 async get(k,options){const o=store.get(k);if(!o)return null;const bytes=options?.range?o.bytes.subarray(options.range.offset,options.range.offset+options.range.length):o.bytes;return {...o.meta,body:new Response(bytes).body};},
 async delete(k){store.delete(k);}
}};
async function api(route,method='GET',body,headers={}){
 return worker.fetch(new Request('https://fixture.invalid'+route,{method,headers,...(body?{body}:{})}),env);
}
const auth={authorization:'Bearer '+env.ADMIN_API_TOKEN};
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
const server=http.createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost');let route=u.pathname;
 if(route.startsWith('/api/')){
  const parts=[];for await(const chunk of req)parts.push(chunk);const body=Buffer.concat(parts);const headers=new Headers();for(const[k,v]of Object.entries(req.headers))if(typeof v==='string')headers.set(k,v);
  if(headers.has('origin'))headers.set('origin','https://fixture.invalid');
  const r=await worker.fetch(new Request('https://fixture.invalid'+req.url,{method:req.method,headers,...(body.length?{body}: {})}),env);
  res.statusCode=r.status;r.headers.forEach((v,k)=>res.setHeader(k,v));return res.end(Buffer.from(await r.arrayBuffer()));
 }
 let f=path.join(root,decodeURIComponent(route));if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');if(!fs.existsSync(f)){res.statusCode=404;return res.end()};res.setHeader('Content-Type',mime[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
}catch(e){res.statusCode=500;res.end('fixture error');console.error(e)}});
(async()=>{
 const video=path.join(tmp,'test.mp4');
 execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=orange:s=160x90:r=10:d=3','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',video]);
 const bytes=fs.readFileSync(video),uploadHeaders={'Content-Type':'video/mp4','Content-Length':String(bytes.length)};
 assert.equal((await api('/api/admin/guide-videos/ios','PUT',bytes,uploadHeaders)).status,401);
 assert.equal((await api('/api/admin/guide-videos/notreal','PUT',bytes,{...auth,...uploadHeaders})).status,404);
 assert.equal((await api('/api/admin/guide-videos/ios','PUT',bytes,{...auth,...uploadHeaders,'content-type':'text/html'})).status,415);
 assert.equal((await api('/api/admin/guide-videos/ios','PUT',Buffer.alloc(20),{...auth,'content-type':'video/mp4','content-length':'20'})).status,415);
 assert.equal((await api('/api/admin/guide-videos/ios','PUT',bytes,{...auth,...uploadHeaders,origin:'https://untrusted.invalid'})).status,403);
 assert.equal((await api('/api/guide-videos/ios')).status,404);
 console.log('PASS auth, origin, client and MP4 validation');
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try {
  let admin=await b.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',extraHTTPHeaders:auth});await admin.addInitScript(()=>{localStorage.setItem('stea-locale','en');sessionStorage.setItem('stea-vpn-splash-shown','1')});await admin.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  const p=await admin.newPage();await p.goto(origin+'/admin/guides/');await p.locator('[data-guide-slot]').first().waitFor();assert.equal(await p.locator('[data-guide-slot]').count(),3);
  for(const client of ['ios','android','macos']){
   const card=p.locator('[data-guide-slot='+client+']');await card.locator('input[type=file]').setInputFiles(video);
   await card.getByRole('button',{name:'Upload video'}).click();await card.getByText('Video published',{exact:false}).waitFor();
  }
  assert.equal(store.size,3);
  const published=await (await api('/api/guide-videos')).json();assert.equal(published.videos.length,3);
  let full=await api('/api/guide-videos/ios');assert.equal(full.status,200);assert.deepEqual(Buffer.from(await full.arrayBuffer()),bytes);
  let range=await api('/api/guide-videos/ios','GET',undefined,{Range:'bytes=0-127'});assert.equal(range.status,206);assert.equal(range.headers.get('content-range'),'bytes 0-127/'+bytes.length);assert.deepEqual(Buffer.from(await range.arrayBuffer()),bytes.subarray(0,128));
  let suffix=await api('/api/guide-videos/ios','GET',undefined,{Range:'bytes=-32'});assert.equal(suffix.status,206);assert.deepEqual(Buffer.from(await suffix.arrayBuffer()),bytes.subarray(-32));
  assert.equal((await api('/api/guide-videos/ios','GET',undefined,{Range:'bytes=99999999-'})).status,416);
  const user=await b.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await user.addInitScript(()=>{localStorage.setItem('stea-locale','en');sessionStorage.setItem('stea-vpn-splash-shown','1')});await user.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  const q=await user.newPage();for(const client of ['ios','android','macos']){
   await q.goto(origin+'/guide/'+client+'/');await q.getByRole('button',{name:/Play tutorial/}).waitFor();assert.equal(await q.locator('video').count(),0);
   const poster=q.locator('#video button img');
   if(client==='ios'||client==='android') {
    await poster.waitFor({state:'visible'});
    await q.waitForFunction(()=>{const img=document.querySelector('#video button img');return img?.complete&&img.naturalWidth===1280&&img.naturalHeight===720;});
    assert.equal(new URL(await poster.getAttribute('src'),origin).href,origin+(client==='ios'?'/images/guides/clash-plus-tutorial-cover-v2.webp':'/images/guides/flclash-tutorial-cover.png'));
    assert.match(await q.getByRole('button',{name:/Play tutorial/}).getAttribute('aria-label'),client==='ios'?/Clash Plus/:/FlClash/);
   }else assert.equal(await poster.count(),0);
   await q.getByRole('button',{name:/Play tutorial/}).click();const v=q.locator('video');await v.waitFor();await q.waitForFunction(()=>{const e=document.querySelector('video');return e&&e.readyState>=2&&e.duration>0;});assert.match(await v.getAttribute('src'),new RegExp('/api/guide-videos/'+client));if(client==='ios'||client==='android')assert.equal(new URL(await v.getAttribute('poster'),origin).href,origin+(client==='ios'?'/images/guides/clash-plus-tutorial-cover-v2.webp':'/images/guides/flclash-tutorial-cover.png'));assert.equal(await q.locator('iframe').count(),0);assert(await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   // A genuine media ended event returns the same cover and the replay button.
   await q.getByRole('button',{name:/Play tutorial/}).waitFor({timeout:12000});
   assert.equal(await q.locator('video').count(),0);
   if(client==='ios'||client==='android') {
    await poster.waitFor({state:'visible'});
    assert.equal(new URL(await poster.getAttribute('src'),origin).href,origin+(client==='ios'?'/images/guides/clash-plus-tutorial-cover-v2.webp':'/images/guides/flclash-tutorial-cover.png'));
   }
   await q.getByRole('button',{name:/Play tutorial/}).click();
   await q.waitForFunction(()=>{const e=document.querySelector('video');return e&&e.readyState>=2&&!e.paused&&e.currentTime<2;});
   await q.getByRole('button',{name:/Play tutorial/}).waitFor({timeout:12000});
   assert.equal(await q.locator('video').count(),0);
   console.log('PASS cover returns and replay ends for '+client);

  }
  // Removing one slot must not affect the others or written instructions.
  p.once('dialog',d=>d.accept());await p.locator('[data-guide-slot=ios]').getByRole('button',{name:'Remove video'}).click();await p.locator('[data-guide-slot=ios]').getByText('No video added yet').waitFor();assert.equal(store.size,2);
  await q.goto(origin+'/guide/ios/');await q.getByText('Follow the written setup steps below. Video walkthrough coming soon.').waitFor();assert.equal(await q.locator('video').count(),0);await q.getByRole('heading',{name:'Setup steps'}).waitFor();
  console.log('PASS three admin uploads, real direct MP4 playback in mobile browser, byte ranges, remove and text fallback; YouTube not loaded');
  await user.close();await admin.close();
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server.close();fs.rmSync(tmp,{recursive:true,force:true})});
