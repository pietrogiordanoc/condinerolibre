(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const number = new Intl.NumberFormat('es-ES');
  const write = (id, value) => { $(id).textContent = String(value); };
  const clean = value => String(value || '').trim().toLowerCase();
  let current = [];
  let preferencesReady=false, optoutBusy=false;
  let demoAddress=null;
  let demoSent=false,demoHistoryVerified=false;
  const demoHash='662bc7c5a54656ca70b4c563a817d8427c24d23028f23d6fea8e00191a915b7d';
  let sortKey="name",sortDirection=1;
  const contactPageSize=25;let contactPage=0;
  const collator=new Intl.Collator("es",{sensitivity:"base",numeric:true});
  const account=u=>u.own?"Administrador":u.blocked?"Bloqueada":"No bloqueada";
  const consentLabel=u=>({unsubscribed:'Baja comercial',subscribed:'Consentimiento verificado (fechado)',historical:'Permiso histórico documentado',unknown:'No verificado'})[u.consentDisplay];
  const action=u=>u.consent==='unsubscribed'?'Excluir comunicaciones':u.own?"Excluir cuenta interna":u.blocked?"Excluir bloqueado":u.potential?"Validar consentimiento":"Sin envío";
  const sortValue=u=>sortKey==="account"?account(u):sortKey==="action"?action(u):sortKey==="consent"?consentLabel(u):u[sortKey];
  function sortHeads(){document.querySelectorAll(".sort-head").forEach(b=>{const active=b.dataset.sort===sortKey;b.parentElement.setAttribute("aria-sort",active?(sortDirection===1?"ascending":"descending"):"none");b.querySelector("span").textContent=active?(sortDirection===1?"↑":"↓"):"↕";});}
  function tierFor(p, academy) {
    const s = academy.get(p.id);
    // Display mirrors the existing Control Center; never changes plan or Radar access.
    if (s && (s.status === 'active' || s.status === 'payment_failed' ||
        (s.status === 'cancelled' && s.access_until && Date.parse(s.access_until) > Date.now()))) return 'ultra';
    return p.plan === 'paid' || p.plan === 'pro' ? 'premium' : 'freemium';
  }
  function report(profiles, academy, ownId, preferences=[]) {
    const prefsByEmail=new Map(preferences.map(p=>[clean(p.email),p]));
    const droppedIds=new Set(preferences.filter(p=>p.status==='unsubscribed'&&p.user_id).map(p=>p.user_id));
    const byId = new Map(academy.map(s => [s.user_id,s]));
    const users = profiles.map(p => {
      const tier = tierFor(p, byId);
      const name = [p.display_name,p.full_name,p.name].find(v=>v && String(v).trim()) || String(p.email || '').split('@')[0] || 'Sin nombre';
      const pref=prefsByEmail.get(clean(p.email));const consent=droppedIds.has(p.id)||pref?.status==='unsubscribed'?'unsubscribed':pref?.status==='subscribed'&&pref.consent_at?'subscribed':'unknown';
      // Display-only distinction: do not infer a consent date or alter eligibility. A recorded opt-out always wins.
      const consentDisplay=consent==='unknown'&&pref?.status==='subscribed'&&pref.consent_at===null&&pref.source==='owner_email_attestation'?'historical':consent;
      return {id:p.id,name:String(name),email:String(p.email||''),tier,consent,consentDisplay,blocked:p.blocked===true,own:p.id===ownId,
        // Conservatively exclude ambiguous plans and ambiguous account status from candidate pool.
        potential: consent!=='unsubscribed' && p.id !== ownId && p.blocked === false && tier === 'freemium' && ['free','freemium'].includes(clean(p.plan))
          && !['paid','pro','premium','ultra','active'].includes(clean(p.subscription_status))};
    });
    return {users, profiles: users.length, candidates:users.filter(x=>x.potential).length,eligible:0};
  }
  function cell(row,text,cls) {
    const td=document.createElement('td');td.textContent=text;if(cls)td.className=cls;row.append(td);return td;
  }
  function renderTable() {
    const body=$('contactRows'); body.replaceChildren();
    const q=clean($('contactSearch').value), tier=$('tierFilter').value;
    const accountState=$('accountFilter').value, consentState=$('consentFilter').value;
    const visible=current.filter(u=>(!q||clean(u.name+' '+u.email).includes(q))&&(!tier||u.tier===tier)&&(!consentState||u.consentDisplay===consentState)&&(!accountState||(accountState==='admin'?u.own:accountState==='blocked'?u.blocked:!u.blocked&&!u.own))).sort((a,b)=>sortDirection*collator.compare(String(sortValue(a)||''),String(sortValue(b)||'')));
    const fragment=document.createDocumentFragment();
    const pages=Math.max(1,Math.ceil(visible.length/contactPageSize));
    contactPage=Math.max(0,Math.min(contactPage,pages-1));
    const pageStart=contactPage*contactPageSize;
    $('contactPrev').disabled=contactPage===0;$('contactNext').disabled=contactPage>=pages-1;
    write('contactPageStatus',visible.length?(pageStart+1)+'–'+Math.min(pageStart+contactPageSize,visible.length)+' de '+visible.length+' contactos':'0 contactos');
    for (const u of visible.slice(pageStart,pageStart+contactPageSize)) {
      const tr=document.createElement('tr');if(u.blocked)tr.className='blocked-row';
      cell(tr,u.name);cell(tr,u.email||'—');
      const level=cell(tr,'');const tag=document.createElement('span');tag.className='tier '+u.tier;tag.textContent=u.tier.charAt(0).toUpperCase()+u.tier.slice(1);level.append(tag);
      cell(tr,account(u));
      cell(tr,consentLabel(u),u.consent==='unsubscribed'?'optout':u.blocked?'state-chip':u.consentDisplay==='subscribed'?'subscribed':u.consentDisplay==='historical'?'historical-permission':'state-chip');
      const actionCell=cell(tr,action(u));
      if(preferencesReady&&u.email&&!u.own&&u.consent!=='unsubscribed'){
        const button=document.createElement('button');button.type='button';button.className='optout-action';button.textContent='Registrar baja';button.disabled=optoutBusy;button.addEventListener('click',()=>registerOptout(u));actionCell.append(button);
      }
      fragment.append(tr);
    }
    if(!visible.length){const tr=document.createElement('tr');const td=cell(tr,'No hay contactos visibles.');td.colSpan=6;fragment.append(tr)}
    body.append(fragment);
  }
  async function requireAdmin() {
    const { data: userData, error: userError } = await sp.auth.getUser();
    if (userError || !userData?.user) throw new Error('Inicia sesión en el Control Center.');
    const { data, error } = await sp.from('admin_users').select('user_id').eq('user_id', userData.user.id).maybeSingle();
    if (error || !data || data.user_id !== userData.user.id) throw new Error('Acceso reservado a administradores.');
    return userData.user.id;
  }
  async function fetchRows(table, select) {
    const rows = [];
    for(let offset=0;offset<10000;offset+=500) {
      const field = table === 'profiles' ? 'id' : table==='cdl_marketing_contact_preferences'?'email':'user_id';
      const {data,error} = await sp.from(table).select(select).order(field).range(offset,offset+499);
      if(error || !Array.isArray(data)) throw new Error('No se pudo consultar la fuente comercial.');
      rows.push(...data);if(data.length<500)return rows;
    }
    throw new Error('Límite seguro de consulta.');
  }
  async function registerOptout(u) {
    if(optoutBusy||!preferencesReady||!u.email||u.own||u.consent==='unsubscribed')return;
    if(!window.confirm('Registrar baja de comunicaciones de '+u.name+' ('+u.email+')? Su cuenta y nivel CDL no cambian.'))return;
    optoutBusy=true;renderTable();
    try{
      const admin=await requireAdmin(),now=new Date().toISOString();
      const {error}=await sp.from('cdl_marketing_contact_preferences').upsert({email:clean(u.email),user_id:u.id,status:'unsubscribed',source:'solicitud directa / administrador',unsubscribed_at:now,updated_at:now,recorded_by:admin},{onConflict:'email'});
      if(error)throw new Error('No se pudo guardar la baja');
      await simulate();write('runStatus','Baja comercial registrada en Supabase · cuenta CDL intacta.');
    }catch{write('runStatus','No se confirmó la baja. Revisa permisos o conexión.');}
    finally{optoutBusy=false;renderTable()}
  }
  async function findDemo() {
    demoAddress=null;
    for(const u of current){
      if(!u.email)continue;
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(clean(u.email)));
      const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
      if(hash===demoHash&&u.consent!=='unsubscribed'){demoAddress=u.email;break;}
    }
    $('testEmail').disabled=!demoAddress||demoSent||!demoHistoryVerified;
  }
  // A slow service must never leave the CRM in a permanent loading state.
  function bounded(task,ms=8000){
    const controller=new AbortController();let timer;
    return Promise.race([Promise.resolve().then(()=>task(controller.signal)),new Promise((_,reject)=>{
      timer=setTimeout(()=>{controller.abort();reject(new Error('Tiempo de consulta agotado'));},ms);
    })]).finally(()=>clearTimeout(timer));
  }
  const abortable=(query,signal)=>signal&&typeof query.abortSignal==='function'?query.abortSignal(signal):query;
  async function requestEmail(action,signal) {
    await requireAdmin();const {data,error}=await sp.auth.getSession();if(error||!data?.session?.access_token)throw new Error('Sesión requerida');
    const res=await fetch('/.netlify/functions/cdl-marketing-test-email',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify({action,recipient:demoAddress}),signal});
    const result=await res.json();if(!res.ok)throw new Error(result.error||'No confirmado');return result;
  }
  function ledgerCell(row,color,label,description) {
    const td=cell(row,'');const span=document.createElement('span');span.className='metric-led '+color;span.title=description;
    const dot=document.createElement('i');dot.setAttribute('aria-hidden','true');span.append(dot);
    const value=document.createElement('span');value.textContent=label;span.append(value);td.append(span);return td;
  }
  async function fetchHistoryMetrics(records,signal) {
    const ids=[...new Set(records.map(r=>r.id).filter(Boolean))];
    if(!ids.length)return {ready:true,byId:new Map()};
    const byId=new Map(ids.map(id=>[id,{events:[],communication:null}]));
    try{
      const primary=await abortable(sp.from('cdl_marketing_communications').select('resend_id,status,tracking_allowed,sent_at').in('resend_id',ids),signal);
      if(primary.error||!Array.isArray(primary.data))throw new Error('Bitácora no disponible');
      for(const row of primary.data){if(byId.has(row.resend_id))byId.get(row.resend_id).communication=row;}
      let complete=false;
      for(let offset=0;offset<10000;offset+=500){
        const {data,error}=await abortable(sp.from('cdl_marketing_events').select('provider_event_id,resend_id,event_type,occurred_at,click_target').in('resend_id',ids).order('provider_event_id').range(offset,offset+499),signal);
        if(error||!Array.isArray(data))throw new Error('Eventos no disponibles');
        for(const row of data){if(byId.has(row.resend_id))byId.get(row.resend_id).events.push(row);}
        if(data.length<500){complete=true;break;}
      }
      return {ready:complete,byId};
    }catch{return {ready:false,byId};}
  }
  async function fetchLedger(signal){
    const {data,error}=await abortable(sp.from('cdl_marketing_communications')
      .select('resend_id,recipient_email,template_key,subject,body_text,status,sent_at,created_at,tracking_allowed')
      .order('created_at',{ascending:false}).limit(1000),signal);
    if(error||!Array.isArray(data))throw new Error('Bitácora no disponible');
    return {ready:data.length<1000,records:data.filter(r=>r.resend_id).map(r=>({
      id:r.resend_id,recipient:r.recipient_email,subject:r.subject,text:r.body_text,status:r.status,
      acceptedAt:r.sent_at,startedAt:null,observedAt:r.created_at,templateKey:r.template_key,
      nativeBroadcastId:r.template_key?.startsWith('resend-broadcast:')?r.template_key.slice('resend-broadcast:'.length):null,
      trackingAllowed:r.tracking_allowed===true
    }))};
  }
  let historyView=null, ledger={records:[],metrics:{ready:false,byId:new Map()},ready:false,loading:true,failed:false};
  let demo={records:[],metrics:{ready:false,byId:new Map()},state:'loading'};
  let demoGeneration=0;
  const sortRecent=(a,b)=>(Date.parse(b.acceptedAt||b.startedAt||b.observedAt)||0)-(Date.parse(a.acceptedAt||a.startedAt||a.observedAt)||0);
  function refreshHistoryView(){
    const entries=[...new Map([...demo.records,...ledger.records].map(r=>[r.id||r.templateKey,r])).values()].sort(sortRecent);
    const byId=new Map();
    for(const source of [demo.metrics,ledger.metrics]){
      for(const [id,m] of source.byId){const previous=byId.get(id);byId.set(id,{...m,ready:source.ready,demoTrackingReady:previous?.demoTrackingReady||m.demoTrackingReady,
        events:[...new Map([...(previous?.events||[]),...m.events].map(e=>[e.provider_event_id,e])).values()]});}
    }
    historyView={entries,metrics:{byId},nativeReady:ledger.ready,nativeLoading:ledger.loading,nativeFailed:ledger.failed,nativeMetricsReady:ledger.metrics.ready,demoState:demo.state};
    renderHistoryRows();
  }
  async function metricResult(records){
    try{return await bounded(signal=>fetchHistoryMetrics(records,signal))}
    catch{return {ready:false,byId:new Map()}}
  }
  async function showDemoHistory(records,currentRecord,supabaseSynced,demoTracking,generation) {
    const entries=Array.isArray(records)?records:[currentRecord].filter(Boolean);
    const metrics=await metricResult(entries);
    if(generation!==demoGeneration)return;
    if(demoTracking?.complete===true&&entries.some(r=>r.id===demoTracking.id&&r.trackingAllowed===true&&r.templateKey==='demo-tracking-2026')){
      const m=metrics.byId.get(demoTracking.id);
      if(m){m.demoTrackingReady=true;const seen=new Set(m.events.map(e=>e.provider_event_id));for(const e of demoTracking.events||[]){if(e.resendId===demoTracking.id&&['email.opened','email.clicked'].includes(e.eventType)&&!seen.has(e.providerEventId)){seen.add(e.providerEventId);m.events.push({provider_event_id:e.providerEventId,event_type:e.eventType,occurred_at:e.occurredAt,click_target:e.clickTarget});}}}
    }
    demo={records:entries,metrics,state:supabaseSynced?'ready':'partial'};
    // Existing one-time demo send stays blocked until its history is actually verified.
    demoSent=currentRecord?.status==='accepted'||ledger.records.some(r=>r.templateKey==='demo-welcome-v2'&&r.status==='accepted');
    demoHistoryVerified=true;$('testEmail').disabled=demoSent||!demoAddress;
    refreshHistoryView();
  }
  async function loadDemoHistory(){
    const generation=++demoGeneration;
    demo.state='loading';demoHistoryVerified=false;$('testEmail').disabled=true;
    refreshHistoryView();
    try{
      const out=await bounded(signal=>requestEmail('history',signal));
      await showDemoHistory(out.records,out.record,out.supabaseSynced,out.demoTracking,generation);
    }catch{
      if(generation!==demoGeneration)return;
      demo.state='failed';refreshHistoryView();
    }
  }
  const displayDate=v=>v?new Date(v).toLocaleString('es-ES'):'—';
  const deliveryStatuses={accepted:'Aceptado por Resend',delivered:'Entregado',bounced:'Rebotado',failed:'Fallido',suppressed:'Suprimido',pending:'Pendiente',unknown:'No confirmado',cancelled:'Cancelado',sending:'Enviando'};
  function emptyState(message){const p=document.createElement('p');p.className='empty-state';p.textContent=message;return p;}
  function measured(record,type,metrics){
    const m=metrics.byId.get(record.id);
    return (m?.demoTrackingReady===true||(m?.ready&&m?.communication?.tracking_allowed===true))?m.events.filter(e=>e.event_type===type).length:null;
  }
  function recipientFilter(records,metrics){
    const raw=$('minOpens').value,minimum=raw===''?null:Number(raw);const order=$('historySort').value;
    const shown=records.filter(r=>minimum===null||(Number.isInteger(minimum)&&minimum>=0&&measured(r,'email.opened',metrics)!==null&&measured(r,'email.opened',metrics)>=minimum));
    if(order==='opens_desc'||order==='opens_asc'||order==='clicks_desc'){
      const type=order==='clicks_desc'?'email.clicked':'email.opened',sign=order==='opens_asc'?1:-1;
      shown.sort((a,b)=>{const va=measured(a,type,metrics),vb=measured(b,type,metrics);if(va===null)return vb===null?0:1;if(vb===null)return -1;return sign*(va-vb);});
    }
    return shown;
  }
  function renderRecipientRows(records,body,metrics){
    const date=displayDate,statuses=deliveryStatuses;
    body.replaceChildren();
    for(const record of records){
      const tr=document.createElement('tr');cell(tr,record.recipient);
      const td=cell(tr,record.subject);const detail=document.createElement('details');const sum=document.createElement('summary');sum.textContent='Ver mensaje';detail.append(sum);const p=document.createElement('p');p.textContent=record.text;p.style.whiteSpace='pre-line';detail.append(p);td.append(detail);
      const m=metrics.byId.get(record.id)||{communication:null,events:[]};const events=m.events;
      const delivered=events.find(e=>e.event_type==='email.delivered');
      const opened=events.filter(e=>e.event_type==='email.opened');
      const clicked=events.filter(e=>e.event_type==='email.clicked');
      const tracked=m.demoTrackingReady===true||(m.ready&&m.communication?.tracking_allowed===true);
      const interactions=[...opened,...clicked].sort((a,b)=>Date.parse(b.occurred_at)-Date.parse(a.occurred_at));
      cell(tr,date(m.communication?.sent_at||record.acceptedAt||record.startedAt));const delayed=(m.communication?.status||record.status)==='accepted'&&events.some(e=>e.event_type==='email.delivery_delayed');cell(tr,delayed?'Entrega demorada':statuses[m.communication?.status||record.status]||'Pendiente de verificar');
      const deliveryState=m.communication?.status||record.status;
      const isDelivered=!!delivered||deliveryState==='delivered';const isError=['bounced','failed','suppressed'].includes(deliveryState);
      ledgerCell(tr,isError?'red':isDelivered?'green':'amber',isDelivered?(delivered?.occurred_at?date(delivered.occurred_at):'Sí'):isError?'Error':delayed?'Demorada':'Pendiente',isDelivered?'Entrega confirmada':isError?'No entregado o suprimido':delayed?'Resend registró demora de entrega':'Aceptado, sin confirmación de entrega');
      ledgerCell(tr,tracked&&opened.length?'blue':'gray',tracked?String(opened.length):'—',tracked?'Aperturas registradas; no garantiza lectura humana':'Seguimiento no autorizado o no medido');
      const clickCell=ledgerCell(tr,tracked&&clicked.length?'purple':'gray',tracked?String(clicked.length):'—',tracked?'Clics registrados':'Seguimiento no autorizado o no medido');
      if(tracked&&clicked.length){const d=document.createElement('details');const label=document.createElement('summary');label.textContent='Ver clics';d.append(label);for(const e of clicked){const line=document.createElement('p');line.className='mini';line.textContent=date(e.occurred_at)+' · '+(e.click_target||'Enlace');d.append(line)}clickCell.append(d)}
      cell(tr,tracked&&interactions[0]?date(interactions[0].occurred_at):'—','metrics-muted');ledgerCell(tr,'gray','—','Respuesta automática pendiente de conectar');cell(tr,record.id||'—');body.append(tr);
    }
    if(!records.length){const tr=document.createElement('tr');const td=cell(tr,'No hay destinatarios que coincidan con el filtro.');td.colSpan=10;body.append(tr);}
  }
  function campaignMetrics(records,metrics){
    const totals={delivered:0,errors:0,pending:0,opened:0,clicked:0,measuredOpen:0,measuredClick:0};
    for(const r of records){
      const m=metrics.byId.get(r.id),status=m?.communication?.status||r.status;
      if(['bounced','failed','suppressed','cancelled'].includes(status))totals.errors++;
      else if(status==='delivered'||m?.events.some(e=>e.event_type==='email.delivered'))totals.delivered++;
      else totals.pending++;
      const open=measured(r,'email.opened',metrics),click=measured(r,'email.clicked',metrics);
      if(open!==null){totals.opened+=open;totals.measuredOpen++}
      if(click!==null){totals.clicked+=click;totals.measuredClick++}
    }
    return totals;
  }
  function stat(container,label,value,small=''){
    const block=document.createElement('div');block.className='campaign-stat';
    const strong=document.createElement('strong');strong.textContent=value;block.append(strong);
    const caption=document.createElement('span');caption.textContent=label;block.append(caption);
    if(small){const note=document.createElement('small');note.textContent=small;block.append(note)}
    container.append(block);
  }
  function renderCampaignCard(id,records,metrics,wasOpen){
    const block=document.createElement('details');block.className='campaign-block';block.dataset.broadcastId=id;
    const summary=document.createElement('summary');const heading=document.createElement('div');heading.className='campaign-heading';
    const label=document.createElement('div');const title=document.createElement('h3');title.textContent=records[0].subject||'Campaña sin asunto';label.append(title);
    const dates=records.map(r=>metrics.byId.get(r.id)?.communication?.sent_at||r.acceptedAt||r.startedAt).filter(v=>v&&Number.isFinite(Date.parse(v))).sort((a,b)=>Date.parse(a)-Date.parse(b));
    const subtitle=document.createElement('p');subtitle.className='mini';subtitle.textContent=dates.length?'Envío: '+displayDate(dates[0]):'Fecha de envío no registrada';label.append(subtitle);heading.append(label);
    const toggle=document.createElement('span');toggle.className='campaign-toggle';toggle.textContent='Detalle';heading.append(toggle);summary.append(heading);
    const totals=campaignMetrics(records,metrics),stats=document.createElement('div');stats.className='campaign-stats';
    stat(stats,'Destinatarios',number.format(records.length));
    stat(stats,'Entregados',number.format(totals.delivered));
    stat(stats,'No entregados',number.format(totals.errors));
    stat(stats,'Sin confirmación',number.format(totals.pending));
    stat(stats,'Aperturas',totals.measuredOpen?number.format(totals.opened):'—',totals.measuredOpen&&totals.measuredOpen<records.length?'Medidos: '+totals.measuredOpen+'/'+records.length:'');
    stat(stats,'Clics',totals.measuredClick?number.format(totals.clicked):'—',totals.measuredClick&&totals.measuredClick<records.length?'Medidos: '+totals.measuredClick+'/'+records.length:'');
    summary.append(stats);block.append(summary);
    const renderDetail=()=>{
      if(block.querySelector('.campaign-detail'))return;
      const content=$('campaignDetailTemplate').content.cloneNode(true);
      const subset=recipientFilter(records,metrics);
      content.querySelector('.detail-count').textContent=subset.length+' de '+records.length+' destinatarios · métricas agregadas arriba sin filtros.';
      renderRecipientRows(subset,content.querySelector('tbody'),metrics);block.append(content);
    };
    block.addEventListener('toggle',()=>{if(block.open)renderDetail();});
    if(wasOpen){block.open=true;renderDetail()}
    return block;
  }
  function renderHistoryRows(){
    if(!historyView)return;
    const {entries,metrics,nativeReady,nativeLoading,nativeFailed,nativeMetricsReady,demoState}=historyView,container=$('campaignCards');
    const open=new Set([...container.querySelectorAll('details.campaign-block[open]')].map(el=>el.dataset.broadcastId));
    container.replaceChildren();
    const groups=new Map(),tests=[];
    for(const r of entries){if(r.nativeBroadcastId){if(!groups.has(r.nativeBroadcastId))groups.set(r.nativeBroadcastId,[]);groups.get(r.nativeBroadcastId).push(r);}else{tests.push(r)}}
    for(const [id,records] of groups)container.append(renderCampaignCard(id,records,metrics,open.has(id)));
    if(!groups.size)container.append(emptyState(nativeLoading?'Consultando campañas en Supabase…':nativeReady?'No hay campañas registradas.':'No se pudieron verificar las campañas. Pulsa Actualizar historial.'));
    const shown=recipientFilter(tests,metrics);
    write('testCount','('+tests.length+')');renderRecipientRows(shown,$('historyRows'),metrics);
    write('historyStatus',groups.size+' campaña(s) · '+(entries.length-tests.length)+' destinatario(s) de campañas. '+(nativeLoading?'Consultando Supabase…':nativeFailed?'No se pudo actualizar Supabase. Se muestran los últimos datos disponibles; pulsa Actualizar historial.':nativeReady?'Campañas consultadas en Supabase.':'Consulta parcial de campañas.')+(nativeMetricsReady?' Eventos consultados; sin eventos no equivale a no lectura.':' Métricas aún no verificadas.'));
    write('demoHistoryStatus',demoState==='loading'?'Consultando historial adicional de pruebas…':demoState==='failed'?'Historial adicional de pruebas no disponible. Las comunicaciones registradas en Supabase se mantienen.':demoState==='partial'?'Historial de pruebas parcialmente sincronizado.':'Historial adicional de pruebas consultado.');
  }
  async function loadHistory(){
    const button=$('refreshHistory');if(button.disabled)return;button.disabled=true;
    ledger.loading=true;ledger.failed=false;refreshHistoryView();
    // Independent authenticated reads: neither the audience nor the demo endpoint gates campaigns.
    void loadDemoHistory();
    try{
      const result=await bounded(fetchLedger);
      ledger={...result,metrics:{ready:false,byId:new Map()},loading:true,failed:false};refreshHistoryView();
      ledger.metrics=await metricResult(ledger.records);
    }catch{ledger.failed=true;ledger.ready=false;}
    finally{ledger.loading=false;button.disabled=false;refreshHistoryView();}
  }
  async function sendTest() {
    if(!demoAddress||demoSent||!demoHistoryVerified)return;
    const button=$('testEmail');button.disabled=true;write('testEmailStatus','Enviando prueba interna a Resend…');
    try {
      const result=await requestEmail('send-template-v2');if(!result.id||!result.record)throw new Error('No confirmado');await showDemoHistory(result.records,result.record,result.supabaseSynced,null,++demoGeneration);
      write('testEmailStatus','Aceptado por Resend y registrado · comprueba tu Gmail demo.');
    } catch(e){write('testEmailStatus','No confirmado: '+e.message+' · revisa Resend antes de reintentar.');button.disabled=false}
  }
  let busy = false;
  async function simulate() {
    if (busy) return;
    busy = true;$('simulate').disabled = true;
    write('runStatus','Comprobando acceso y datos…');
    try {
      const id = await requireAdmin();
      const [profiles, academy, preferenceResult] = await Promise.all([
        fetchRows('profiles','id,email,display_name,full_name,name,plan,subscription_status,blocked'),
        fetchRows('academy_subscriptions','user_id,status,access_until'),
        fetchRows('cdl_marketing_contact_preferences','email,user_id,status,source,consent_at,unsubscribed_at').then(rows=>({rows,ok:true})).catch(()=>({rows:[],ok:false}))
      ]);
      preferencesReady=preferenceResult.ok;const out = report(profiles, academy, id,preferenceResult.rows);current=out.users;renderTable();await findDemo();
      write('prefStatus',preferencesReady?'✓ Preferencias CRM conectadas a Supabase':'Preferencias no verificadas: campañas bloqueadas.');
      write('optoutCount',preferencesReady?number.format(current.filter(u=>u.consent==='unsubscribed').length):'—');write('consentedCount',preferencesReady?number.format(current.filter(u=>u.consentDisplay==='subscribed').length):'—');write('historicalCount',preferencesReady?number.format(current.filter(u=>u.consentDisplay==='historical').length):'—');
      write('profiles',number.format(out.profiles));write('candidates',number.format(out.candidates));write('eligible','0');
      write('runStatus','Tabla actualizada · simulación finalizada · no se envió ningún correo.');
      write('log',new Date().toLocaleString('es-ES')+' · Perfiles visibles: '+out.profiles+' · Potenciales: '+out.candidates+' · Envíos permitidos: 0');
    } catch (e) {
      current=[];preferencesReady=false;renderTable();write('optoutCount','—');write('consentedCount','—');write('historicalCount','—');write('prefStatus','Sin conexión verificada.');write('profiles','—');write('candidates','—');write('eligible','0');
      write('runStatus','No se completó la consulta. Revisa sesión o permisos.');write('log','Sin resultados verificados. No se envió nada.');
    } finally {busy=false;$('simulate').disabled=false}
  }
  async function init() {
    try {
      await requireAdmin();
      $('crm').hidden=false;write('status','Administrador verificado · módulo comercial aislado');
      const activateTab=tab=>{
        const isCampaign=tab==='campaign';
        for(const [name,active] of [['campaign',isCampaign],['audience',!isCampaign]]){$(name+'Tab').setAttribute('aria-selected',String(active));$(name+'Tab').tabIndex=active?0:-1;$(name+'Panel').hidden=!active;}
      };
      for(const name of ['campaign','audience']){
        $(name+'Tab').addEventListener('click',()=>activateTab(name));
        $(name+'Tab').addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?'campaign':e.key==='End'?'audience':name==='campaign'?'audience':'campaign';activateTab(next);$(next+'Tab').focus();}});
      }
      const resetPage=()=>{contactPage=0;renderTable()};
      $('simulate').addEventListener('click',simulate);$('contactSearch').addEventListener('input',resetPage);$('tierFilter').addEventListener('change',resetPage);$('accountFilter').addEventListener('change',resetPage);$('consentFilter').addEventListener('change',resetPage);
      $('contactPrev').addEventListener('click',()=>{contactPage--;renderTable()});$('contactNext').addEventListener('click',()=>{contactPage++;renderTable()});
      document.querySelectorAll('.sort-head').forEach(b=>b.addEventListener('click',()=>{if(sortKey===b.dataset.sort)sortDirection*=-1;else{sortKey=b.dataset.sort;sortDirection=1}sortHeads();resetPage()}));sortHeads();$('testEmail').addEventListener('click',sendTest);$('refreshHistory').addEventListener('click',loadHistory);$('minOpens').addEventListener('input',renderHistoryRows);$('historySort').addEventListener('change',renderHistoryRows);
      await Promise.all([simulate(),loadHistory()]);
    } catch (e) {
      current=[];$('crm').hidden=true;$('status').classList.add('error');
      write('status','Acceso reservado. Abre primero el Control Center con tu sesión de administrador.');
    }
  }
  init();
})();
