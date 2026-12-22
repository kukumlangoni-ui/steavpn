// Run with Node 24+; isolated SQLite fixture, no network or real credentials.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { buildSync } = require('esbuild');
const { readFileSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const cwd = join(__dirname, '..');
const tmp = mkdtempSync(join(tmpdir(), 'steavpn-supplier-test-'));
const compiled = join(tmp, 'admin.cjs');
buildSync({ entryPoints: [join(cwd, 'worker/admin.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: compiled });
const { handleAdminApi } = require(compiled);
const db = new DatabaseSync(':memory:');
class Statement {
  constructor(sql, values = []) { this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.sql, values); }
  async first() { return db.prepare(this.sql).get(...this.values) || null; }
  async all() { return { success: true, results: db.prepare(this.sql).all(...this.values) }; }
  async run() { return { success: true, meta: { changes: Number(db.prepare(this.sql).run(...this.values).changes) } }; }
}
const env = {
  ADMIN_API_TOKEN: 'fixture-admin', AUTH_SECRET: 'isolated-fixture-only',
  DB: { prepare: sql => new Statement(sql), batch: async stmts => {
    db.exec('BEGIN');
    try { const out = []; for (const stmt of stmts) out.push(await stmt.run()); db.exec('COMMIT'); return out; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  } }
};
async function api(path, method = 'GET', body, authenticated = true) {
  const url = new URL('https://fixture.invalid' + path);
  const headers = {'content-type': 'application/json'};
  if (authenticated) headers.authorization = 'Bearer fixture-admin';
  const request = new Request(url, {method, headers, ...(body ? {body: JSON.stringify(body)} : {})});
  const response = await handleAdminApi(request, env, url);
  return { status: response.status, data: await response.json(), cache: response.headers.get('cache-control') };
}
before(() => {
  db.exec(readFileSync(join(cwd,'migrations/0001_init.sql'),'utf8'));
  // Production customers table predates the tracked migrations; recreate its
  // required columns for this isolated fixture, then apply new migration.
  db.exec(`CREATE TABLE customers (
    id TEXT PRIMARY KEY, email TEXT, name TEXT, phone TEXT, plan_name TEXT, start_date TEXT, due_date TEXT,
    status TEXT, vpn_link TEXT, notes TEXT, last_reminder_sent TEXT, created_at TEXT DEFAULT (datetime('now'))
  );
  INSERT INTO customers(id,email,name,plan_name,status,vpn_link,notes) VALUES('legacy','legacy@example.invalid','Legacy','Lite Monthly','Active','https://fixture.invalid/legacy','keep notes');
  INSERT INTO orders(id,email,plan_name,status,vpn_link) VALUES('legacy-order','legacy@example.invalid','Lite Monthly','delivered','https://fixture.invalid/legacy');
  INSERT INTO orders(id,email,plan_name,status) VALUES('app-order','app@example.invalid','Monthly','paid'),('failed','failed@example.invalid','Monthly','failed'),('link-order','link@example.invalid','Monthly','paid');`);
  db.exec(readFileSync(join(cwd,'migrations/0005_manual_suppliers.sql'),'utf8'));
});
after(() => { db.close(); rmSync(tmp,{recursive:true,force:true}); });
const dates = {start_date:'2026-12-21',due_date:'2027-01-21'};
const app = {supplier_id:'climax',access_method:'app',...dates,manual_handoff_confirmed:true};
test('migration preserves existing access and notes, gives legacy rows link mode', () => {
  assert.deepEqual({...db.prepare('SELECT vpn_link, notes, access_method, supplier_id FROM customers WHERE id=?').get('legacy')}, {
    vpn_link:'https://fixture.invalid/legacy', notes:'keep notes', access_method:'link', supplier_id:null});
});
test('admin authorization required and responses no-store', async () => {
  const r=await api('/api/admin/orders','GET',undefined,false);
  assert.equal(r.status,401); assert.equal(r.cache,'no-store');
});
test('reject incompatible supplier/method, unconfirmed manual access, or bad dates', async () => {
  for (const body of [{...app,supplier_id:'artemida'},{...app,manual_handoff_confirmed:false},{...app,due_date:'2025-01-01'},{...app,vpn_link:'fixture-secret'}]) {
    assert.equal((await api('/api/admin/orders/app-order/fulfill','POST',body)).status,400);
  }
  assert.equal(db.prepare("SELECT status FROM orders WHERE id='app-order'").get().status,'paid');
});
test('failed order cannot be delivered', async () => {
  assert.equal((await api('/api/admin/orders/failed/fulfill','POST',app)).status,409);
});
test('manual app handoff records supplier and no password or fake subscription link', async () => {
  const r=await api('/api/admin/orders/app-order/fulfill','POST',app);
  assert.equal(r.status,200);
  assert.equal(r.data.order.supplier_id,'climax'); assert.equal(r.data.order.access_method,'app');
  assert.equal(r.data.order.vpn_link,null); assert.equal(r.data.customer.vpn_link,null);
  assert.equal(r.data.customer.supplier_id,'climax');
  const orders=await api('/api/admin/orders');
  assert.equal(orders.data.orders.find(o=>o.id==='app-order').access_method,'app');
});
test('legacy link fulfillment is unchanged and selected link provider persists', async () => {
  const r=await api('/api/admin/orders/link-order/fulfill','POST',{...dates,supplier_id:'artemida',access_method:'link',vpn_link:'https://fixture.invalid/sub'});
  assert.equal(r.status,200); assert.equal(r.data.customer.vpn_link,'https://fixture.invalid/sub');
  assert.equal(r.data.customer.supplier_id,'artemida');
  const legacy=await api('/api/admin/orders/legacy-order/fulfill','POST',{...dates,vpn_link:'https://fixture.invalid/legacy-new'});
  assert.equal(legacy.status,200); assert.equal(legacy.data.customer.notes,'keep notes');
});
test('manual customer creation requires confirmation for active app and never stores link as app credential', async () => {
  const base={email:'new@example.invalid',plan_name:'Monthly',...app};
  assert.equal((await api('/api/admin/customers','POST',{...base,manual_handoff_confirmed:false})).status,400);
  const r=await api('/api/admin/customers','POST',{...base,status:'Pending',manual_handoff_confirmed:false});
  assert.equal(r.status,201); assert.equal(r.data.customer.access_method,'app');
  const path='/api/admin/customers/'+r.data.customer.id;
  assert.equal((await api(path,'PATCH',{status:'Active'})).status,400);
  assert.equal((await api(path,'PATCH',{status:'Active',manual_handoff_confirmed:true})).status,200);
  assert.equal((await api(path,'PATCH',{vpn_link:'fixture-secret'})).status,400);
});

test('supplier quote data requires admin authorization and is never cached', async()=>{
 const endpoint='/api/admin/supplier-research';
 env.SUPPLIER_RESEARCH_JSON=JSON.stringify({resellvpn:{badge:'private fixture',monthly:{yuan:12,basis:'fixture quote'},password:'must not leak'}});
 env.SUPPLIER_RESEARCH_EXTRA_JSON=JSON.stringify({vpn07:{badge:'waiting'}});
 try{
  const denied=await api(endpoint,'GET',undefined,false);
  assert.equal(denied.status,401); assert.equal(denied.data.offers,undefined);
  const granted=await api(endpoint);
  assert.equal(granted.status,200);assert.equal(granted.cache,'no-store');
  assert.equal(granted.data.offers.resellvpn.monthly.yuan,12);
  assert.equal(granted.data.offers.resellvpn.password,undefined);
  assert.equal(granted.data.offers.vpn07.badge,'waiting');
 } finally { delete env.SUPPLIER_RESEARCH_JSON; delete env.SUPPLIER_RESEARCH_EXTRA_JSON; }
});
