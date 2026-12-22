const {test}=require('node:test');const assert=require('node:assert/strict');const {buildSync}=require('esbuild');const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stea-finder-worker-'));
buildSync({entryPoints:[path.resolve(__dirname,'../worker/index.ts')],bundle:true,platform:'node',format:'cjs',outfile:path.join(dir,'index.cjs')});
const worker=require(path.join(dir,'index.cjs')).default;
const env={ASSETS:{fetch:async()=>new Response('preview')},DB:{prepare:()=>{throw Error('must not reach shared DB');}}};
test('preview cannot authenticate, accept payments, read admin data or call production webhook',async()=>{
 for(const p of ['/api/create-checkout','/api/auth/login','/api/webhooks/dodo','/api/admin/supplier-research','/admin/suppliers/','/dashboard/']){
  const result=await worker.fetch(new Request('https://preview.steavpn.workers.dev'+p,{method:p.startsWith('/api/')?'POST':'GET'}),env);
  assert.equal(result.status,403);assert.equal(result.headers.get('X-Robots-Tag'),'noindex, nofollow');
 }
 const preview=await worker.fetch(new Request('https://preview.steavpn.workers.dev/pricing/'),env);assert.equal(preview.status,200);assert.equal(preview.headers.get('X-Robots-Tag'),'noindex, nofollow');
 const live=await worker.fetch(new Request('https://steavpn.stea.africa/pricing/'),env);assert.equal(live.status,200);assert.equal(live.headers.get('X-Robots-Tag'),null);
});
