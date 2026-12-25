(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const number = new Intl.NumberFormat('es-ES');
  const write = (id, value) => { $(id).textContent = String(value); };
  const clean = value => String(value || '').trim().toLowerCase();
  let current = [];
  let demoAddress=null;
  let demoSent=false;
  const demoHash='662bc7c5a54656ca70b4c563a817d8427c24d23028f23d6fea8e00191a915b7d';
  let sortKey="name",sortDirection=1;
  const collator=new Intl.Collator("es",{sensitivity:"base",numeric:true});
  const account=u=>u.own?"Administrador":u.blocked?"Bloqueada":"No bloqueada";
  const action=u=>u.own?"Excluir cuenta interna":u.blocked?"Excluir bloqueado":u.potential?"Validar consentimiento":"Sin envío";
  const sortValue=u=>sortKey==="account"?account(u):sortKey==="action"?action(u):sortKey==="consent"?"No verificado":u[sortKey];
  function sortHeads(){document.querySelectorAll(".sort-head").forEach(b=>{const active=b.dataset.sort===sortKey;b.parentElement.setAttribute("aria-sort",active?(sortDirection===1?"ascending":"descending"):"none");b.querySelector("span").textContent=active?(sortDirection===1?"↑":"↓"):"↕";});}
  function tierFor(p, academy) {
    const s = academy.get(p.id);
    // Display mirrors the existing Control Center; never changes plan or Radar access.
    if (s && (s.status === 'active' || s.status === 'payment_failed' ||
        (s.status === 'cancelled' && s.access_until && Date.parse(s.access_until) > Date.now()))) return 'ultra';
    return p.plan === 'paid' || p.plan === 'pro' ? 'premium' : 'freemium';
  }
  function report(profiles, academy, ownId) {
    const byId = new Map(academy.map(s => [s.user_id,s]));
    const users = profiles.map(p => {
      const tier = tierFor(p, byId);
      const name = [p.display_name,p.full_name,p.name].find(v=>v && String(v).trim()) || String(p.email || '').split('@')[0] || 'Sin nombre';
      return {name:String(name),email:String(p.email||''),tier,blocked:p.blocked===true,own:p.id===ownId,
        // Conservatively exclude ambiguous plans and ambiguous account status from candidate pool.
        potential: p.id !== ownId && p.blocked === false && tier === 'freemium' && ['free','freemium'].includes(clean(p.plan))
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
    const accountState=$('accountFilter').value;
    const visible=current.filter(u=>(!q||clean(u.name+' '+u.email).includes(q))&&(!tier||u.tier===tier)&&(!accountState||(accountState==='admin'?u.own:accountState==='blocked'?u.blocked:!u.blocked&&!u.own))).sort((a,b)=>sortDirection*collator.compare(String(sortValue(a)||''),String(sortValue(b)||'')));
    const fragment=document.createDocumentFragment();
    for (const u of visible) {
      const tr=document.createElement('tr');if(u.blocked)tr.className='blocked-row';
      cell(tr,u.name);cell(tr,u.email||'—');
      const level=cell(tr,'');const tag=document.createElement('span');tag.className='tier '+u.tier;tag.textContent=u.tier.charAt(0).toUpperCase()+u.tier.slice(1);level.append(tag);
      cell(tr,account(u));
      cell(tr,'No verificado','state-chip');
      cell(tr,action(u));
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
      const field = table === 'profiles' ? 'id' : 'user_id';
      const {data,error} = await sp.from(table).select(select).order(field).range(offset,offset+499);
      if(error || !Array.isArray(data)) throw new Error('No se pudo consultar la fuente comercial.');
      rows.push(...data);if(data.length<500)return rows;
    }
    throw new Error('Límite seguro de consulta.');
  }
  async function findDemo() {
    demoAddress=null;
    for(const u of current){
      if(!u.email)continue;
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(clean(u.email)));
      const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
      if(hash===demoHash){demoAddress=u.email;break;}
    }
    $('testEmail').disabled=!demoAddress||demoSent;
  }
  async function requestEmail(action) {
    await requireAdmin();const {data,error}=await sp.auth.getSession();if(error||!data?.session?.access_token)throw new Error('Sesión requerida');
    const res=await fetch('/.netlify/functions/cdl-marketing-test-email',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify({action,recipient:demoAddress})});
    const result=await res.json();if(!res.ok)throw new Error(result.error||'No confirmado');return result;
  }
  function showHistory(records,currentRecord) {
    const body=$('historyRows');body.replaceChildren();
    const entries=Array.isArray(records)?records:[currentRecord].filter(Boolean);
    demoSent=currentRecord?.status==='accepted';
    $('testEmail').disabled=demoSent||!demoAddress;
    if(!entries.length){write('historyStatus','Ningún envío registrado todavía.');return}
    for(const record of entries){
      const tr=document.createElement('tr');cell(tr,record.recipient);
      const td=cell(tr,record.subject);const detail=document.createElement('details');const sum=document.createElement('summary');sum.textContent='Ver mensaje';detail.append(sum);const p=document.createElement('p');p.textContent=record.text;p.style.whiteSpace='pre-line';detail.append(p);td.append(detail);
      cell(tr,new Date(record.acceptedAt||record.startedAt).toLocaleString('es-ES'));cell(tr,record.status==='accepted'?'Aceptado por Resend':'Pendiente de verificar');cell(tr,record.id||'—');body.append(tr);
    }
    write('historyStatus',entries.length+' comunicación(es) registrada(s). '+(demoSent?'Nueva prueba aceptada por Resend.':'Prueba de nuevo template disponible.'));
  }
  async function loadHistory(){try{const out=await requestEmail('history');showHistory(out.records,out.record)}catch{write('historyStatus','Historial no disponible todavía. No se confirma ningún envío.');}}
  async function sendTest() {
    if(!demoAddress||demoSent)return;
    const button=$('testEmail');button.disabled=true;write('testEmailStatus','Enviando prueba interna a Resend…');
    try {
      const result=await requestEmail('send-template-v2');if(!result.id||!result.record)throw new Error('No confirmado');showHistory(result.records,result.record);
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
      const [profiles, academy] = await Promise.all([
        fetchRows('profiles','id,email,display_name,full_name,name,plan,subscription_status,blocked'),
        fetchRows('academy_subscriptions','user_id,status,access_until')
      ]);
      const out = report(profiles, academy, id);current=out.users;renderTable();await findDemo();
      write('profiles',number.format(out.profiles));write('candidates',number.format(out.candidates));write('eligible','0');
      write('runStatus','Tabla actualizada · simulación finalizada · no se envió ningún correo.');
      write('log',new Date().toLocaleString('es-ES')+' · Perfiles visibles: '+out.profiles+' · Potenciales: '+out.candidates+' · Envíos permitidos: 0');
    } catch (e) {
      current=[];renderTable();write('profiles','—');write('candidates','—');write('eligible','0');
      write('runStatus','No se completó la consulta. Revisa sesión o permisos.');write('log','Sin resultados verificados. No se envió nada.');
    } finally {busy=false;$('simulate').disabled=false}
  }
  async function init() {
    try {
      await requireAdmin();
      $('crm').hidden=false;write('status','Administrador verificado · módulo comercial aislado');
      $('simulate').addEventListener('click',simulate);$('contactSearch').addEventListener('input',renderTable);$('tierFilter').addEventListener('change',renderTable);$('accountFilter').addEventListener('change',renderTable);
      document.querySelectorAll('.sort-head').forEach(b=>b.addEventListener('click',()=>{if(sortKey===b.dataset.sort)sortDirection*=-1;else{sortKey=b.dataset.sort;sortDirection=1}sortHeads();renderTable()}));sortHeads();$('testEmail').addEventListener('click',sendTest);
      await simulate();await loadHistory();
    } catch (e) {
      current=[];$('crm').hidden=true;$('status').classList.add('error');
      write('status','Acceso reservado. Abre primero el Control Center con tu sesión de administrador.');
    }
  }
  init();
})();
