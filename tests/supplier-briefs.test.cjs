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
