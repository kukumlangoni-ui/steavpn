const {test}=require('node:test'), assert=require('node:assert/strict'), {buildSync}=require('esbuild'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'guided-shop-'));buildSync({entryPoints:[path.resolve(__dirname,'../lib/guided-shop.ts'),path.resolve(__dirname,'../lib/plan-finder.ts')],bundle:true,format:'cjs',platform:'node',outdir:dir});
const {guidedRecommendations,compareCurrentOptions}=require(path.join(dir,'guided-shop.js')),{checkoutProduct,PLANS}=require(path.join(dir,'plan-finder.js'));
const p={purpose:'travel',country:'CN',device:'ios',devices:1,connection:'app',allowance:'either',duration:'14'};
test('iPhone 14-day app preference shows current longer setup-link alternatives first, and the exact planned app option separately',()=>{const r=guidedRecommendations(p);assert.equal(r.available[0].plan.id,'lite-monthly');assert(r.available[0].differences.includes('connection'));assert(r.available[0].differences.includes('longer'));assert(r.available.every(o=>o.plan.days>=14&&o.plan.status==='manual'));assert(r.planned.some(o=>o.plan.id==='app-login-14-planned'));assert(r.planned.every(o=>!checkoutProduct(o.plan)));assert.equal(r.inquiries.length,0)});
test('duration never shortened and no unverified platform is passed off as ready',()=>{for(const duration of ['7','14','30','60','90','180','365']){const r=guidedRecommendations({...p,duration});assert(r.available.every(o=>o.plan.days>=Number(duration)));}assert.equal(guidedRecommendations({...p,device:'tv'}).available.length,0)});
test('explicit unlimited gets visibly capped alternatives, not a false unlimited guarantee',()=>{const r=guidedRecommendations({...p,allowance:'unlimited'});assert(r.available.every(o=>o.differences.includes('allowance')&&o.plan.allowance==='capped'));});
test('budget is honored if possible, otherwise closest option is explicitly over budget',()=>{const r=guidedRecommendations({...p,budget:6});assert(r.available.every(o=>o.plan.priceCny<=6));const low=guidedRecommendations({...p,budget:1});assert.equal(low.available.length,1);assert(low.available[0].differences.includes('budget'));});
test('one-time requests do not get substituted with timed plans; Android quote remains inquiry',()=>{const r=guidedRecommendations({...p,device:'android',allowance:'one-time',duration:'one-time'});assert(r.available.every(o=>o.plan.allowance==='one-time'));const android=guidedRecommendations({...p,device:'android',duration:'30'});const offer=android.inquiries.find(o=>o.plan.id==='android-app-monthly');assert.equal(offer.plan.priceCny,12.99);assert.equal(checkoutProduct(offer.plan),undefined);assert.equal(PLANS.filter(x=>checkoutProduct(x)).length,8)});

test('both methods are visible together, all current matching plans remain accessible',()=>{
 const r=guidedRecommendations({...p,device:'android',connection:'either',allowance:'either',duration:'14'});
 const cards=compareCurrentOptions(r);
 assert.equal(cards[0].plan.id,'lite-monthly');
 assert.equal(cards[1].plan.id,'android-app-monthly');
 assert(cards.some(o=>o.plan.id==='basic-monthly'));
 assert(cards.some(o=>o.plan.id==='advanced-monthly'));
 assert.equal(cards.length,r.available.length+r.inquiries.length);
 assert.equal(new Set(cards.map(o=>o.plan.id)).size,cards.length);
});
test('Android inquiry still visible for unlimited or multiple devices, never claims confirmed data or checkout',()=>{
 const r=guidedRecommendations({...p,device:'android',devices:2,connection:'either',allowance:'unlimited',duration:'14'});
 const inquiry=r.inquiries.find(o=>o.plan.id==='android-app-monthly');
 assert.equal(inquiry.plan.allowance,'unconfirmed');
 assert(inquiry.differences.includes('unconfirmed-allowance'));
 assert(inquiry.differences.includes('compatibility'));
 assert.equal(checkoutProduct(inquiry.plan),undefined);
 assert(r.planned.some(o=>o.plan.allowance==='unlimited'));
 assert(r.available.every(o=>o.differences.includes('allowance')));
});
