/* Local-only browser test: all API responses are synthetic; no production requests. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const { chromium }=require('playwright');

const root=path.join(__dirname,'..');
const files={'/': ['text/html',fs.readFileSync(path.join(root,'index.html'))],
  '/admin/marketing/crm-workflow.js':['application/javascript',fs.readFileSync(path.join(root,'crm-workflow.js'))]};
const profiles=Array.from({length:63},(_,i)=>({id:'person-'+i,email:'person'+i+'@example.invalid',display_name:'Persona '+i,plan:'free',blocked:i===4}));
const campaigns=Array.from({length:4},(_,i)=>({resend_id:'campaign-'+i,recipient_email:'person'+i+'@example.invalid',template_key:'resend-broadcast:'+(i<3?'first':'second'),subject:i<3?'Campaña de enero':'Campaña de diciembre',body_text:'Mensaje de prueba',status:['delivered','bounced','accepted','delivered'][i],sent_at:i<3?'2026-12-31T14:00:00Z':'2026-12-25T10:00:00Z',created_at:i<3?'2026-12-31T14:00:00Z':'2026-12-25T10:00:00Z'}));
const demos=[{id:'demo1',recipient:'demo@example.invalid',subject:'Prueba interna',text:'Hola',status:'accepted',acceptedAt:'2026-12-31T15:00:00Z'}];
const preferences=[
 {email:profiles[1].email,status:'subscribed',consent_at:'2026-12-01T10:00:00Z',source:'owner_email_attestation'},
 {email:profiles[2].email,status:'unsubscribed'},
 ...profiles.slice(3,61).map(p=>({email:p.email,user_id:p.id,status:'subscribed',source:'owner_email_attestation',consent_at:null})),
 {email:'old@example.invalid',user_id:profiles[60].id,status:'unsubscribed'},
 {email:profiles[61].email,status:'subscribed',source:'owner_email_attestation_other',consent_at:null},
 {email:profiles[62].email,status:'subscribed',source:'owner_email_attestation',consent_at:''}
];
const ledgerDemo={resend_id:'demo1',recipient_email:'demo@example.invalid',template_key:'demo-welcome-v2',subject:'Prueba interna',body_text:'Hola',status:'accepted',sent_at:'2026-12-31T15:00:00Z',created_at:'2026-12-31T15:00:00Z'};
const fixture={profiles,academy_subscriptions:[],cdl_marketing_contact_preferences:preferences,cdl_marketing_communications:[...campaigns,ledgerDemo],cdl_marketing_events:[]};
const bulk=Array.from({length:109},(_,i)=>({...campaigns[i<52?0:3],resend_id:'bulk-'+i,recipient_email:'bulk'+i+'@example.invalid',status:i<105?'delivered':i<107?'bounced':'accepted',tracking_allowed:true}));
const bulkEvents=Array.from({length:247},(_,i)=>({provider_event_id:'event-'+String(i).padStart(3,'0'),resend_id:'bulk-'+(i%109),event_type:i<105?'email.delivered':i<200?'email.opened':'email.clicked',occurred_at:'2026-12-31T15:01:00Z'}));
const fullFixture={...fixture,cdl_marketing_communications:[...bulk,...Array.from({length:5},(_,i)=>({...ledgerDemo,resend_id:'demo'+(i+1),template_key:'demo-'+i}))],cdl_marketing_events:bulkEvents};
const server=http.createServer((req,res)=>{const file=files[new URL(req.url,'http://localhost').pathname];if(file){res.writeHead(200,{'Content-Type':file[0]});res.end(file[1]);}else{res.writeHead(404);res.end();}});
async function run(){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
 for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
   for(const demoMode of ['normal','slow','failure']){
   const page=await browser.newPage({viewport});
   const errors=[];page.on('pageerror',err=>errors.push(err.message));
   await page.route('**/*',async route=>{
     const url=new URL(route.request().url());
     if(url.hostname==='cdn.jsdelivr.net')return route.fulfill({body:'',contentType:'application/javascript'});
     if(url.pathname==='/admin/dashboard/admin-config.js')return route.fulfill({body:`window.sp={auth:{getUser:async()=>({data:{user:{id:'person-0'}}}),getSession:async()=>({data:{session:{access_token:'synthetic'}}})},from:table=>{const state={};const query={select(fields){state.fields=fields;return query},eq(){return query},maybeSingle:async()=>({data:{user_id:'person-0'}}),order(){return query},range:async(start,end)=>({data:(window.fixture[table]||[]).filter(r=>!state.ids||state.ids.includes(r.resend_id)).slice(start,end+1)}),in(field,ids){state.ids=ids;return query},like(){return query},limit:async()=>({data:window.fixture[table]||[]}),then(resolve){return Promise.resolve({data:table==='cdl_marketing_communications'?window.fixture[table].filter(r=>!state.ids||state.ids.includes(r.resend_id)).map(r=>({...r,tracking_allowed:r.tracking_allowed===true||r.resend_id==='campaign-0'})):window.fixture[table]||[]}).then(resolve)}};return query}};`,contentType:'application/javascript'});
     if(url.pathname==='/.netlify/functions/cdl-marketing-test-email'){
       assert.equal(route.request().postDataJSON().action,'history');
       if(demoMode==='slow')return; // pending indefinitely: app timeout must handle it
       if(demoMode==='failure')return route.fulfill({status:503,json:{error:'Demo offline'}});
       return route.fulfill({json:{records:demos,record:demos[0],supabaseSynced:true}});
     }
     if(url.hostname==='127.0.0.1')return route.continue();
     return route.abort();
   });
   await page.addInitScript(f=>{window.fixture=f},demoMode==='normal'?fixture:fullFixture);
   await page.goto('http://127.0.0.1:'+server.address().port);
   await page.locator('.campaign-block').first().waitFor();
   assert.equal(await page.locator('.campaign-block').count(),2);
   await page.waitForFunction(()=>!document.getElementById('refreshHistory').disabled,{},{timeout:2000});
   if(demoMode!=='normal'){
     assert.match(await page.locator('#historyStatus').innerText(),/2 campaña\(s\) · 109 destinatario\(s\)/);
     assert.match(await page.locator('#historyStatus').innerText(),/Eventos consultados/);
     assert.equal(await page.locator('.campaign-block').first().locator('.campaign-stat strong').first().innerText(),'52');
     assert.equal(await page.locator('.campaign-block').last().locator('.campaign-stat strong').first().innerText(),'57');
     await page.locator('#testSection > summary').click();
     assert.equal(await page.locator('#historyRows tr').count(),5);
     if(demoMode==='slow'){
       assert.match(await page.locator('#demoHistoryStatus').innerText(),/Consultando historial adicional/);
       await page.waitForFunction(()=>document.getElementById('demoHistoryStatus').textContent.includes('no disponible'),{},{timeout:11000});
       assert.equal(await page.locator('#refreshHistory').isEnabled(),true);
     }else{
       await page.waitForFunction(()=>document.getElementById('demoHistoryStatus').textContent.includes('no disponible'));
     }
     await page.locator('#refreshHistory').click();
     await page.waitForFunction(()=>!document.getElementById('refreshHistory').disabled,{},{timeout:2000});
     assert.equal(await page.locator('.campaign-block').count(),2);
     assert.equal(await page.locator('#eligible').innerText(),'0');
     assert.equal(await page.locator('#testEmail').isDisabled(),true);
     assert.deepEqual(errors,[]);
     console.log('PASS',viewport.width+'×'+viewport.height,demoMode,'114 ledger records, 109 campaign recipients, 247 events, independent refresh');
     await page.close();
     continue;
   }
   assert.equal(await page.locator('.campaign-block[open]').count(),0);
   assert.equal(await page.locator('.campaign-detail').count(),0);
   assert.equal(await page.locator('#audiencePanel').isVisible(),false);
   assert.match(await page.locator('.campaign-block').first().innerText(),/Campaña de enero/);
   assert.equal(await page.locator('.campaign-block').first().locator('.campaign-stat strong').allTextContents().then(x=>x.join(',')),'3,1,1,1,0,0');
   await page.locator('.campaign-block summary').first().click();
   await page.locator('.campaign-detail tbody tr').first().waitFor();
   assert.equal(await page.locator('.campaign-detail tbody tr').count(),3);
   await page.locator('#minOpens').fill('0');
   assert.equal(await page.locator('.campaign-detail tbody tr').count(),1);
   await page.locator('#minOpens').fill('');
   assert.equal(await page.locator('.campaign-detail tbody tr').count(),3);
   await page.locator('.campaign-block summary').first().click();
   await page.locator('#testSection > summary').click();
   assert.equal(await page.locator('#historyRows tr').count(),1);
   assert.doesNotMatch(await page.locator('#historyRows').innerText(),/Campaña de enero/);
   await page.locator('#audienceTab').click();
   assert.equal(await page.locator('#campaignPanel').isVisible(),false);
   assert.equal(await page.locator('#contactRows tr').count(),25);
   assert.equal(await page.locator('#consentedCount').innerText(),'1');
   assert.equal(await page.locator('#eligible').innerText(),'0');
   assert.equal(await page.locator('#historicalCount').innerText(),'57');
   assert.equal(await page.locator('#optoutCount').innerText(),'2');
   await page.locator('#consentFilter').selectOption('historical');
   assert.match(await page.locator('#contactPageStatus').innerText(),/de 57 contactos/);
   await page.locator('#contactSearch').fill('Persona 4');
   const blocked=page.locator('#contactRows tr').filter({hasText:'person4@example.invalid'});
   assert.match(await blocked.innerText(),/Permiso histórico documentado/);
   assert.match(await blocked.innerText(),/Excluir bloqueado/);
   await page.locator('#contactSearch').fill('');
   await page.locator('#consentFilter').selectOption('subscribed');
   assert.equal(await page.locator('#contactRows tr').count(),1);
   assert.match(await page.locator('#contactRows').innerText(),/Consentimiento verificado \(fechado\)/);
   await page.locator('#consentFilter').selectOption('unknown');
   assert.equal(await page.locator('#contactRows tr').count(),3);
   await page.locator('#consentFilter').selectOption('unsubscribed');
   assert.equal(await page.locator('#contactRows tr').count(),2);
   assert.match(await page.locator('#contactRows').innerText(),/person60@example.invalid/);
   assert.doesNotMatch(await page.locator('#contactRows').innerText(),/Permiso histórico documentado/);
   await page.locator('#consentFilter').selectOption('');
   await page.locator('#contactNext').click();
   assert.match(await page.locator('#contactPageStatus').innerText(),/26–50 de 63/);
   await page.locator('#contactSearch').fill('Persona 11');
   assert.equal(await page.locator('#contactRows tr').count(),1);
   await page.locator('#contactSearch').fill('');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),'No horizontal overflow outside table');
   await page.locator('#campaignTab').click();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),'No horizontal overflow on campaign view');
   assert.deepEqual(errors,[]);
   console.log('PASS',viewport.width+'×'+viewport.height,'campaign blocks, collapse, metrics, filters, demo separation, tabs, pagination, responsive');
   await page.close();
 }
 }
 }finally{await browser.close();server.close()}
}
run().catch(e=>{console.error(e);server.close();process.exitCode=1;});
