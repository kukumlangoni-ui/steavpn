const {chromium}=require('playwright');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../out');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain'};
const apiLog=[];let authed=false;
const user={id:'fixture-user',email:'fixture@example.invalid',role:'customer'};
const server=http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://localhost');let route=u.pathname;
 if(route.startsWith('/api/')){
  let raw='';for await(const c of req)raw+=c;let body={};try{body=JSON.parse(raw)}catch{};apiLog.push({route,method:req.method});
  res.setHeader('content-type','application/json');
  const json=(status,data)=>{res.statusCode=status;res.end(JSON.stringify(data));};
  if(route==='/api/auth/me')return json(authed?200:401,authed?{user}:{error:'Not authenticated'});
  if(route==='/api/auth/signup'){assert.equal(body.email,user.email);assert.ok(body.password.length>=8);return json(200,{otp_required:true,email:user.email});}
  if(route==='/api/auth/request-code')return json(200,{otp_required:true,email:user.email});
  if(route==='/api/auth/verify-otp'){assert.equal(body.code,'123456');authed=true;return json(200,{user});}
  if(route==='/api/auth/logout'){authed=false;return json(200,{ok:true});}
  if(route==='/api/create-checkout'){assert.equal(authed,true);assert.equal(body.productId,'pdt_0NtRkdLOhh4CppcjmyLXS');return json(200,{checkout_url:'/success/?fixture=1'});}
  if(route==='/api/orders')return json(authed?200:401,authed?{orders:[]}:{error:'Not authenticated'});
  if(route==='/api/me/plan')return json(authed?200:401,authed?{email:user.email,customer:null}:{error:'Not authenticated'});
  return json(404,{error:'Not found.'});
 }
 let f=path.resolve(root,'.'+decodeURIComponent(route));if(!f.startsWith(root+'/')&&f!==root){res.statusCode=403;return res.end();}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory()){if(!route.endsWith('/')){res.writeHead(307,{Location:route+'/'+u.search});return res.end();}f=path.join(f,'index.html');}
 if(!fs.existsSync(f)&&fs.existsSync(f+'.html'))f+='.html';
 if(!fs.existsSync(f)){res.statusCode=404;f=path.join(root,'404.html');}
 res.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
});

(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try {
  for(const width of [1440,390]){
   authed=false;
   const c=await browser.newContext({viewport:{width,height:900},locale:'en-US',serviceWorkers:'block'});
   await c.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
   const p=await c.newPage(),errors=[];p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));
   await p.goto(origin+'/');
   await p.locator('[data-stea-splash]').waitFor({state:'hidden'});
   if(width>=1024){await p.getByRole('button',{name:'Change language'}).click();await p.getByRole('option',{name:'简体中文'}).click();}
   else await p.getByRole('button',{name:'切换到中文'}).click();
   await p.waitForFunction(()=>document.documentElement.lang==='zh-CN');
   await p.reload();await p.waitForFunction(()=>document.documentElement.lang==='zh-CN');
   for(const [route,phrase] of [
    ['/','查找我的套餐'],['/pricing/','选择适合你的套餐。'],['/vpn-for-china/','为什么选择 STEA VPN'],
    ['/guide/','从 STEA VPN'],['/guide/ios/','打开 App Store'],['/guide/android/','下载 APK'],
    ['/guide/windows/','运行安装程序'],['/guide/macos/','安装应用'],['/guide/linux/','安装应用'],
    ['/download/','选择您的设备'],['/about/','关于 STEA VPN'],
    ['/login/','客户登录'],['/register/','创建账户'],['/reset-password/','重置密码'],
    ['/checkout/lite-monthly/','继续查看当前套餐'],['/checkout/pending/','查看付款状态'],
    ['/trial/','暂不提供免费试用'],['/success/','查看付款状态'],
   ]){
     await p.goto(origin+route);
     await p.waitForFunction(()=>document.documentElement.lang==='zh-CN');
     if(route==='/guide/') await p.getByText('从 App Store 安装并添加订阅。',{exact:true}).first().waitFor();
     else await p.getByText(phrase,{exact:false}).first().waitFor();
     assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route+' overflow');console.log('PASS '+width+' '+route);
   }
   authed=true;await p.goto(origin+'/dashboard/');await p.getByRole('heading',{name:'控制面板',exact:true}).waitFor();
   await p.getByText('未找到有效套餐',{exact:true}).waitFor();
   await p.goto(origin+'/dashboard/referrals/');await p.getByText('推荐奖励 — 即将推出',{exact:true}).waitFor();
   assert.equal(await p.evaluate(()=>localStorage.getItem('stea-sites-language')),'zh-CN');
   assert.deepEqual(errors,[]);await c.close();
   console.log('PASS simplified Chinese manual switch + reload, public/auth/guide/dashboard routes at '+width);
  }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
