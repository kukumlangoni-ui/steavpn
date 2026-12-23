'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const script = fs.readFileSync(path.resolve(__dirname, '../out/sw.js'), 'utf8');
const origin = 'https://steavpn.stea.africa';
const key = (input) => typeof input === 'string' ? new URL(input, origin).pathname : new URL(input.url).pathname;
function response(body, {status = 200, redirected = false, type = 'basic', mime='text/html'} = {}) {
  return { body, status, redirected, type, headers:{get:()=>mime}, ok: status >= 200 && status < 300, clone() { return response(body, {status, redirected, type, mime}); } };
}
function setup({network, entries = {}, storageFails = false}) {
  const map = new Map(Object.entries(entries)), events = {}, puts = [];
  const cache = { async match(input) { return map.get(key(input)); }, async put(input, res) { puts.push([key(input), res]); map.set(key(input), res); },async delete(input){map.delete(key(input));} };
  const ctx = { URL, Response, fetch: network, console, caches: { async open() { if (storageFails) throw Error('storage unavailable'); return cache; }, keys: async () => [] }, self: {location:{origin},addEventListener(name,cb){events[name]=cb;},skipWaiting:async()=>{},clients:{claim:async()=>{}}} };
  vm.runInNewContext(script + '\n;globalThis.precacheList=PRECACHE;', ctx);
  function navigate(pathname) { let promise; events.fetch({ request:{url:origin+pathname,method:'GET',mode:'navigate',redirect:'manual'},respondWith(val){promise=val;} }); return promise; }
  function asset(pathname){let promise;events.fetch({request:{url:origin+pathname,method:'GET',mode:'cors'},respondWith(val){promise=val;}});return promise;}
 return { navigate, asset, puts, ctx, map };
}
test('canonical manifest excludes redirect-prone raw HTML and private pages', () => {
  const {ctx}=setup({network:async()=>response('ok')});
  assert.ok(ctx.precacheList.includes('/guide/')); assert.ok(ctx.precacheList.includes('/offline'));
  assert.ok(!ctx.precacheList.includes('/guide')); assert.ok(!ctx.precacheList.includes('/guide/index.html')); assert.ok(!ctx.precacheList.includes('/offline.html'));
  assert.ok(!ctx.precacheList.some(x=>x.startsWith('/admin/')||x.startsWith('/dashboard/')));
});
test('online canonical navigation uses fresh HTML rather than a poisoned cache', async()=>{
  const good=response('fresh'); const {navigate,puts}=setup({network:async()=>good,entries:{'/guide/':response('poison',{redirected:true})}});
  assert.equal(await navigate('/guide/'),good); assert.equal(puts.length,1);
});
test('native redirect is passed untouched and not cached', async()=>{
  const redirect=response('',{status:0,type:'opaqueredirect'});const {navigate,puts}=setup({network:async()=>redirect,entries:{'/guide':response('poison',{redirected:true})}});
  assert.equal(await navigate('/guide'),redirect); assert.equal(puts.length,0);
});
test('online missing page preserves genuine 404 and does not use cached HTML',async()=>{
  const missing=response('not found',{status:404}); const {navigate,puts}=setup({network:async()=>missing,entries:{'/old/':response('stale')}});
  assert.equal(await navigate('/old/'),missing); assert.equal(puts.length,0);
});
test('offline navigation ignores redirected cached response and uses canonical snapshot',async()=>{
  const canonical=response('guide');const {navigate}=setup({network:async()=>{throw Error('offline');},entries:{'/guide':response('poison',{redirected:true}),'/guide/':canonical}});
  assert.equal(await navigate('/guide'),canonical);
});
test('offline fallback is canonical and no redirected HTML is served', async()=>{
 const fallback=response('offline');const {navigate}=setup({network:async()=>{throw Error('offline');},entries:{'/guide/':response('poison',{redirected:true}),'/offline':fallback}});
 assert.equal(await navigate('/guide/'),fallback);
});
test('cache storage denial does not block online public navigation',async()=>{
  const good=response('fresh');const {navigate}=setup({network:async()=>good,storageFails:true});assert.equal(await navigate('/guide/'),good);
});

test('wrong MIME HTML under hashed script URL is never cached; fetch fresh JS after invalid entry',async()=>{const route='/_next/static/chunks/fixture-abc.js',good=response('script',{mime:'application/javascript'});let mode;const {asset,puts}=setup({network:async(_request,opt)=>{mode=opt?.cache;return good;},entries:{[route]:response('bad HTML')}});assert.equal(await asset(route),good);assert.equal(mode,'reload');assert.equal(puts.length,1);const broken=setup({network:async()=>response('HTML fallback')});await broken.asset(route);assert.equal(broken.puts.length,0);});
