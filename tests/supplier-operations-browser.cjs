const {chromium}=require('playwright');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../out');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain'};
let fails=false,reads=0;
const snapshot=()=>({updatedAt:new Date().toISOString(),connections:{artemida:{state:'connected',balance:1840,currency:'RUB',checkedAt:new Date().toISOString()},resellvpn:{state:'connection-failed'}},rows:[{supplierId:'climax',orders:3,paid:1,delivered:2,other:0,customers:2,activeCustomers:1,paidAmounts:[{currency:'CNY',ordersWithAmount:1,amountCents:599}],deliveredAmounts:[{currency:'USD',ordersWithAmount:2,amountCents:200}],missingAmounts:0},{supplierId:null,orders:1,paid:1,delivered:0,other:0,customers:1,activeCustomers:1,paidAmounts:[],deliveredAmounts:[],missingAmounts:1}]});
const server=http.createServer((req,res)=>{
 const route=new URL(req.url,'http://localhost').pathname;
 if(route.startsWith('/api/')){
  res.setHeader('Content-Type','application/json');
  if(req.method!=='GET'){res.statusCode=403;return res.end('{}');}
  if(route==='/api/admin/auth/status')return res.end('{"authenticated":true}');
  if(route==='/api/admin/supplier-operations'){reads++;if(fails){res.statusCode=503;return res.end('{}');}return res.end(JSON.stringify(snapshot()));}
  if(route==='/api/admin/climax-stock')return res.end('{"configured":true,"rows":[],"retiredAssignments":0}');
  if(route==='/api/admin/supplier-research')return res.end('{"configured":true,"offers":{}}');
  res.statusCode=404;return res.end('{}');
 }
 let f=path.resolve(root,'.'+route);if(f!==root&&!f.startsWith(root+'/')){res.statusCode=403;return res.end();}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
 if(!fs.existsSync(f)){res.statusCode=404;return res.end();}
 res.setHeader('Content-Type',mime[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try {for(const width of [1440,390]){
  fails=false;const ctx=await browser.newContext({viewport:{width,height:900},locale:'en-US',serviceWorkers:'block'}),p=await ctx.newPage();
  p.setDefaultTimeout(7000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await p.goto(origin+'/admin/supplier-operations/');
  const area=p.getByRole('region',{name:'Live business records'});
  await area.getByText('Last updated:',{exact:false}).waitFor();
  assert.equal(await area.getByText('Not connected',{exact:true}).count(),1);
  assert.equal(await p.getByRole('link',{name:'Climax stock',exact:true}).count(),0);
  await p.getByRole('region',{name:'Climax account inventory'}).waitFor();
  for(const id of ['climax','vpn07','sanmao','artemida','resellvpn','unassigned'])assert.equal(await area.getByLabel('Choose supplier').locator('option[value="'+id+'"]').count(),1);
  assert.equal(await area.getByLabel('Choose supplier').locator('option[value="vpnprous"]').count(),0);
  await area.getByLabel('Choose supplier').selectOption('sanmao');
  assert.equal(await p.getByRole('region',{name:'Climax account inventory'}).count(),0);
  await p.getByRole('region',{name:'Supplier actions'}).getByRole('link',{name:'Manage customers'}).waitFor();
  await p.reload();await area.getByLabel('Choose supplier').waitFor();assert.equal(await area.getByLabel('Choose supplier').inputValue(),'sanmao');
  await area.getByLabel('Choose supplier').selectOption('climax');
  assert.equal(await area.getByText('Not available',{exact:true}).count(),4);
  assert.equal(await area.getByText(/5\.99/).count(),1);assert.equal(await area.getByText(/2\.00/).count(),1);
  await area.getByLabel('Choose supplier').selectOption('artemida');
  await area.getByText('Connected · Balance only',{exact:true}).waitFor();await area.getByText(/1,840/).waitFor();
  assert.equal(await area.getByText('Not available',{exact:true}).count(),3);
  await area.getByLabel('Choose supplier').selectOption('resellvpn');
  await area.getByText('Connection failed',{exact:true}).waitFor();
  await area.getByLabel('Choose supplier').selectOption('unassigned');
  await area.getByText('No supplier assigned',{exact:true}).waitFor();
  const before=reads;fails=true;await area.getByRole('button',{name:'Refresh records'}).click();
  await area.getByText(/Unable to refresh/).waitFor();assert.equal(reads,before+1);
  fails=false;await area.getByRole('button',{name:'Refresh records'}).click();await area.getByText('Last updated:',{exact:false}).waitFor();
  await p.getByRole('button',{name:'中文',exact:true}).filter({visible:true}).click();
  const chinese=p.getByRole('region',{name:'实时业务记录'});await chinese.getByLabel('选择供应商').selectOption('climax');
  await chinese.getByText('未连接',{exact:true}).waitFor();assert.equal(await chinese.getByText('暂无数据',{exact:true}).count(),4);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
  await ctx.close();console.log('PASS supplier operations dashboard, refresh, unavailable status, currency, and Chinese at '+width);
 }}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
