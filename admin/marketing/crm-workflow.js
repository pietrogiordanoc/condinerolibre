(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const number = new Intl.NumberFormat('es-ES');
  const write = (id, value) => { $(id).textContent = String(value); };
  const clean = value => String(value || '').trim().toLowerCase();
  const paid = new Set(['paid','pro','premium','ultra','active']);
  const free = new Set(['free','freemium']);
  function report(profiles, academy, ownId) {
    const active = new Set(academy.filter(row => clean(row.status) === 'active').map(row => row.user_id));
    let candidates = 0;
    for (const p of profiles) {
      if (!p.id || p.id === ownId || p.blocked !== false || active.has(p.id)) continue;
      if (paid.has(clean(p.subscription_status)) || paid.has(clean(p.plan))) continue;
      if (free.has(clean(p.plan))) candidates++;
    }
    return { profiles: profiles.length, candidates, eligible: 0 };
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
      rows.push(...data);
      if(data.length<500)return rows;
    }
    throw new Error('La consulta alcanzó el límite seguro. No se mostrarán cifras parciales.');
  }
  let busy = false;
  async function simulate() {
    if (busy) return;
    busy = true;
    $('simulate').disabled = true;
    write('runStatus','Comprobando acceso y datos…');
    try {
      const id = await requireAdmin();
      const [profiles, academy] = await Promise.all([
        fetchRows('profiles','id,plan,subscription_status,blocked'),
        fetchRows('academy_subscriptions','user_id,status')
      ]);
      const out = report(profiles, academy, id);
      write('profiles',number.format(out.profiles));
      write('candidates',number.format(out.candidates));
      write('eligible','0');
      write('runStatus','Simulación finalizada. No se envió ningún correo.');
      write('log',new Date().toLocaleString('es-ES')+' · Simulación completada\nPerfiles visibles: '+out.profiles+' · Potenciales: '+out.candidates+' · Envíos permitidos: 0\nMotivo: consentimiento/exclusiones sin integrar.');
    } catch (e) {
      // Fail closed: never show stale results as current after a failed authorization or read.
      write('profiles','—');write('candidates','—');write('eligible','0');
      write('runStatus','No se completó la simulación. Revisa la sesión o los permisos.');
      write('log','Sin resultados verificados. No se envió nada.');
    } finally { busy = false; $('simulate').disabled = false; }
  }
  async function init() {
    try {
      await requireAdmin();
      $('crm').hidden = false;
      write('status','Administrador verificado · módulo comercial aislado');
      $('simulate').addEventListener('click',simulate);
    } catch (e) {
      $('crm').hidden = true;
      $('status').classList.add('error');
      write('status','Acceso reservado. Abre primero el Control Center con tu sesión de administrador.');
    }
  }
  init();
})();
