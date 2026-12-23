const {test}=require('node:test');
const assert=require('node:assert/strict');
const {VPN_SUPPLIERS}=require('../lib/vpn-suppliers.ts');
const {SUPPLIER_BRIEFS,MONTHLY_COSTS,estimateGrossMargin}=require('../lib/vpn-supplier-briefs.ts');
test('each listed supplier has a complete decision brief and safe public links',()=>{
 assert.deepEqual(Object.keys(SUPPLIER_BRIEFS).sort(),VPN_SUPPLIERS.map(s=>s.id).sort());
 for(const [id,brief] of Object.entries(SUPPLIER_BRIEFS)){
  for(const key of ['focus','wholesale','startup','devices','data','fulfillment','trial','next','evidence']) assert.ok(brief[key],`${id}: ${key}`);
  for(const link of brief.links||[]) assert.equal(new URL(link.url).protocol,'https:');
 }
});
test('monthly margin uses source basis and precise arithmetic; pending rates never default to zero',()=>{
 const w=estimateGrossMargin('worldvpn',19.99);assert.equal(w.cost,6.7083);assert.equal(w.gross,19.99-6.7083);assert.ok(w.basis);
 assert.ok(estimateGrossMargin('vpnhood',1).gross<0);
 for(const id of ['enova','royalnetwork','lumeraya','manual','vitamindata']) assert.equal(estimateGrossMargin(id,19.99),null);
 for(const v of [0,-1,NaN,Infinity]) assert.equal(estimateGrossMargin('worldvpn',v),null);
 assert.ok(Object.keys(MONTHLY_COSTS).every(id=>SUPPLIER_BRIEFS[id]));
});
const {SUPPLIER_COMPARISON,matchesDelivery,priceOrder}=require('../lib/vpn-supplier-filters.ts');
test('comparison categories include all suppliers without permitting research-only sales',()=>{
 assert.deepEqual(Object.keys(SUPPLIER_COMPARISON).sort(),VPN_SUPPLIERS.map(s=>s.id).sort());
 const sonnet=VPN_SUPPLIERS.find(s=>s.id==='sonnet');assert.deepEqual(sonnet.methods,[]);assert.ok(matchesDelivery(SUPPLIER_COMPARISON.sonnet.delivery,'link'));assert.equal(SUPPLIER_COMPARISON.sonnet.funding,'retail');
 assert.ok(matchesDelivery('both','link')&&matchesDelivery('both','app'));assert.ok(!matchesDelivery('app','link'));
 assert.equal(priceOrder('enova','monthly',undefined),Infinity);assert.equal(priceOrder('sanmao','monthly',undefined),Infinity);
 assert.equal(priceOrder('sanmao','equivalent'),12.99/12);assert.equal(priceOrder('enova','startup'),0);assert.equal(priceOrder('sonnet','startup'),Infinity);
});

test('new supplier leads are browseable but not available for customer assignment',()=>{
 const leads=['vpnprous','trustvpn','royalping','orrisvpn','protectedvpn','gamersvpn'];
 const {validSupplierMethod}=require('../lib/vpn-suppliers.ts');
 for(const id of leads){
  assert.equal(VPN_SUPPLIERS.filter(s=>s.id===id).length,1);
  assert.deepEqual(VPN_SUPPLIERS.find(s=>s.id===id).methods,[]);
  assert.equal(validSupplierMethod(id,'app'),false);
  assert.equal(validSupplierMethod(id,'link'),false);
 }
 for(const id of ['trustvpn','royalping','orrisvpn','lumeraya']) assert.ok(matchesDelivery(SUPPLIER_COMPARISON[id].delivery,'link'));
 assert.equal(SUPPLIER_COMPARISON.vpnprous.startup,15*6.7083);
 assert.equal(MONTHLY_COSTS.vpnprous.yuan,15*6.7083/50);
 assert.equal(MONTHLY_COSTS.trustvpn.yuan,119/12.3713);
 assert.equal(SUPPLIER_COMPARISON.royalping.data,'capped');
 for(const id of ['royalping','orrisvpn','protectedvpn','enova','lumeraya']) assert.equal(estimateGrossMargin(id,19.99),null);
 assert.equal(SUPPLIER_COMPARISON.trustvpn.startup,undefined);
});

test('activated suppliers are explicit founder-confirmed manual relationships, not inferred from offers',()=>{
 const {ACTIVATED_SUPPLIERS,getSupplierActivation}=require('../lib/admin/supplier-activation.ts');
 assert.deepEqual(Object.keys(ACTIVATED_SUPPLIERS).sort(),['climax','sanmao','vpn07']);
 assert.equal(getSupplierActivation('sanmao').method,'link');
 assert.equal(getSupplierActivation('vpn07').method,'link');
 assert.equal(getSupplierActivation('climax').method,'app');
 for(const id of ['sonnet','artemida','resellvpn','enova','trustvpn','vpnprous','royalping','orrisvpn','gamersvpn','toString']) assert.equal(getSupplierActivation(id),undefined);
});
