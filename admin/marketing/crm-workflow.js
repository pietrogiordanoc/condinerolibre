(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const number = new Intl.NumberFormat('es-ES');
  const write = (id, value) => { $(id).textContent = String(value); };
  const clean = value => String(value || '').trim().toLowerCase();
  let current = [];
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
    const visible=current.filter(u=>(!q||clean(u.name+' '+u.email).includes(q))&&(!tier||u.tier===tier));
    const fragment=document.createDocumentFragment();
    for (const u of visible) {
      const tr=document.createElement('tr');if(u.blocked)tr.className='blocked-row';
      cell(tr,u.name);cell(tr,u.email||'—');
      const level=cell(tr,'');const tag=document.createElement('span');tag.className='tier '+u.tier;tag.textContent=u.tier.charAt(0).toUpperCase()+u.tier.slice(1);level.append(tag);
      cell(tr,u.own?'Administrador':u.blocked?'Bloqueada':'No bloqueada');
      cell(tr,'No verificado','state-chip');
      cell(tr,u.own?'Excluir cuenta interna':u.blocked?'Excluir bloqueado':u.potential?'Validar consentimiento':'Sin envío');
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
      const out = report(profiles, academy, id);current=out.users;renderTable();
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
      $('simulate').addEventListener('click',simulate);$('contactSearch').addEventListener('input',renderTable);$('tierFilter').addEventListener('change',renderTable);
      await simulate();
    } catch (e) {
      current=[];$('crm').hidden=true;$('status').classList.add('error');
      write('status','Acceso reservado. Abre primero el Control Center con tu sesión de administrador.');
    }
  }
  init();
})();
