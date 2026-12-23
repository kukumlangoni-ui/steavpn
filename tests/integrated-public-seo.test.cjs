const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const out=path.resolve(__dirname,'../out'), site='https://steavpn.stea.africa';
const get=(s,r)=>[...s.matchAll(r)].map(m=>m[1]);
const htmlFor=(p)=>fs.readFileSync(path.join(out,p.replace(/^\//,''),'index.html'),'utf8');
const urls=get(fs.readFileSync(path.join(out,'sitemap.xml'),'utf8'),/<loc>([^<]+)<\/loc>/g);
test('every sitemap page is unique, crawlable and has its own title, canonical, description and H1',()=>{
 const titles=new Set(),descriptions=new Set();
 assert.equal(urls.length,new Set(urls).size);assert.equal(urls.length,17);
 for(const url of urls){assert.ok(url.startsWith(site+'/'));const p=new URL(url).pathname,s=htmlFor(p);
  const title=get(s,/<title>(.*?)<\/title>/g),canon=get(s,/<link rel="canonical" href="([^"]+)"/g),desc=get(s,/<meta name="description" content="([^"]+)"/g);
  assert.equal(title.length,1,p);assert.equal(canon.length,1,p);assert.equal(canon[0],url,p);
  assert.equal(desc.length,1,p);assert.ok(desc[0].length>40,p);assert.ok(!titles.has(title[0]),p+' duplicate title');assert.ok(!descriptions.has(desc[0]),p+' duplicate desc');titles.add(title[0]);descriptions.add(desc[0]);
  assert.match(s,/<meta name="robots" content="index, follow"/);assert.equal(get(s,/<h1(?:\s[^>]*)?>(.*?)<\/h1>/gs).length,1,p+' H1');
  assert.ok(get(s,/<a[^>]+href="([^"]+)"/g).filter(h=>h.startsWith('/')).length>=3,p+' internal links');
 }
});
test('private and transactional routes have noindex and are absent from sitemap',()=>{
 for(const p of ['/login/','/register/','/reset-password/','/change-password/','/dashboard/','/dashboard/orders/','/admin/','/admin/suppliers/','/admin/supplier-operations/','/admin/climax/','/trial/','/success/','/checkout/lite-monthly/','/checkout/pending/']){
  assert.match(htmlFor(p),/<meta name="robots" content="noindex, nofollow"/,p);assert.ok(!urls.includes(site+p));
 }
 const robots=fs.readFileSync(path.join(out,'robots.txt'),'utf8');assert.ok(!robots.includes('Disallow: /_next/'),'allow crawlable JS assets');assert.ok(robots.includes('Sitemap: '+site+'/sitemap.xml'));
 assert.ok(fs.existsSync(path.join(out,'og-steavpn.jpg')),'branded share image');
 assert.ok(htmlFor('/').includes('og-steavpn.jpg'));
});
test('retail facts, setup links, and supplier activation state agree across public pages',()=>{
 const china=htmlFor('/vpn-for-china/'),pricing=htmlFor('/pricing/'),home=htmlFor('/'),faq=htmlFor('/faq/'),servers=htmlFor('/servers/');
 assert.ok(china.includes('60GB monthly plan from ¥5.99'));assert.ok(pricing.includes('Find a plan that fits.'));assert.ok(pricing.includes('plan-finder'));assert.ok(!/<article[^>]+data-plan=/.test(pricing)); // The user explicitly requested guide-first. Actual prices are covered by plan-finder and browser tests.assert.ok(!china.includes('200GB monthly plan from ¥9'));
 assert.ok(home.includes('href="/guide/ios/"')&&home.includes('href="/guide/android/"'));assert.ok(!home.includes('Install the official WireGuard app'));
 assert.ok(faq.includes('Dodo Payments'));assert.ok(!faq.includes('All checkout is processed securely by Stripe'));
 assert.ok(!servers.includes('2,000+ users')&&!servers.includes('99.9% Uptime SLA')&&!servers.includes('80+ servers'));
 assert.ok(htmlFor('/trial/').includes('currently unavailable'));assert.ok(!htmlFor('/success/').includes('Payment Successful!'));
});
test('all crawlable internal links from sitemap pages resolve to exported files',()=>{
 for(const url of urls){const p=new URL(url).pathname;
  for(const h of get(htmlFor(p),/<a[^>]+href="([^"]+)"/g)){
   if(!h.startsWith('/')||h.startsWith('//')||h.startsWith('/api/'))continue;
   const route=new URL(h,site).pathname;let f=path.join(out,route.replace(/^\//,''));
   if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
   assert.ok(fs.existsSync(f)||fs.existsSync(f+'.html'),p+' -> '+h);
  }
 }
});

test('search engine ownership stays verifiable after static export',()=>{
 assert.ok(fs.existsSync(path.join(out,'googlea1edb2fddcdbae06.html')),'Google HTML ownership file');
 assert.equal(get(htmlFor('/'),/<meta name="msvalidate\.01" content="([A-F0-9]+)"/g).length,1,'Bing ownership marker');
});
