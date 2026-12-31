(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const CLEAN_CODE = /^CDL-[A-Z0-9][A-Z0-9-]{9,31}$/;
  const cleanCode = v => String(v || '').trim().toUpperCase();
  const cleanSource = v => /^[a-z0-9][a-z0-9_-]{0,59}$/.test(String(v||'').toLowerCase()) ? String(v).toLowerCase() : 'direct';
  const source = cleanSource(params.get('source'));
  let code = cleanCode(params.get('coupon')), offerActive = false, session = null, busy = false;
  const messages = {invalid:'No encontramos ese cupón. Revisa el código.',expired:'El cupón ya no está disponible.',sold_out:'Se agotaron las plazas de este cupón.',unavailable:'No es posible utilizar el cupón en este momento.',email_unverified:'Confirma tu correo para canjear el curso.',profile_pending:'Tu cuenta se está preparando. Vuelve a intentarlo en unos instantes.',login_required:'Inicia sesión antes de canjear.',already_access:'Ya tienes acceso a este curso. No se ha consumido ninguna plaza.',already_redeemed:'Este cupón ya fue canjeado en tu cuenta.',redeemed:'¡Acceso concedido! Ya puedes abrir tu curso.'};
  function show(text,error=false){$('message').textContent=text;$('message').classList.toggle('error',error);}
  function controls(){ $('guest').hidden=!!session; $('signed').hidden=!session; $('redeem').disabled=busy||!offerActive||!session; $('check').disabled=busy; $('loginBtn').disabled=busy; }
  function destination(){const q=new URLSearchParams();if(CLEAN_CODE.test(code))q.set('coupon',code);q.set('source',source);return '/cdl-portal/dashboard/cupon/?'+q.toString();}
  function setCode(v){code=cleanCode(v);$('code').value=code;const next=destination();$('register').href='/cdl-portal/registro/?next='+encodeURIComponent(next);}
  function linkCourse(courseId){if(typeof courseId!=='string'||!/^[-a-z0-9_]{1,60}$/.test(courseId)){return false;} $('classroom').href='/cdl-portal/dashboard/?course='+encodeURIComponent(courseId)+'#courses';$('classroom').hidden=false;return true;}
  // Public anon key already used by the CDL registration page; no privileged key is included.
  const sp = supabase.createClient('https://yhgqmbexjscojlrzguvh.supabase.co','eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InloZ3FtYmV4anNjb2pscnpndXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcxNzA1NTcsImV4cCI6MjA4Mjc0NjU1N30.uXFLknfgsZ_3yH5t9cW0dfbwN_b3uOi6jcfM06inVu4');
  async function lookup(){ if(busy)return;setCode($('code').value);$('offer').hidden=true;$('classroom').hidden=true;offerActive=false; if(!CLEAN_CODE.test(code)){show(messages.invalid,true);controls();return;} busy=true;controls();try{const {data,error}=await sp.rpc('cdl_coupon_preview',{p_code:code});if(error)throw error;if(data?.status==='active'){$('offer').hidden=false;$('courseTitle').textContent=data.title||'Curso CDL';$('offerStatus').textContent=`${data.remaining} plazas disponibles · canje hasta ${new Date(data.valid_until).toLocaleString('es-ES',{dateStyle:'medium',timeStyle:'short'})} (hora local).`;offerActive=true;show(session?'Cupón disponible. Pulsa Canjear acceso gratuito.':'Cupón disponible. Inicia sesión para canjearlo.');}else show(messages[data?.status]||messages.unavailable,true);}catch{show('No pudimos comprobar el cupón. Intenta de nuevo más tarde.',true);}finally{busy=false;controls();}}
  $('lookup').addEventListener('submit',e=>{e.preventDefault();lookup()});
  $('code').addEventListener('input',()=>{offerActive=false;$('offer').hidden=true;$('classroom').hidden=true;controls()});
  $('login').addEventListener('submit',async e=>{e.preventDefault();if(busy)return;busy=true;controls();try{const {data,error}=await sp.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});$('password').value='';if(error)throw error;session=data.session;show('Sesión iniciada. Comprueba el cupón y canjéalo.');}catch{$('password').value='';show('No se pudo iniciar sesión. Revisa tus datos o recupera el acceso.',true);}finally{busy=false;controls();}if(session&&CLEAN_CODE.test(code))await lookup();});
  $('redeem').addEventListener('click',async()=>{if(busy||!session||!offerActive)return;busy=true;controls();try{const {data,error}=await sp.rpc('cdl_coupon_redeem',{p_code:code,p_source:source});if(error)throw error;const ok=['redeemed','already_redeemed','already_access'].includes(data?.status);show(messages[data?.status]||messages.unavailable,!ok);if(ok&&linkCourse(data.course_id)){offerActive=false;}}catch{show('No podemos confirmar el canje. Consulta de nuevo antes de repetir.',true);offerActive=false;}finally{busy=false;controls();}});
  async function start(){setCode(code);try{const r=await sp.auth.getSession();if(!r.error)session=r.data.session;}catch{}controls();if(CLEAN_CODE.test(code))await lookup();else show('Introduce el código compartido por CDL.');}
  start();
})();
