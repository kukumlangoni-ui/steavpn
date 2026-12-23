const {chromium}=require('playwright'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../out'),oldHTML=fs.readFileSync(process.env.OLD_PRICING_HTML),oldSW=fs.readFileSync(process.env.OLD_SW_FILE);let upgraded=false;
const type={'.js':'application/javascript','.html':'text/html','.css':'text/css','.txt':'text/plain','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://localhost').pathname;
 if(p==='/sw.js'){res.writeHead(200,{'Content-Type':'application/javascript','Cache-Control':'no-store'});return res.end(upgraded?fs.readFileSync(root+'/sw.js'):oldSW);}
 if(p==='/pricing/'&&!upgraded){res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});return res.end(oldHTML);}
 if(p.startsWith('/api/')){res.writeHead(401,{'Content-Type':'application/json'});return res.end('{}');}
 let f=path.resolve(root,'.'+decodeURIComponent(p));if(!f.startsWith(root+'/')&&f!==root){res.statusCode=403;return res.end()}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
 if(!fs.existsSync(f)){res.statusCode=404;return res.end('missing')}
 res.setHeader('Content-Type',type[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const o='http://127.0.0.1:'+server.address().port;const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
try{const c=await b.newContext({viewport:{width:390,height:844}}),p=await c.newPage();await c.route('**/*',r=>r.request().url().startsWith(o)?r.continue():r.abort());
await p.goto(o+'/pricing/');await p.waitForFunction(()=>!!navigator.serviceWorker.controller,{timeout:60000});const before=await p.evaluate(()=>caches.keys());assert(before.some(x=>x.startsWith('stea-vpn-offline-')));// Previous generation may already be guided-first; validate the old interactive entry instead of assuming a specific card count.
const oldGuide=p.getByRole('region',{name:'Find your VPN',exact:true});await oldGuide.getByLabel('Where will you use it?').selectOption('TZ');await oldGuide.getByLabel('Your main device').selectOption('ios');assert(await oldGuide.getByRole('button',{name:'Continue',exact:true}).isEnabled());
upgraded=true;const q=await c.newPage();await q.goto(o+'/pricing/');const guide=q.getByRole('region',{name:'Find your VPN',exact:true});await guide.waitFor();assert.equal(await q.locator('article[data-plan]').count(),0);await guide.getByLabel('Where will you use it?').selectOption('CN');await guide.getByLabel('Your main device').selectOption('ios');await guide.getByRole('button',{name:'Continue',exact:true}).click();await guide.getByRole('button',{name:'14 days',exact:true}).click();await guide.getByRole('button',{name:'App login',exact:true}).click();await guide.getByRole('button',{name:'Show my matches',exact:true}).click();await q.locator('[data-plan="lite-monthly"]').waitFor();assert(await q.getByText(/Uses a private setup link instead of app sign-in/).first().isVisible());await q.reload({waitUntil:'domcontentloaded'});await q.locator('[data-plan="lite-monthly"]').waitFor();assert.equal(await q.getByText('Something went wrong',{exact:true}).count(),0);console.log('PASS real previous HTML and service worker → guided release → refresh in same browser; no checkout');
}finally{await b.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
