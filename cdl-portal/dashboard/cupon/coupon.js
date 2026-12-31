(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const CLEAN_CODE = /^CDL-[A-Z0-9][A-Z0-9-]{9,31}$/;
  const cleanCode = v => String(v || '').trim().toUpperCase();
  const cleanSource = v => /^[a-z0-9][a-z0-9_-]{0,59}$/.test(String(v||'').toLowerCase()) ? String(v).toLowerCase() : 'direct';
  const source = cleanSource(params.get('source'));
  const normalize = v => String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  // Reflect the current Classroom purchase catalog; prices are USD and only shown for a recognized course.
  const catalog = {
    'velas-japonesas': {title:'Velas Japonesas desde Cero',price:'$165 USD',image:'curso03.avif',description:'Entiende las velas japonesas, interpreta patrones y aprende a leer la acción del precio con ejemplos prácticos.',facts:['15 clases','2 h 15 min','Desde cero'],topics:['Leer el cuerpo y las mechas de una vela.','Reconocer Doji, Hammer y envolventes.','Interpretar patrones alcistas y bajistas.','Entender rupturas, indicadores y divergencias.'],teacher:true},
    'tradingview-basico':{title:'TradingView Básico',price:'$165 USD',image:'curso04.avif',description:'Aprende a configurar TradingView, organizar tus gráficos y aprovechar sus herramientas para analizar el mercado.',facts:['21 clases','4 h 5 min','Desde cero'],topics:['Personalizar tu espacio de trabajo.','Utilizar gráficos, indicadores y herramientas de dibujo.','Organizar instrumentos financieros.','Conocer líneas tendenciales y Pine Script.']},
    'master-pro':{title:'Master Pro Profesional Académico',price:'$350 USD',image:'curso01.avif',description:'Formación en análisis técnico y toma de decisiones con enfoque disciplinado.',facts:['Formación online'],topics:[]},
    'trading-prime':{title:'Trading Prime Elite Profesional',price:'$270 USD',image:'curso02.avif',description:'Formación avanzada sobre herramientas y estrategias de trading, con énfasis en disciplina y gestión del riesgo.',facts:['18 clases','4 h 55 min'],topics:['Conocer herramientas como MetaTrader y TradingView.','Comprender mercados y estrategias de trading.','Estudiar la gestión del riesgo.']},
    'indices-sinteticos':{title:'Índices Sintéticos',price:'$50 USD',image:'curso05-indices-sinteticos.avif',description:'Conoce los índices sintéticos y aprende conceptos de análisis con un enfoque práctico y responsable.',facts:['Formación online'],topics:[]},
    'indices-bursatiles':{title:'Índices Bursátiles',price:'$50 USD',image:'curso06-indices-bursatiles.avif',description:'Comprende los principales índices bursátiles y desarrolla un enfoque de análisis.',facts:['Formación online'],topics:[]},
    'criptos':{title:'Criptos',price:'$50 USD',image:'curso07-criptos.avif',description:'Conoce las bases del mercado cripto y cómo analizarlo con criterio y gestión del riesgo.',facts:['Formación online'],topics:[]},
    'forex-basico':{title:'Forex Básico',price:'$50 USD',image:'curso08-forex-basico.avif',description:'Primeros pasos en Forex: pares de divisas, lectura del mercado y gestión del riesgo.',facts:['Formación online'],topics:[]},
    'apuestas-deportivas':{title:'Apuestas Deportivas',price:'$50 USD',image:'curso09-apuestas.avif',description:'Formación educativa sobre evaluación de cuotas y presupuesto responsable.',facts:['Formación online'],topics:[]},
    'metatrader':{title:'MetaTrader',image:'curso12-metatrader.avif',description:'Conoce la plataforma MetaTrader y sus herramientas.',facts:['Formación online'],topics:[]}
  };
  const courseByTitle = title => Object.entries(catalog).find(([,v])=>normalize(v.title)===normalize(title));
  const hasCatalog = id => Object.prototype.hasOwnProperty.call(catalog,id);
  const hint = hasCatalog(params.get('course')) ? params.get('course') : null;
  let code = cleanCode(params.get('coupon')), offerActive=false, session=null, busy=false, claimOpen=false, captchaWidget=null, captchaLoading=false, currentTitle=null, currentCourseId=null;
  const messages = {invalid:'No encontramos ese cupón. Revisa el código.',expired:'El cupón ya no está disponible.',sold_out:'Se agotaron todas las plazas de este cupón.',unavailable:'No es posible utilizar el cupón en este momento.',email_unverified:'Confirma tu correo para reclamar el curso. Luego vuelve al enlace de este cupón.',profile_pending:'Tu cuenta se está preparando. Vuelve a intentarlo en unos instantes.',login_required:'Inicia sesión antes de reclamar.',already_access:'Ya tienes acceso a este curso. No se ha consumido ninguna plaza.',already_redeemed:'Este curso ya está en tu cuenta.',redeemed:'¡Ya es tuyo! Tu curso gratuito está disponible en CDL Academy.'};
  const sp = supabase.createClient('https://yhgqmbexjscojlrzguvh.supabase.co','eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InloZ3FtYmV4anNjb2pscnpndXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcxNzA1NTcsImV4cCI6MjA4Mjc0NjU1N30.uXFLknfgsZ_3yH5t9cW0dfbwN_b3uOi6jcfM06inVu4');
  function show(text='',kind=''){ $('message').textContent=text; $('message').className='status'+(kind?' '+kind:''); }
  function status(text,kind='neutral'){ $('offerStatus').textContent=text; $('offerStatus').className='status'+(kind?' '+kind:''); }
  function makeText(tag,text,cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n}
  function renderCourse(id,title){
    const c=hasCatalog(id)?catalog[id]:null;
    currentCourseId=c?id:null; currentTitle=title||c?.title||null;
    $('courseTitle').textContent=currentTitle||'Tu próximo curso CDL';
    $('courseDescription').textContent=c?.description||'Descubre el curso incluido en tu cupón y reclama tu acceso desde CDL Academy.';
    $('courseImage').src=c?'/images/'+c.image:'/images/logocdlwhatback.png';
    $('courseImage').style.objectFit=c?'cover':'contain';
    $('courseImage').alt=c?c.title:'ConDineroLibre';
    $('courseFacts').replaceChildren(...(c?.facts||['Formación online']).map(v=>makeText('span',v,'fact')));
    $('courseTopics').replaceChildren(...(c?.topics||[]).map(v=>makeText('li',v)));
    $('learnTitle').hidden=$('courseTopics').hidden=!(c?.topics?.length);
    $('teacher').hidden=!c?.teacher;
    $('curriculum').hidden=!(c?.topics?.length||c?.teacher);
    $('originalPrice').hidden=!c?.price;
    $('originalPrice').textContent=c?.price||'';
    $('priceCondition').textContent=offerActive?'Con tu cupón · acceso permanente':'Con cupón válido · acceso permanente';
  }
  function controls(){
    $('priceCondition').textContent=offerActive?'Con tu cupón · acceso permanente':'Con cupón válido · acceso permanente';
    $('cta').hidden=!offerActive||claimOpen||!!session;
    $('guest').hidden=!(offerActive&&claimOpen&&!session);
    $('signed').hidden=!(offerActive&&!!session);
    $('redeem').disabled=busy||!offerActive||!session;
    $('check').disabled=$('loginBtn').disabled=$('signupBtn').disabled=$('startClaim').disabled=busy;
  }
  function destination(){const q=new URLSearchParams();if(CLEAN_CODE.test(code))q.set('coupon',code);if(currentCourseId)q.set('course',currentCourseId);q.set('source',source);return '/cdl-portal/dashboard/cupon/?'+q.toString()}
  function setCode(v){code=cleanCode(v);$('code').value=code;}
  function linkCourse(courseId){if(typeof courseId!=='string'||!/^[-a-z0-9_]{1,60}$/.test(courseId))return false; $('classroom').href='/cdl-portal/dashboard/?course='+encodeURIComponent(courseId)+'#courses'; $('success').hidden=false;return true}
  async function lookup(){
    if(busy)return;
    setCode($('code').value);$('success').hidden=true;offerActive=false;claimOpen=false;show();status('Comprobando disponibilidad…');controls();
    if(!CLEAN_CODE.test(code)){status(messages.invalid,'error');controls();return}
    busy=true;controls();
    try{
      const {data,error}=await sp.rpc('cdl_coupon_preview',{p_code:code});if(error)throw error;
      if(data?.status==='active'){
        offerActive=true;const match=courseByTitle(data.title);
        renderCourse(match?.[0]||null,data.title||'Curso CDL');
        status(data.remaining+' plazas disponibles · canje hasta '+new Date(data.valid_until).toLocaleString('es-ES',{dateStyle:'medium',timeStyle:'short'})+' (hora local).','');
        $('codeArea').hidden=true;
        const u=new URL(location.href);u.searchParams.set('coupon',code);if(currentCourseId)u.searchParams.set('course',currentCourseId);else u.searchParams.delete('course');u.searchParams.set('source',source);history.replaceState(null,'',u.toString());
      }else{$('codeArea').hidden=false;status(messages[data?.status]||messages.unavailable,'error')}
    }catch{$('codeArea').hidden=false;status('No pudimos comprobar el cupón. Intenta de nuevo más tarde.','error')}
    finally{busy=false;controls()}
  }
  function showTab(mode,focus=false){
    const signup=mode==='signup';$('signup').hidden=!signup;$('login').hidden=signup;
    $('signupTab').setAttribute('aria-selected',String(signup));$('loginTab').setAttribute('aria-selected',String(!signup));
    if(signup)loadCaptcha();if(focus)$(signup?'name':'email').focus({preventScroll:true});
  }
  function loadCaptcha(){
    if(captchaWidget!==null||captchaLoading)return;
    captchaLoading=true;
    const mount=()=>{try{captchaWidget=window.hcaptcha.render('captcha',{sitekey:'75f2aeac-03f2-4250-9326-2598cc5caf9c',theme:'dark',size:innerWidth<362?'compact':'normal'});}catch{show('No pudimos cargar la verificación de seguridad. Recarga la página e inténtalo de nuevo.','error')}finally{captchaLoading=false}};
    if(window.hcaptcha?.render){mount();return}
    window.cdlCouponCaptchaReady=mount;const script=document.createElement('script');script.src='https://js.hcaptcha.com/1/api.js?onload=cdlCouponCaptchaReady&render=explicit';script.async=true;script.defer=true;script.onerror=()=>{captchaLoading=false;show('No se pudo cargar la verificación de seguridad. Recarga la página.','error')};document.head.append(script);
  }
  function resetCaptcha(){if(captchaWidget!==null){try{window.hcaptcha.reset(captchaWidget)}catch{}}}
  function captchaResponse(){try{return captchaWidget===null?'':window.hcaptcha.getResponse(captchaWidget)}catch{return ''}}
  async function saveProfileDetails(name,phone){
    if(!session)return;
    let r=await sp.from('profiles').update({full_name:name,phone}).eq('user_id',session.user.id);
    if(r.error&&/user_id.*does not exist|does not exist.*user_id/i.test(r.error.message||''))await sp.from('profiles').update({full_name:name,phone}).eq('id',session.user.id);
  }
  function notify(name,email){const body=new URLSearchParams({'form-name':'cdl_signup_notify',subject:'Nuevo Usuario: '+name,name,email});fetch('/cdl-portal/registro/',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:body.toString()}).catch(()=>{})}
  async function redeem(){
    if(busy||!session||!offerActive)return;
    busy=true;controls();
    try{const {data,error}=await sp.rpc('cdl_coupon_redeem',{p_code:code,p_source:source});if(error)throw error;
      const ok=['redeemed','already_redeemed','already_access'].includes(data?.status);show(messages[data?.status]||messages.unavailable,ok?'':'error');
      if(ok&&linkCourse(data.course_id)){offerActive=false;claimOpen=false;status('Curso disponible en tu cuenta.','');}
      else if(['sold_out','expired','unavailable'].includes(data?.status)){offerActive=false;claimOpen=false;$('codeArea').hidden=false;status(messages[data.status],'error')}
    }catch{show('No podemos confirmar el canje. Consulta de nuevo antes de repetir.','error');offerActive=false;claimOpen=false;$('codeArea').hidden=false;}
    finally{busy=false;controls()}
  }
  $('lookup').addEventListener('submit',e=>{e.preventDefault();lookup()});
  $('code').addEventListener('input',()=>{offerActive=false;claimOpen=false;$('success').hidden=true;controls()});
  $('changeCode').addEventListener('click',()=>{$('codeArea').hidden=false;$('code').focus()});
  $('startClaim').addEventListener('click',()=>{if(!offerActive||busy)return;claimOpen=true;controls();showTab('signup');$('guest').scrollIntoView({block:'nearest',behavior:'smooth'})});
  $('signupTab').addEventListener('click',()=>showTab('signup',true));
  $('loginTab').addEventListener('click',()=>showTab('login',true));
  $('marketingCdl').addEventListener('change',()=>{$('marketingAffiliate').disabled=!$('marketingCdl').checked;if(!$('marketingCdl').checked)$('marketingAffiliate').checked=false});
  $('login').addEventListener('submit',async e=>{
    e.preventDefault();if(busy||!offerActive)return;busy=true;controls();show('Iniciando sesión…','neutral');
    try{const {data,error}=await sp.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});$('password').value='';if(error)throw error;session=data.session;show('Sesión iniciada. Estamos reclamando tu curso.','neutral')}catch{$('password').value='';show('No se pudo iniciar sesión. Revisa tus datos o recupera el acceso.','error')}finally{busy=false;controls()}
    if(session)await redeem()
  });
  $('signup').addEventListener('submit',async e=>{
    e.preventDefault();if(busy||!offerActive)return;
    const name=$('name').value.trim(), email=$('signupEmail').value.trim(), phone=$('phone').value.replace(/[\s()-]/g,''), password=$('signupPassword').value, captcha=captchaResponse();
    if(name.length<2){show('Ingresa tu nombre completo.','error');return}
    if(!/^\+[1-9]\d{6,14}$/.test(phone)){show('Ingresa un teléfono válido con código de país.','error');return}
    if(!captcha){show('Completa la verificación de seguridad.','error');return}
    busy=true;controls();show('Creando tu cuenta…','neutral');
    try{
      const canonical=(['condinerolibre.com','www.condinerolibre.com'].includes(location.hostname)?location.origin:'https://condinerolibre.com');
      const {data,error}=await sp.auth.signUp({email,password,options:{data:{name,full_name:name,display_name:name,phone,referral_code:null},captchaToken:captcha,emailRedirectTo:canonical+destination()}});
      $('signupPassword').value='';resetCaptcha();if(error)throw error;
      session=data.session||null;
      if(session){try{await saveProfileDetails(name,phone)}catch{};if($('marketingCdl').checked){try{await sp.rpc('cdl_set_my_marketing_preferences',{p_cdl:true,p_affiliate:$('marketingAffiliate').checked})}catch{}}}
      notify(name,email);
      if(!session){show('Revisa tu correo y confirma tu cuenta. Después vuelve a este mismo enlace e inicia sesión para reclamar el curso. Las plazas se asignan al completar el canje.','neutral');showTab('login');}
    }catch{$('signupPassword').value='';resetCaptcha();show('No pudimos completar el registro. Revisa tus datos o vuelve a intentarlo. Si ya tienes cuenta, inicia sesión.','error')}
    finally{busy=false;controls()}
    if(session)await redeem()
  });
  $('redeem').addEventListener('click',redeem);
  async function start(){
    if(hint)renderCourse(hint);else if(CLEAN_CODE.test(code))renderCourse(null);else renderCourse('velas-japonesas');
    setCode(code);
    try{const r=await sp.auth.getSession();if(!r.error)session=r.data.session}catch{}
    controls();
    if(CLEAN_CODE.test(code)){$('codeArea').hidden=true;await lookup()}
    else status('Introduce tu cupón para confirmar la oferta.')
  }
  start();
})();
