import {createHash} from 'node:crypto';
import {getStore} from '@netlify/blobs';
import {issueToken,isSuppressed} from '../lib/cdl-marketing-optout.mjs';
const base='https://yhgqmbexjscojlrzguvh.supabase.co';
const anon="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InloZ3FtYmV4anNjb2pscnpndXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcxNzA1NTcsImV4cCI6MjA4Mjc0NjU1N30.uXFLknfgsZ_3yH5t9cW0dfbwN_b3uOi6jcfM06inVu4";
const digest=s=>createHash('sha256').update(s).digest('hex');
const permitted='662bc7c5a54656ca70b4c563a817d8427c24d23028f23d6fea8e00191a915b7d';
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export default async function (request) {
  if(request.method!=='POST')return json(405,{error:'Método no permitido'});
  const operatorToken=request.headers.get('x-cdl-marketing-token');
  const operator=Boolean(operatorToken);
  if(operator&&!/^[a-f0-9]{64}$/.test(operatorToken))return json(401,{error:'Autorización no válida'});
  if(!operator&&!['https://condinerolibre.com','https://www.condinerolibre.com'].includes(request.headers.get('origin')))return json(403,{error:'Origen no autorizado'});
  const authorization=request.headers.get('authorization');
  if(!operator&&!authorization?.startsWith('Bearer '))return json(401,{error:'Sesión requerida'});
  try {
    let body;
    try{body=await request.json()}catch{return json(400,{error:'Solicitud incorrecta'})}
    const recipient=typeof body.recipient==='string'?body.recipient.trim().toLowerCase():'';
    const headers={apikey:anon,Authorization:operator?'Bearer '+anon:authorization};
    const get=path=>fetch(base+path,{headers,signal:AbortSignal.timeout(7000)});
    const operatorRPC=async(action,payload={})=>{
      const response=await fetch(base+'/rest/v1/rpc/cdl_marketing_operator_api',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({p_token:operatorToken,p_action:action,p_payload:payload}),signal:AbortSignal.timeout(7000)});
      if(!response.ok)throw new Error('Autorización comercial no válida');
      return response.json();
    };
    let user,operatorDemo;
    if(operator){
      if(!['history','send-template-v2','send-demo-christmas-2026','send-demo-christmas-fxify-2026','send-demo-tracking-2026'].includes(body.action))return json(403,{error:'Operación no autorizada'});
      try{operatorDemo=await operatorRPC('authorize_demo')}catch{return json(403,{error:'Acceso comercial no autorizado o cuenta excluida'})}
      if(!operatorDemo?.allowed||typeof operatorDemo.recipient!=='string'||digest(operatorDemo.recipient)!==permitted)return json(403,{error:'Cuenta demo no verificada'});
    }else{
      const userResponse=await get('/auth/v1/user');if(!userResponse.ok)return json(401,{error:'Sesión no válida'});
      user=await userResponse.json();
      if(typeof user.id!=='string'||!(/^[0-9a-f-]{36}$/i.test(user.id)))return json(401,{error:'Sesión no válida'});
      const adminResponse=await get('/rest/v1/admin_users?select=user_id&user_id=eq.'+encodeURIComponent(user.id));
      if(!adminResponse.ok)return json(403,{error:'Permiso no verificado'});
      const admins=await adminResponse.json();
      if(!Array.isArray(admins)||!admins.some(x=>x.user_id===user.id))return json(403,{error:'Acceso reservado a administradores'});
    }
    const syncHistory=async records=>{
      const accepted=records.filter(r=>r?.status==='accepted'&&r.id);
      if(operator){
        try{
          for(const r of accepted){
            const result=await operatorRPC('log_demo',{recipient:r.recipient,template_key:r.templateKey||(r.templateVersion===2?'demo-welcome-v2':'demo-welcome-v1'),subject:r.subject,body_text:r.text,body_html:r.html||null,resend_id:r.id,sent_at:r.acceptedAt});
            if(!result?.logged)return false;
          }
          return true;
        }catch{return false;}
      }
      if(!accepted.length){
        try{return (await get('/rest/v1/cdl_marketing_communications?select=id&limit=1')).ok}catch{return false;}
      }
      try{
        const rows=accepted.map(r=>({user_id:r.userId,recipient_email:r.recipient,template_key:r.templateKey||(r.templateVersion===2?'demo-welcome-v2':'demo-welcome-v1'),subject:r.subject,body_text:r.text,body_html:r.html||null,status:'accepted',resend_id:r.id,created_at:r.startedAt,sent_at:r.acceptedAt,recorded_by:user.id}));
        const res=await fetch(base+'/rest/v1/cdl_marketing_communications?on_conflict=resend_id',{method:'POST',headers:{...headers,'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify(rows),signal:AbortSignal.timeout(7000)});
        if(!res.ok)return false;
        const ids=accepted.map(r=>r.id).filter(x=>/^[a-zA-Z0-9-]+$/.test(x));
        if(ids.length!==accepted.length)return false;
        const check=await get('/rest/v1/cdl_marketing_communications?select=resend_id&resend_id=in.('+ids.map(encodeURIComponent).join(',')+')');
        if(!check.ok)return false;const found=await check.json();
        return Array.isArray(found)&&ids.every(id=>found.some(x=>x.resend_id===id));
      }catch{return false;}
    };
    const store=getStore({name:'cdl-marketing-test-history',region:'eu-central-1',consistency:'strong'});
    const trackedDemo=body.action==='send-demo-tracking-2026';
    if(trackedDemo&&!operator)return json(403,{error:'Prueba exclusiva de Samanta'});
    const affiliate=body.action==='send-demo-christmas-fxify-2026';
    const seasonal=body.action==='send-demo-christmas-2026'||affiliate;
    if(seasonal&&!operator)return json(403,{error:'Prueba exclusiva de Samanta'});
    const recordKey=trackedDemo?'demo-tracking-2026':affiliate?'demo-christmas-fxify-2026':seasonal?'demo-christmas-2026':'demo-welcome-v2';
    const previous=await store.get('demo-welcome-v1',{type:'json',consistency:'strong'});
    const otherKeys=['demo-welcome-v2','demo-christmas-2026','demo-christmas-fxify-2026','demo-tracking-2026'].filter(k=>k!==recordKey);
    const other=await Promise.all(otherKeys.map(k=>store.get(k,{type:'json',consistency:'strong'})));
    const existing=await store.get(recordKey,{type:'json',consistency:'strong'});
    if(body.action==='history'){
      const records=[existing,...other,previous].filter(Boolean);
      const demo=records.find(r=>r.templateKey==='demo-tracking-2026'&&r.status==='accepted'&&r.id&&r.trackingAllowed===true);
      let demoTracking=null;
      if(demo){
        try{
          const events=getStore({name:'cdl-marketing-resend-events',region:'eu-central-1',consistency:'strong'});
          const rows=[];let complete=true;
          for await(const page of await events.list({prefix:'demo-tracking/'+digest(demo.id)+'/',paginate:true})){
            for(const b of page.blobs||[]){const row=await events.get(b.key,{type:'json',consistency:'strong'});if(row&&row.resendId===demo.id)rows.push(row);if(rows.length>=500){complete=false;break;}}
            if(!complete)break;
          }
          demoTracking={id:demo.id,events:rows,complete};
        }catch{}
      }
      return json(200,{record:existing||null,records,supabaseSynced:await syncHistory(records),demoTracking});
    }
    if(!['send-template-v2','send-demo-christmas-2026','send-demo-christmas-fxify-2026','send-demo-tracking-2026'].includes(body.action)||!recipient||recipient.length>254||digest(recipient)!==permitted)return json(403,{error:'Solo se permite la dirección demo autorizada'});
    if(existing?.status==='accepted'){const records=[existing,...other,previous].filter(Boolean);return json(200,{record:existing,records,id:existing.id,status:existing.status,supabaseSynced:await syncHistory(records)});}
    if(existing?.startedAt&&Date.now()-Date.parse(existing.startedAt)>23*60*60*1000)return json(409,{error:'Prueba anterior pendiente de verificar en Resend. No se reenviará automáticamente.'});
    let profiles;
    if(operator){
      if(recipient!==operatorDemo.recipient)return json(403,{error:'Solo la cuenta demo autorizada'});
      profiles=[{id:operatorDemo.user_id,email:operatorDemo.recipient}];
      // Consultar de nuevo justo antes de iniciar el único envío permitido.
      try{await operatorRPC('authorize_demo')}catch{return json(403,{error:'Cuenta excluida de comunicaciones'})}
    }else{
    const profileResponse=await get('/rest/v1/profiles?select=id,email&email=eq.'+encodeURIComponent(recipient)+'&limit=2');
    if(!profileResponse.ok)return json(403,{error:'No se verificó la cuenta demo'});
    profiles=await profileResponse.json();
    if(!Array.isArray(profiles)||profiles.length!==1||digest(String(profiles[0].email).trim().toLowerCase())!==permitted)return json(403,{error:'No se encontró la cuenta demo registrada'});
    const preferenceResponse=await get('/rest/v1/cdl_marketing_contact_preferences?select=status&or=(email.eq.'+encodeURIComponent(recipient)+',user_id.eq.'+encodeURIComponent(profiles[0].id)+')');
    if(!preferenceResponse.ok)return json(503,{error:'No se verificaron las bajas de Supabase'});
    const preferences=await preferenceResponse.json();
    if(!Array.isArray(preferences)||preferences.some(p=>p.status==='unsubscribed'))return json(403,{error:'Cuenta excluida de comunicaciones'});
    const historyReady=await get('/rest/v1/cdl_marketing_communications?select=id&limit=1');
    if(!historyReady.ok)return json(503,{error:'Historial Supabase no disponible; no se enviará el correo'});
    }
    if(await isSuppressed(recipient))return json(403,{error:'Cuenta excluida por solicitud de baja'});
    const subject=trackedDemo?'ConDineroLibre · prueba de apertura y clic':affiliate?'Felices fiestas de ConDineroLibre · un detalle navideño':seasonal?"Feliz Navidad, de parte de ConDineroLibre":'Tu primer paso en ConDineroLibre · diseño actualizado';
    let text=affiliate?"Hola, Pietro:\nGracias por formar parte de ConDineroLibre.\nEn estas fiestas, te deseamos paz, salud y tiempo para disfrutar de quienes más quieres. Que 2027 sea un año de nuevos comienzos y aprendizaje.\n¡Felices fiestas!\nUn detalle para estas fiestas\nSi ya estás considerando realizar una evaluación de trading con FXIFY, puedes aprovechar un 30% de descuento con el código MERRY30.\nConsulta la oferta: https://trader.fxify.com/purchasechallenge?affiliateId=7452\nEnlace de afiliado: CDL puede recibir una comisión. Oferta sujeta a las condiciones de FXIFY; el trading y las evaluaciones implican riesgo.\nUn abrazo,\nEquipo ConDineroLibre\nwww.condinerolibre.com\n¿Tienes alguna duda? Responde a este correo o escríbenos a info@condinerolibre.com.\nContenido educativo e informativo; no constituye asesoramiento financiero. El trading implica riesgo y los resultados pasados no garantizan resultados futuros.\nPara solicitar la baja de comunicaciones, responde indicando que deseas darte de baja.\n© ConDineroLibre. Todos los derechos reservados.\nPrueba interna de comunicación.":seasonal?"Hola, Pietro:\nGracias por formar parte de ConDineroLibre.\nEn estas fiestas, te deseamos paz, salud y tiempo para disfrutar de quienes más quieres.\nQue 2027 sea un año de nuevos comienzos y aprendizaje.\n¡Felices fiestas!\nUn abrazo,\nEquipo ConDineroLibre\nwww.condinerolibre.com\n¿Tienes alguna duda? Responde a este correo o escríbenos a info@condinerolibre.com.\nContenido educativo e informativo; no constituye asesoramiento financiero. El trading implica riesgo y los resultados pasados no garantizan resultados futuros.\nPara solicitar la baja de comunicaciones, responde indicando que deseas darte de baja.\n© ConDineroLibre. Todos los derechos reservados.\nPrueba interna de comunicación.":"Hola, Pietro:\nGracias por formar parte de ConDineroLibre.\nTe invitamos a explorar Aprende, nuestra biblioteca de contenidos educativos para comprender mejor los mercados y gestionar el riesgo.\nDescubre CDL: https://condinerolibre.com/\nUn saludo,\nEquipo ConDineroLibre\nwww.condinerolibre.com\n¿Tienes alguna duda? Responde a este correo o escríbenos a info@condinerolibre.com.\nContenido educativo e informativo; no constituye asesoramiento financiero. El trading implica riesgo y los resultados pasados no garantizan resultados futuros.\nPara solicitar la baja de comunicaciones, responde indicando que deseas darte de baja.\n© ConDineroLibre. Todos los derechos reservados.\nPrueba interna de comunicación.";
    let html=affiliate?"<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#242424;text-align:left;width:100%;max-width:620px;margin:0;padding:8px 0\"><img src=\"https://condinerolibre.com/images/marketing/cdl-felices-fiestas-2026.jpg\" width=\"600\" alt=\"ConDineroLibre · Felices fiestas, salud, paz y nuevas oportunidades\" style=\"display:block;width:100%;max-width:600px;height:auto;border:0;margin:0 0 18px\"><p style=\"margin:0 0 12px\">Hola, Pietro:</p><p style=\"margin:0 0 12px\">Gracias por formar parte de ConDineroLibre.</p><p style=\"margin:0 0 12px\">En estas fiestas, te deseamos paz, salud y tiempo para disfrutar de quienes más quieres. Que 2027 sea un año de nuevos comienzos y aprendizaje.</p><p style=\"color:#2f6942;font-weight:bold;margin:0 0 18px\">¡Felices fiestas!</p><div style=\"border:1px solid #d6e5d6;border-left:4px solid #b99a50;border-radius:4px;background:#f6faf5;padding:14px 16px;margin:0 0 18px\"><p style=\"margin:0 0 6px;font-weight:bold;color:#27623b\">Un detalle para estas fiestas</p><p style=\"margin:0 0 8px\">Si ya estás considerando realizar una evaluación de trading con FXIFY, puedes aprovechar un <strong>30% de descuento</strong> con el código <strong style=\"color:#27623b\">MERRY30</strong>.</p><p style=\"margin:8px 0\"><a href=\"https://trader.fxify.com/purchasechallenge?affiliateId=7452\" style=\"display:inline-block;background:#26734a;color:#fff;text-decoration:none;padding:9px 16px;border-radius:5px;font-weight:600\">Consultar promoción</a></p><p style=\"margin:9px 0 0;font-size:12px;color:#666\">Enlace de afiliado: CDL puede recibir una comisión. Oferta sujeta a las condiciones de FXIFY; el trading y las evaluaciones implican riesgo.</p></div><p style=\"margin:0 0 10px\">Un abrazo,<br>Equipo ConDineroLibre</p><p style=\"margin:0 0 10px\"><a href=\"https://condinerolibre.com/\" style=\"color:#247d36\">www.condinerolibre.com</a></p><img src=\"https://condinerolibre.com/cursos/curso-de-trading-master-pro-profesional-academico/logocdl.png\" width=\"218\" alt=\"ConDineroLibre · Trading y libertad financiera\" style=\"display:block;width:218px;max-width:100%;height:auto;border:0;margin:8px 0 12px\"><p style=\"font-size:13px;margin:0 0 12px\">¿Tienes alguna duda? Responde a este correo o escríbenos a <a href=\"mailto:info@condinerolibre.com\" style=\"color:#247d36\">info@condinerolibre.com</a>.</p><div style=\"border-top:1px solid #ddd;padding-top:10px;color:#666;font-size:12px;line-height:1.5\"><p style=\"margin:0 0 6px\">Contenido educativo e informativo; no constituye asesoramiento financiero. El trading implica riesgo y los resultados pasados no garantizan resultados futuros.</p><p style=\"margin:0 0 6px\">Para solicitar la baja de comunicaciones, <a href=\"mailto:info@condinerolibre.com?subject=Solicitud%20de%20baja\" style=\"color:#555;text-decoration:underline\">responde indicando que deseas darte de baja</a>.</p><p style=\"margin:0\">© ConDineroLibre. Todos los derechos reservados.<br>Prueba interna de comunicación.</p></div></div>":seasonal?"<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#242424;text-align:left;width:100%;max-width:620px;margin:0;padding:16px 0\"><div style=\"border-top:3px solid #c69b52;padding-top:14px;margin-bottom:16px\"><span style=\"font-size:12px;letter-spacing:1.2px;color:#527a40;font-weight:bold\">CON DINERO LIBRE · DICIEMBRE 2026</span><h2 style=\"margin:6px 0 0;font-size:24px;color:#2f6942;font-weight:600\">Feliz Navidad <span style=\"color:#c69b52\">✦</span></h2></div><p style=\"margin:0 0 12px\">Hola, Pietro:</p><p style=\"margin:0 0 12px\">Gracias por formar parte de ConDineroLibre.</p><p style=\"margin:0 0 12px\">En estas fiestas, te deseamos paz, salud y tiempo para disfrutar de quienes más quieres.</p><p style=\"margin:0 0 12px\">Que 2027 sea un año de nuevos comienzos y aprendizaje.</p><p style=\"color:#2f6942;font-weight:bold;margin:0 0 16px\">¡Felices fiestas!</p><p style=\"margin:0 0 10px\">Un abrazo,<br>Equipo ConDineroLibre</p><p style=\"margin:0 0 10px\"><a href=\"https://condinerolibre.com/\" style=\"color:#247d36\">www.condinerolibre.com</a></p><img src=\"https://condinerolibre.com/cursos/curso-de-trading-master-pro-profesional-academico/logocdl.png\" width=\"238\" alt=\"ConDineroLibre · Trading y libertad financiera\" style=\"display:block;width:238px;max-width:100%;height:auto;border:0;margin:8px 0 12px\"><p style=\"font-size:13px;margin:0 0 12px\">¿Tienes alguna duda? Responde a este correo o escríbenos a <a href=\"mailto:info@condinerolibre.com\" style=\"color:#247d36\">info@condinerolibre.com</a>.</p><div style=\"border-top:1px solid #ddd;padding-top:10px;color:#666;font-size:12px;line-height:1.5\"><p style=\"margin:0 0 6px\">Contenido educativo e informativo; no constituye asesoramiento financiero. El trading implica riesgo y los resultados pasados no garantizan resultados futuros.</p><p style=\"margin:0 0 6px\">Para solicitar la baja de comunicaciones, <a href=\"mailto:info@condinerolibre.com?subject=Solicitud%20de%20baja\" style=\"color:#555;text-decoration:underline\">responde indicando que deseas darte de baja</a>.</p><p style=\"margin:0\">© ConDineroLibre. Todos los derechos reservados.<br>Prueba interna de comunicación.</p></div></div>":"<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#242424;text-align:left;width:100%;max-width:620px;margin:0;padding:16px 0\"><p style=\"margin:0 0 12px\">Hola, Pietro:</p><p style=\"margin:0 0 12px\">Gracias por formar parte de ConDineroLibre.</p><p style=\"margin:0 0 12px\">Te invitamos a explorar Aprende, nuestra biblioteca de contenidos educativos para comprender mejor los mercados y gestionar el riesgo.</p><p style=\"margin:0 0 18px\"><a href=\"https://condinerolibre.com/\" style=\"color:#247d36;text-decoration:underline;font-weight:600\">Descubre CDL</a></p><p style=\"margin:0 0 10px\">Un saludo,<br>Equipo ConDineroLibre</p><p style=\"margin:0 0 10px\"><a href=\"https://condinerolibre.com/\" style=\"color:#247d36\">www.condinerolibre.com</a></p><img src=\"https://condinerolibre.com/cursos/curso-de-trading-master-pro-profesional-academico/logocdl.png\" width=\"238\" alt=\"ConDineroLibre · Trading y libertad financiera\" style=\"display:block;width:238px;max-width:100%;height:auto;border:0;margin:8px 0 12px\"><p style=\"font-size:13px;margin:0 0 12px\">¿Tienes alguna duda? Responde a este correo o escríbenos a <a href=\"mailto:info@condinerolibre.com\" style=\"color:#247d36\">info@condinerolibre.com</a>.</p><div style=\"border-top:1px solid #ddd;padding-top:10px;color:#666;font-size:12px;line-height:1.5\"><p style=\"margin:0 0 6px\">Contenido educativo e informativo; no constituye asesoramiento financiero. El trading implica riesgo y los resultados pasados no garantizan resultados futuros.</p><p style=\"margin:0 0 6px\">Para solicitar la baja de comunicaciones, <a href=\"mailto:info@condinerolibre.com?subject=Solicitud%20de%20baja\" style=\"color:#555;text-decoration:underline\">responde indicando que deseas darte de baja</a>.</p><p style=\"margin:0\">© ConDineroLibre. Todos los derechos reservados.<br>Prueba interna de comunicación.</p></div></div>";
    const previousToken=existing?.text?.match(/cdl-marketing-unsubscribe\?token=([a-f0-9]{64})/)?.[1];
    const unsubscribeToken=await issueToken(recipient,previousToken);
    const unsubscribeUrl='https://condinerolibre.com/.netlify/functions/cdl-marketing-unsubscribe?token='+unsubscribeToken;
    text=text.replace('Para solicitar la baja de comunicaciones, responde indicando que deseas darte de baja.','Para darte de baja: '+unsubscribeUrl);
    html=html.replace('mailto:info@condinerolibre.com?subject=Solicitud%20de%20baja',unsubscribeUrl).replace('responde indicando que deseas darte de baja','pulsa aquí para darte de baja');
    const startedAt=existing?.startedAt||new Date().toISOString();
    const record={recipient,userId:profiles[0].id,subject,text,html,templateVersion:trackedDemo?5:affiliate?4:seasonal?3:2,trackingAllowed:trackedDemo,templateKey:recordKey,from:'ConDineroLibre <equipo@envios.condinerolibre.com>',replyTo:'info@condinerolibre.com',startedAt,status:'pending'};
    const secret=process.env.CDL_MARKETING_RESEND_API_KEY;if(!secret)return json(503,{error:'Clave de Resend no configurada en producción'});
    await store.setJSON(recordKey,record);
    const result=await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json','Idempotency-Key':'cdl-marketing-'+recordKey},
      body:JSON.stringify({from:'ConDineroLibre <equipo@envios.condinerolibre.com>',to:[recipient],reply_to:'info@condinerolibre.com',subject,text,html,headers:{'List-Unsubscribe':'<'+unsubscribeUrl+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}}),signal:AbortSignal.timeout(9000)});
    const data=await result.json().catch(()=>({}));if(!result.ok||typeof data.id!=='string')return json(502,{error:'Resend no confirmó el envío',providerStatus:result.status});
    const accepted={...record,id:data.id,status:'accepted',acceptedAt:new Date().toISOString()};
    await store.setJSON(recordKey,accepted);
    const records=[accepted,...other,previous].filter(Boolean);return json(200,{id:data.id,status:'accepted',record:accepted,records,supabaseSynced:await syncHistory(records)});
  } catch {return json(503,{error:'Resultado no confirmado. Consulta Resend antes de volver a intentar.'})}
}
