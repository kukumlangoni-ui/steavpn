const {chromium}=require('playwright');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..','out');
const fixture=process.env.SUPPLIER_FIXTURE?JSON.parse(fs.readFileSync(process.env.SUPPLIER_FIXTURE,'utf8')):{resellvpn:{badge:'Free test offered',stage:'focus',monthly:{yuan:11.7355,basis:'Fixture wholesale'},comparison:{startup:134.12,delivery:'app',data:'unlimited'},platforms:['Android','Windows','macOS','iOS (WireGuard)'],plans:[{label:'1 month',yuan:11.74,basis:'Wholesale'}]},vox:{stage:'reply',badge:'Needs our reply'},royalnetwork:{stage:'hold',badge:'Reply · hold'}};
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{
 const route=new URL(req.url,'http://localhost').pathname;
 if(route.startsWith('/api/')){res.setHeader('content-type','application/json');if(route==='/api/admin/auth/status')return res.end('{"authenticated":true}');if(route==='/api/admin/supplier-research')return res.end(JSON.stringify({configured:true,offers:fixture}));res.statusCode=404;return res.end('{}');}
 let file=path.resolve(root,'.'+decodeURIComponent(route));if(!file.startsWith(root+'/')&&file!==root){res.statusCode=403;return res.end();}
 if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file)){res.statusCode=404;return res.end();}
 res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{for(const width of [1440,768,390]){
 const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
 const errs=[];page.on('pageerror',e=>errs.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port+'/admin/suppliers/');
 await page.getByText('Private supplier replies loaded securely.').waitFor();
 const card=page.locator('article').filter({has:page.getByRole('heading',{name:'Resell VPN',exact:true})});
 await card.getByText('Free test offered',{exact:true}).waitFor();
 assert.match(await card.innerText(),/11\.74/);
 await card.getByText('Plans, devices, delivery & evidence').click();
 await card.getByText('Activation & renewal',{exact:true}).waitFor();
 await page.getByLabel('Platform',{exact:true}).selectOption('iOS');
 assert.equal(await page.getByRole('heading',{name:'Climax VPN',exact:true}).count(),0);
 await page.getByRole('button',{name:'Reset filters'}).click();
 await page.getByRole('button',{name:'Subscription link',exact:true}).click();
 assert.equal(await page.getByRole('heading',{name:'Resell VPN',exact:true}).count(),0);
 for(const name of ['Trust VPN','RoyalPing','Orris VPN','Lumeraya']) await page.getByRole('heading',{name,exact:true}).waitFor();
 assert.equal(await page.getByRole('heading',{name:'VPNPROUS',exact:true}).count(),0);
 await page.getByRole('button',{name:'Reset filters'}).click();
 await page.getByLabel('Unlimited data only').check();
 assert.equal(await page.getByRole('heading',{name:'VitaminDATA',exact:true}).count(),0);
 assert.equal(await page.getByRole('heading',{name:'RoyalPing',exact:true}).count(),0);
 await page.getByRole('heading',{name:'VPNPROUS',exact:true}).waitFor();
 await page.getByRole('button',{name:'Reset filters'}).click();
 await page.getByLabel('Search suppliers').fill('Resell VPN');
 assert.equal(await page.locator('article').count(),1);
 await page.getByLabel('Your monthly selling price (CNY)').fill('5');
 assert.match(await card.innerText(),/-[^\n]*6\.74/);
 await page.getByRole('button',{name:'Reset filters'}).click();
 await page.getByLabel('Your monthly selling price (CNY)').fill('19.99');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow');
 assert.deepEqual(errs,[]);
 if(process.env.SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'suppliers-'+width+'.png'),fullPage:false});
 await page.close();console.log('PASS supplier private offer, filters, detail, margin and overflow @ '+width);
 }}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
