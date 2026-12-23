const {test}=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{buildSync}=require('esbuild'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'climax-auto-'));
buildSync({entryPoints:[path.resolve(__dirname,'../worker/climax-auto-sales.ts'),path.resolve(__dirname,'../worker/climax-stock.ts')],bundle:true,format:'cjs',platform:'node',outdir:dir});
const {reserveClimaxSale,confirmClimaxPayment,cancelClimaxReservation,revealPaidClimaxLogin,verifiedStockAvailability}=require(path.join(dir,'climax-auto-sales.js'));
const {parseClimaxStock,climaxStockHandler}=require(path.join(dir,'climax-stock.js'));
async function fixture(n=2){
 const db=new DatabaseSync(':memory:');
 for(const f of ['0006_climax_stock.sql','0007_climax_automatic_sales.sql'])db.exec(fs.readFileSync(path.resolve(__dirname,'../migrations',f),'utf8'));
 const stock=Array.from({length:n},(_,i)=>({username:'fixture-user-'+i,password:'fixture-password-'+i,plan:'1 month',bought:'2026-12-21',status:'unused'}));
 function prepare(sql){let args=[];return{bind(...values){args=values;return this;},async first(){return db.prepare(sql).get(...args)??null;},async all(){return{results:db.prepare(sql).all(...args),success:true};},runSync(){return{success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}};},async run(){return this.runSync();}};}
 const env={CLIMAX_STOCK_JSON:JSON.stringify(stock),DB:{prepare,async batch(q){db.exec('BEGIN');try{const r=q.map(x=>x.runSync());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}}};
 const eligible=new Set((await parseClimaxStock(env.CLIMAX_STOCK_JSON)).map(x=>x.id));
 const approval={enabled:true,gateway:'fixture-approved',productId:'fixture-product',amountMinor:1299,currency:'CNY',eligibleStockIds:eligible};
 const request=(i)=>({saleId:'sale-'+i,userId:'user-'+i});
 const proof=(i)=>({verified:true,gateway:approval.gateway,productId:approval.productId,amountMinor:1299,currency:'CNY',quantity:1,status:'succeeded',...request(i),paymentId:'payment-'+i});
 return {db,env,stock,eligible,approval,request,proof};
}
test('disabled, preview and unverified inventory cannot reserve',async()=>{
 const f=await fixture();
 for(const [env,approval] of [[f.env,{...f.approval,enabled:false}],[{...f.env,STEA_PREVIEW:'1'},f.approval],[f.env,{...f.approval,eligibleStockIds:new Set()}]]){
  assert.equal((await reserveClimaxSale(env,approval,f.request(1))).ok,false);
 }
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM climax_stock_assignments').get().n,0);
});
test('35 simultaneous attempts allocate only 30 stock accounts, duplicate requests do not oversell',async()=>{
 const f=await fixture(30);
 const all=await Promise.all(Array.from({length:35},(_,i)=>reserveClimaxSale(f.env,f.approval,f.request(i))));
 assert.equal(all.filter(x=>x.ok).length,30);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM climax_stock_assignments').get().n,30);
 const state=await verifiedStockAvailability(f.env,f.eligible);
 assert.equal(state.remaining,0);assert.equal(state.soldOut,true);
 const one=all.find(x=>x.ok);assert.equal((await reserveClimaxSale(f.env,f.approval,{saleId:one.saleId,userId:'intruder'})).ok,false);
 assert.equal((await reserveClimaxSale(f.env,f.approval,f.request(Number(one.saleId.slice(5))))).ok,true);
});
test('wrong user, amount, currency, quantity, gateway, product, status or unverified proof never unlocks',async()=>{
 const f=await fixture();await reserveClimaxSale(f.env,f.approval,f.request(1));
 for(const patch of [{verified:false},{amountMinor:1298},{currency:'USD'},{quantity:2},{productId:'other'},{gateway:'unknown'},{userId:'intruder'},{status:'failed'}]){
  assert.equal((await confirmClimaxPayment(f.env,{...f.proof(1),...patch})).ok,false);
 }
 assert.equal(await revealPaidClimaxLogin(f.env,'user-1','sale-1'),null);
});
test('paid transaction checks identity and replay; only its authenticated user can obtain login',async()=>{
 const f=await fixture();
 await reserveClimaxSale(f.env,f.approval,f.request(1));await reserveClimaxSale(f.env,f.approval,f.request(2));
 assert.equal((await confirmClimaxPayment(f.env,f.proof(1))).ok,true);
 assert.equal((await confirmClimaxPayment(f.env,f.proof(1))).ok,true);
 assert.equal((await confirmClimaxPayment(f.env,{...f.proof(2),paymentId:'payment-1'})).ok,false);
 assert.equal(await revealPaidClimaxLogin(f.env,'user-2','sale-1'),null);
 assert.equal(await revealPaidClimaxLogin(f.env,'user-2','sale-2'),null);
 const result=await revealPaidClimaxLogin(f.env,'user-1','sale-1');
 assert.equal(result.username,f.stock[0].username);assert.equal(result.password,f.stock[0].password);
 assert.deepEqual(await revealPaidClimaxLogin(f.env,'user-1','sale-1'),result);
 assert.equal(await revealPaidClimaxLogin({...f.env,STEA_PREVIEW:'1'},'user-1','sale-1'),null);
 assert(!JSON.stringify(f.db.prepare('SELECT * FROM climax_auto_sales').all()).includes('fixture-password'));
});
test('terminal unpaid proof required for release; paid allocation never released',async()=>{
 const f=await fixture(1);await reserveClimaxSale(f.env,f.approval,f.request(1));
 assert.equal((await cancelClimaxReservation(f.env,{verified:false,gateway:f.approval.gateway,saleId:'sale-1',finalUnpaid:true})).ok,false);
 assert.equal((await reserveClimaxSale(f.env,f.approval,f.request(2))).ok,false);
 assert.equal((await cancelClimaxReservation(f.env,{verified:true,gateway:f.approval.gateway,saleId:'sale-1',finalUnpaid:true})).ok,true);
 assert.equal((await confirmClimaxPayment(f.env,f.proof(1))).ok,false);
 assert.equal((await reserveClimaxSale(f.env,f.approval,f.request(2))).ok,true);
 await confirmClimaxPayment(f.env,f.proof(2));
 assert.equal((await cancelClimaxReservation(f.env,{verified:true,gateway:f.approval.gateway,saleId:'sale-2',finalUnpaid:true})).ok,false);
});
test('manual allocation cannot take automatic reserved accounts or impersonate automatic reference',async()=>{
 const f=await fixture();await reserveClimaxSale(f.env,f.approval,f.request(1));
 const [a,b]=await parseClimaxStock(f.env.CLIMAX_STOCK_JSON);
 const req=async body=>climaxStockHandler(new Request('https://fixture.invalid/api/admin/climax-stock',{method:'POST',headers:{Origin:'https://fixture.invalid','Content-Type':'application/json'},body:JSON.stringify(body)}),f.env);
 assert.equal((await req({id:a.id,action:'reveal'})).status,409);
 assert.equal((await req({id:b.id,action:'reserve',reference:'auto:fake',confirmed:true})).status,400);
 assert.equal((await req({id:a.id,action:'reserve',reference:'manual1',confirmed:true})).status,409);
 assert.equal((await req({id:b.id,action:'reserve',reference:'manual2',confirmed:true})).status,200);
 assert.equal((await verifiedStockAvailability(f.env,f.eligible)).soldOut,true);
});
