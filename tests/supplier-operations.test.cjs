// Isolated data and mocked provider responses. No network and no production credentials.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {buildSync}=require('esbuild');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'steavpn-operations-'));
const compiled=path.join(dir,'admin.cjs');
buildSync({entryPoints:[path.join(__dirname,'../worker/admin.ts')],bundle:true,platform:'node',format:'cjs',outfile:compiled});
const {handleAdminApi}=require(compiled);
const db=new DatabaseSync(':memory:');
let writes=0,reads=0;
const env={ADMIN_API_TOKEN:'fixture-only',AUTH_SECRET:'isolated',DB:{prepare(sql){
 assert.match(sql,/^SELECT\s/);reads++;
 return {async all(){return {success:true,results:db.prepare(sql).all()};},async run(){writes++;throw Error('writes not allowed');}};
}}};
const originalFetch=globalThis.fetch;
let calls=[],mockResponse;
before(()=>{
 db.exec(`CREATE TABLE orders(id TEXT,email TEXT,vpn_link TEXT,supplier_id TEXT,status TEXT,currency TEXT,amount_cents INTEGER);
 CREATE TABLE customers(id TEXT,email TEXT,vpn_link TEXT,supplier_id TEXT,status TEXT);
 INSERT INTO orders VALUES
 ('1','private-email','private-link','climax','paid','CNY',599),
 ('2','private-email','private-link','climax','delivered','cny',999),
 ('3','private-email','private-link','climax','fulfilled','USD',200),
 ('4','private-email','private-link','artemida','paid','RUB',11000),
 ('5','private-email','private-link','climax','delivered','CNY',NULL),
 ('6','private-email','private-link','climax','failed','CNY',10000),
 ('7','private-email','private-link',NULL,'paid','USD',100),
 ('8','private-email','private-link','unknown-private-supplier','delivered','CNY',1250),
 ('9','private-email','private-link','climax','paid',NULL,200);
 INSERT INTO customers VALUES
 ('1','private-customer','private-link','climax','Active'),
 ('2','private-customer','private-link','climax','Pending'),
 ('3','private-customer','private-link',NULL,'Active'),
 ('4','private-customer','private-link','unknown-private-supplier','Expired');`);
 globalThis.fetch=async(url,options)=>{calls.push({url,options});return mockResponse(url,options)};
});
after(()=>{globalThis.fetch=originalFetch;db.close();fs.rmSync(dir,{recursive:true,force:true});});
async function api(overrides={},authenticated=true,method='GET'){
 const url=new URL('https://fixture.invalid/api/admin/supplier-operations');
 const response=await handleAdminApi(new Request(url,{method,headers:authenticated?{Authorization:'Bearer fixture-only'}:{}}),{...env,...overrides},url);
 return {status:response.status,body:await response.json(),cache:response.headers.get('cache-control')};
}
test('admin only: unauthorized and wrong method do not query DB or call provider',async()=>{
 const a=await api({},false);assert.equal(a.status,401);assert.equal(a.cache,'no-store');
 assert.equal((await api({},true,'POST')).status,404);assert.equal(reads,0);assert.equal(calls.length,0);
});
test('read-only aggregates, no cross-currency sums, no unknown supplier ID or user data, no provider call without secrets',async()=>{
 const result=await api();assert.equal(result.status,200);assert.equal(result.cache,'no-store');
 const climax=result.body.rows.find(r=>r.supplierId==='climax');
 assert.deepEqual(climax,{supplierId:'climax',orders:6,paid:2,delivered:3,other:1,customers:2,activeCustomers:1,paidAmounts:[{currency:'CNY',ordersWithAmount:1,amountCents:599}],deliveredAmounts:[{currency:'CNY',ordersWithAmount:1,amountCents:999},{currency:'USD',ordersWithAmount:1,amountCents:200}],missingAmounts:2});
 const missing=result.body.rows.find(r=>r.supplierId===null);assert.equal(missing.orders,2);assert.equal(missing.customers,2);
 assert.equal(result.body.connections.artemida.state,'not-connected');assert.equal(result.body.connections.resellvpn.state,'not-connected');
 assert.doesNotMatch(JSON.stringify(result.body),/private-|unknown-private|balance|debt|profit|expense/i);
 assert.equal(calls.length,0);assert.equal(writes,0);
});
test('configured read-only balance adapters use documented URL, headers, no redirect, and sanitized output',async()=>{
 calls=[];mockResponse=url=>Response.json(url.includes('artemida')?{ok:true,data:{balance:1840,currency:'RUB',api_key:'never-return'}}:{success:true,balance:150,currency:'USD',secret:'never-return'});
 const result=await api({ARTEMIDA_API_KEY:'fixture-artemida',RESELLPORTAL_API_KEY:'fixture-key',RESELLPORTAL_API_SECRET:'fixture-secret'});
 assert.equal(calls.length,2);const a=calls.find(c=>c.url.includes('artemida')),r=calls.find(c=>c.url.includes('resellportal'));
 assert.equal(a.url,'https://artemida.cc/v1/balance');assert.equal(a.options.headers.Authorization,'Bearer fixture-artemida');
 assert.equal(r.url,'https://panel.resellportal.com/wp-json/resellportal/v1/balance');assert.equal(r.options.headers['X-API-Key'],'fixture-key');assert.equal(r.options.headers['X-API-Secret'],'fixture-secret');
 for(const call of calls){assert.equal(call.options.method,'GET');assert.equal(call.options.redirect,'error');assert.ok(call.options.signal);}
 assert.equal(result.body.connections.artemida.balance,1840);assert.equal(result.body.connections.artemida.currency,'RUB');
 assert.equal(result.body.connections.resellvpn.balance,150);assert.equal(result.body.connections.resellvpn.currency,'USD');
 assert.doesNotMatch(JSON.stringify(result.body),/fixture-(?:artemida|secret|key)|never-return/);
});
test('partial secrets and preview do not issue supplier requests',async()=>{
 calls=[];await api({RESELLPORTAL_API_KEY:'fixture-key'});assert.equal(calls.length,0);
 const result=await api({STEA_PREVIEW:'1',ARTEMIDA_API_KEY:'fixture-artemida',RESELLPORTAL_API_KEY:'fixture-key',RESELLPORTAL_API_SECRET:'fixture-secret'});assert.equal(calls.length,0);assert.equal(result.body.connections.artemida.state,'not-connected');
});
test('malformed payload, failed response and thrown fetch fail closed without token or fabricated balance',async()=>{
 for(const mock of [()=>Response.json({ok:true,data:{balance:'1840',currency:'RUB'},success:true,balance:150,currency:'EUR'}),()=>new Response('error token: fixture-key',{status:403}),()=>{throw Error('fixture-secret');}]){
  mockResponse=mock;const {body}=await api({ARTEMIDA_API_KEY:'fixture-artemida',RESELLPORTAL_API_KEY:'fixture-key',RESELLPORTAL_API_SECRET:'fixture-secret'});
  for(const v of Object.values(body.connections))assert.deepEqual(v,{state:'connection-failed'});
 }
 assert.equal(writes,0);
});
