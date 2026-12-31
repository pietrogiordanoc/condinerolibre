const {chromium}=require('playwright');
const portable=require('@sparticuz/chromium');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const local=process.env.CDL_COUPON_TEST_LOCAL;
const root=local||path.resolve(__dirname,'../../..');
const student=local?root:path.join(root,'cdl-portal/dashboard/cupon');
const asset=(url,fixture)=>local?'/tmp/'+fixture:path.join(root,url);
const calls=[];
const mocks={
  'CDL-TEST000000000001':{status:'active',title:'Velas Japonesas desde Cero',remaining:25,valid_until:'2027-01-03T10:00:00Z'},
  'CDL-TEST000000000002':{status:'active',title:'TradingView Básico',remaining:11,valid_until:'2027-01-03T10:00:00Z'}
};
const stub=`window.supabase={createClient:()=>({auth:{
getSession:async()=>({data:{session:null}}),
signInWithPassword:async()=>({data:{session:{user:{id:'test'}}}}),
signUp:async()=>({data:{session:null}})},rpc:async(name,p)=>{window.testCalls.push({name,p});if(name==='cdl_coupon_preview')return {data:window.offers[p.p_code]||{status:'invalid'}};if(name==='cdl_coupon_redeem')return {data:{status:'redeemed',course_id:'velas-japonesas'}};return {data:true}}})};window.testCalls=[];window.offers=${JSON.stringify(mocks)};`;
const server=http.createServer((req,res)=>{
 if(req.method==='POST'){calls.push(req.url);res.writeHead(204);return res.end();}
 if(req.url.startsWith('/cdl-portal/dashboard/cupon/coupon.js')){res.setHeader('content-type','application/javascript');return res.end(fs.readFileSync(student+(local?'/student.js':'/coupon.js')))}
 if(req.url.startsWith('/cdl-portal/dashboard/cupon/')){res.setHeader('content-type','text/html');return res.end(fs.readFileSync(student+(local?'/student.html':'/index.html')))}
 if(req.url.includes('curso03.avif')){res.setHeader('content-type','image/avif');return res.end(fs.readFileSync(asset('images/curso03.avif','cdl-course03.avif')))}
 if(req.url.includes('logocdlwhatback.png')){res.setHeader('content-type','image/png');return res.end(fs.readFileSync(asset('images/logocdlwhatback.png','cdl-logo.png')))}
 if(req.url.includes('teacher.webp')){res.setHeader('content-type','image/webp');return res.end(fs.readFileSync(asset('cursos/curso-de-trading-de-velas-japonesas-desde-cero/teacher.webp','cdl-teacher.webp')))}
 res.writeHead(404);res.end()
});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/cdl-portal/dashboard/cupon/';const browser=await chromium.launch({executablePath:await portable.default.executablePath(),headless:true,args:portable.default.args});
 try{
 const p=await browser.newPage({viewport:{width:1366,height:768}});
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 await p.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'application/javascript',body:stub}));
 await p.route('https://js.hcaptcha.com/**',r=>r.fulfill({contentType:'application/javascript',body:"window.hcaptcha={render:()=>1,getResponse:()=> 'mock-captcha',reset:()=>{}};window.cdlCouponCaptchaReady();"}));
 await p.goto(base+'?coupon=CDL-TEST000000000001&source=facebook-test');
 await p.getByRole('button',{name:'Quiero mi curso gratis'}).waitFor();
 assert.equal(await p.locator('#courseTitle').innerText(),'Velas Japonesas desde Cero');
 assert.equal(await p.locator('#originalPrice').innerText(),'$165 USD');
 assert.equal(await p.locator('#codeArea').isVisible(),false);
 await p.screenshot({path:'/tmp/cdl-coupon-landing-desktop.png'});
 await p.getByRole('button',{name:'Quiero mi curso gratis'}).click();
 assert(await p.locator('#signup').isVisible());assert(!await p.locator('#login').isVisible());assert.equal(await p.locator('#marketingCdl').isChecked(),false);
 await p.getByRole('button',{name:'Ya tengo cuenta'}).click();
 await p.locator('#email').fill('test@example.invalid');await p.locator('#password').fill('testpassword');
 await p.getByRole('button',{name:'Iniciar sesión y reclamar'}).click();
 await p.getByRole('link',{name:'Entrar a mi curso'}).waitFor();
 assert((await p.locator('#classroom').getAttribute('href')).includes('course=velas-japonesas'));
 const redeem=await p.evaluate(()=>window.testCalls.find(c=>c.name==='cdl_coupon_redeem'));
 assert.equal(redeem.p.p_source,'facebook-test');
 await p.goto(base+'?coupon=CDL-TEST000000000002&course=velas-japonesas');
 await p.getByRole('button',{name:'Quiero mi curso gratis'}).waitFor();
 assert.equal(await p.locator('#courseTitle').innerText(),'TradingView Básico');
 assert.equal(await p.locator('#courseTopics li').count(),4);
 await p.goto(base+'?coupon=CDL-TEST000000000099&course=velas-japonesas');
 await p.locator('#offerStatus').getByText('No encontramos ese cupón.',{exact:false}).count();
 await p.waitForFunction(()=>document.querySelector('#offerStatus').textContent.includes('No encontramos'));
 assert(!await p.locator('#startClaim').isVisible());assert(await p.locator('#codeArea').isVisible());
 await p.setViewportSize({width:390,height:844});
 await p.goto(base+'?coupon=CDL-TEST000000000001&course=velas-japonesas');
 await p.getByRole('button',{name:'Quiero mi curso gratis'}).waitFor();await p.screenshot({path:'/tmp/cdl-coupon-landing-mobile.png'});
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.getByRole('button',{name:'Quiero mi curso gratis'}).click();
 await p.locator('#name').fill('Synthetic User');await p.locator('#signupEmail').fill('synthetic@example.invalid');await p.locator('#phone').fill('+34600000000');await p.locator('#signupPassword').fill('testpassword');
 await p.getByRole('button',{name:'Crear cuenta y reclamar gratis'}).click();
 await p.waitForFunction(()=>document.querySelector('#message').textContent.includes('Revisa tu correo'));
 assert(await p.locator('#login').isVisible());assert(!await p.locator('#classroom').isVisible());
 assert(!errors.length,errors.join('; '));
 console.log('PASS 5 landing cases: valid offer, integrated login/canje, trusted course overrides hint, invalid code, mobile signup with email verification. No real network calls or accounts.');
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e.message);server.close();process.exitCode=1});
