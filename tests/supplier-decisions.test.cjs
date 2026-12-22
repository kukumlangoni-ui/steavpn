const {test}=require('node:test');
const a=require('node:assert/strict');
const {parseSupplierOffers,defaultStage,margin,rankSupplier}=require('../lib/admin/supplier-decisions.ts');
test('private offers are validated and unknown or invalid prices stay unknown',()=>{
 const data=parseSupplierOffers({resellvpn:{stage:'focus',monthly:{yuan:11.7355,basis:'quote'},badge:'Reply',comparison:{startup:134.12,data:'unlimited',fake:1},password:'never'},rogue:{stage:'wrong',monthly:{yuan:-1,basis:'bad'}},vpn07:{plans:[{label:'60 GB',yuan:9.9,basis:'retail'}],platforms:['Android',123]}});
 a.equal(data.resellvpn.monthly.yuan,11.7355);a.equal(data.resellvpn.comparison.startup,134.12);a.equal(data.resellvpn.password,undefined);a.equal(data.rogue.monthly,undefined);a.deepEqual(data.vpn07.platforms,['Android']);a.equal(data.vpn07.plans[0].yuan,9.9);
 a.equal(margin(undefined,19.99),null);a.equal(margin(11.7355,19.99).gross,19.99-11.7355);a.equal(margin(12,5).gross,-7);
});
test('priority ordering keeps affordability and incomplete quotes explicit',()=>{
 a.equal(defaultStage('vpn07','priority'),'focus');a.equal(defaultStage('worldvpn','hold'),'hold');a.ok(rankSupplier('vpn07','focus')<rankSupplier('enova','focus'));
});
