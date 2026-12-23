const {test}=require('node:test');
const assert=require('node:assert/strict');
const {buildSync}=require('esbuild');const path=require('node:path');const fs=require('node:fs');const os=require('node:os');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stea-finder-test-'));buildSync({entryPoints:[path.resolve(__dirname,'../lib/plan-finder.ts')],bundle:true,platform:'node',format:'cjs',outfile:path.join(dir,'catalog.cjs')});
const {PLANS,findMatches,checkoutProduct,validPreferences}=require(path.join(dir,'catalog.cjs'));
const {evaluateActivation,DEFAULT_PROVIDER_CONFIG}=require('../worker/provider-fulfillment.ts');
const prefs={country:'TZ',device:'android',devices:2,connection:'link',allowance:'unlimited',duration:'7'};
test('short, unlimited, link recommendation is planned and cannot start checkout',()=>{
 const result=findMatches(prefs);
 assert.deepEqual(result.map(x=>x.plan.id),['unlimited-link-7']);
 assert.equal(result[0].plan.status,'coming-soon');assert.equal(checkoutProduct(result[0].plan),undefined);
});
test('only existing 8 products can be bought; initial prices are preserved',()=>{
 const old=PLANS.filter(p=>p.status==='manual');assert.equal(old.length,8);
 assert.equal(old.find(p=>p.id==='lite-monthly').priceCny,5.99);
 assert.ok(old.every(p=>checkoutProduct(p)?.startsWith('pdt_')));
 assert.ok(PLANS.filter(p=>p.status==='coming-soon').every(p=>checkoutProduct(p)===undefined&&!p.productId));
 assert.equal(checkoutProduct({...PLANS[0],productId:'fake'}),undefined);
});
test('iPhone native app or incompatible device counts are not recommended',()=>{
 assert.equal(findMatches({...prefs,device:'ios',connection:'app',duration:'30'}).length,0);
 assert.equal(findMatches({...prefs,devices:3}).length,0);
 assert.equal(findMatches({...prefs,budget:7}).length,0);
 assert.equal(findMatches({...prefs,device:'tv'}).length,0);
});
test('monthly capped options are manual, budget filters cost and region remains unverified',()=>{
 const r=findMatches({...prefs,allowance:'capped',duration:'30',budget:10,country:'CN'});
 assert.deepEqual(r.map(x=>x.plan.id),['lite-monthly','basic-monthly']);
 assert.ok(r.every(x=>x.needsConfirmation));
});
test('one-time plans do not get routed as timed plans; 180-day app offers remain planned',()=>{
 const r=findMatches({...prefs,allowance:'one-time',duration:'one-time',connection:'either'});
 assert.ok(r.every(x=>x.plan.allowance==='one-time'));
 assert.equal(findMatches({...prefs,connection:'app',duration:'180'})[0].plan.id,'unlimited-app-180');
 assert.equal(validPreferences({...prefs,country:'oops'}),false);
});
const gate={config:{provider:'artemida',mode:'approved',walletCurrency:'RUB',minimumReserveMinor:50,maxOrderMinor:15000},quote:{provider:'artemida',planId:'unlimited-link-30',amountMinor:12000,currency:'RUB',deviceLimit:2,marketVerified:true,expiresAt:2000},payment:{paymentId:'fixture',productId:'planned-test',amountMinor:1799,currency:'CNY',verified:true},expectedProductId:'planned-test',expectedAmountMinor:1799,expectedCurrency:'CNY',balanceMinor:20000,devices:2,alreadyProvisioned:false,now:1000};
test('default providers are disabled; guard requires verified payment, eligibility, idempotency and wallet reserve',()=>{
 assert.equal(DEFAULT_PROVIDER_CONFIG.artemida,'coming-soon');
 assert.equal(DEFAULT_PROVIDER_CONFIG.resellportal,'coming-soon');
 assert.equal(evaluateActivation({...gate,config:{...gate.config,mode:'coming-soon'}}).reason,'provider-disabled');
 assert.equal(evaluateActivation({...gate,payment:{...gate.payment,verified:false}}).reason,'payment-not-verified');
 assert.equal(evaluateActivation({...gate,payment:{...gate.payment,amountMinor:100}}).reason,'payment-not-verified');
 assert.equal(evaluateActivation({...gate,quote:{...gate.quote,marketVerified:false}}).reason,'incompatible-or-stale-quote');
 assert.equal(evaluateActivation({...gate,quote:{...gate.quote,expiresAt:500}}).reason,'incompatible-or-stale-quote');
 assert.equal(evaluateActivation({...gate,alreadyProvisioned:true}).reason,'already-provisioned');
 assert.equal(evaluateActivation({...gate,balanceMinor:12000}).reason,'insufficient-credit');
 assert.deepEqual(evaluateActivation(gate),{ok:true,operationKey:'stea:fixture:artemida'});
});

test('short trip may use a longer current plan, but never one shorter than the stay',()=>{
 const matches=findMatches({...prefs,purpose:'travel',duration:'7',connection:'either',allowance:'either',device:'ios',devices:1});
 assert.equal(matches[0].plan.id,'lite-monthly');assert.ok(matches.every(x=>x.plan.days>=7));
 assert.ok(matches.some(x=>x.plan.id==='unlimited-link-7'&&x.plan.status==='coming-soon'));
 assert.ok(findMatches({...prefs,purpose:'student',duration:'365',connection:'either',allowance:'either'}).every(x=>x.plan.days>=365));
 assert.equal(findMatches({...prefs,purpose:'invalid'}).length,0);
});

test('founder-confirmed unlimited device allowance applies only to the existing manual plans, not unverified Android or planned plans',()=>{assert(PLANS.filter(p=>p.status==='manual').every(p=>p.unlimitedDevices===true));assert(PLANS.filter(p=>p.status!=='manual').every(p=>!p.unlimitedDevices));assert(PLANS.filter(p=>p.status==='manual').every(p=>p.allowance!=='unlimited'));});
