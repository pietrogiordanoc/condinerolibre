import {createHash} from 'node:crypto';
import {getStore} from '@netlify/blobs';
const base='https://yhgqmbexjscojlrzguvh.supabase.co';
const anon="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InloZ3FtYmV4anNjb2pscnpndXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcxNzA1NTcsImV4cCI6MjA4Mjc0NjU1N30.uXFLknfgsZ_3yH5t9cW0dfbwN_b3uOi6jcfM06inVu4";
const digest=s=>createHash('sha256').update(s).digest('hex');
const permitted='662bc7c5a54656ca70b4c563a817d8427c24d23028f23d6fea8e00191a915b7d';
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export default async function (request) {
  if(request.method!=='POST')return json(405,{error:'Método no permitido'});
  if(!['https://condinerolibre.com','https://www.condinerolibre.com'].includes(request.headers.get('origin')))return json(403,{error:'Origen no autorizado'});
  const authorization=request.headers.get('authorization');
  if(!authorization?.startsWith('Bearer '))return json(401,{error:'Sesión requerida'});
  try {
    let body;
    try{body=await request.json()}catch{return json(400,{error:'Solicitud incorrecta'})}
    const recipient=typeof body.recipient==='string'?body.recipient.trim().toLowerCase():'';
    const headers={apikey:anon,Authorization:authorization};
    const get=path=>fetch(base+path,{headers,signal:AbortSignal.timeout(7000)});
    const userResponse=await get('/auth/v1/user');if(!userResponse.ok)return json(401,{error:'Sesión no válida'});
    const user=await userResponse.json();
    if(typeof user.id!=='string'||!(/^[0-9a-f-]{36}$/i.test(user.id)))return json(401,{error:'Sesión no válida'});
    const adminResponse=await get('/rest/v1/admin_users?select=user_id&user_id=eq.'+encodeURIComponent(user.id));
    if(!adminResponse.ok)return json(403,{error:'Permiso no verificado'});
    const admins=await adminResponse.json();
    if(!Array.isArray(admins)||!admins.some(x=>x.user_id===user.id))return json(403,{error:'Acceso reservado a administradores'});
    const store=getStore({name:'cdl-marketing-test-history',region:'eu-central-1',consistency:'strong'});
    const recordKey='demo-welcome-v1';
    const existing=await store.get(recordKey,{type:'json',consistency:'strong'});
    if(body.action==='history')return json(200,{record:existing||null});
    if(body.action!=='send'||!recipient||recipient.length>254||digest(recipient)!==permitted)return json(403,{error:'Solo se permite la dirección demo autorizada'});
    if(existing?.status==='accepted')return json(200,{record:existing,id:existing.id,status:existing.status});
    if(existing?.startedAt&&Date.now()-Date.parse(existing.startedAt)>23*60*60*1000)return json(409,{error:'Prueba anterior pendiente de verificar en Resend. No se reenviará automáticamente.'});
    const profileResponse=await get('/rest/v1/profiles?select=id,email&email=eq.'+encodeURIComponent(recipient)+'&limit=2');
    if(!profileResponse.ok)return json(403,{error:'No se verificó la cuenta demo'});
    const profiles=await profileResponse.json();
    if(!Array.isArray(profiles)||profiles.length!==1||digest(String(profiles[0].email).trim().toLowerCase())!==permitted)return json(403,{error:'No se encontró la cuenta demo registrada'});
    const subject='Tu primer paso en ConDineroLibre';
    const text='Hola, Pietro:\nGracias por formar parte de ConDineroLibre.\nTe invitamos a explorar Aprende, nuestra biblioteca de contenidos educativos para comprender mejor los mercados y gestionar el riesgo.\nEntra en https://condinerolibre.com/ y conoce los recursos disponibles.\nUn saludo,\nEquipo ConDineroLibre\nPrueba interna de comunicación; no es una campaña comercial.';
    const startedAt=existing?.startedAt||new Date().toISOString();
    const record={recipient,userId:profiles[0].id,subject,text,from:'ConDineroLibre <equipo@envios.condinerolibre.com>',replyTo:'info@condinerolibre.com',startedAt,status:'pending'};
    const secret=process.env.CDL_MARKETING_RESEND_API_KEY;if(!secret)return json(503,{error:'Clave de Resend no configurada en producción'});
    await store.setJSON(recordKey,record);
    const result=await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json','Idempotency-Key':'cdl-marketing-demo-welcome-v1'},
      body:JSON.stringify({from:'ConDineroLibre <equipo@envios.condinerolibre.com>',to:[recipient],reply_to:'info@condinerolibre.com',subject,text,html:'<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#222;line-height:1.55"><h2 style="color:#137d4d">ConDineroLibre</h2><p>Hola, Pietro:</p><p>Gracias por formar parte de ConDineroLibre.</p><p>Te invitamos a explorar Aprende, nuestra biblioteca de contenidos educativos para comprender mejor los mercados y gestionar el riesgo.</p><p><a href="https://condinerolibre.com/" style="color:#137d4d">Descubre CDL</a></p><p>Un saludo,<br>Equipo ConDineroLibre</p><p style="font-size:12px;color:#666">Prueba interna de comunicación; no es una campaña comercial.</p></div>'}),signal:AbortSignal.timeout(9000)});
    const data=await result.json().catch(()=>({}));if(!result.ok||typeof data.id!=='string')return json(502,{error:'Resend no confirmó el envío',providerStatus:result.status});
    const accepted={...record,id:data.id,status:'accepted',acceptedAt:new Date().toISOString()};
    await store.setJSON(recordKey,accepted);
    return json(200,{id:data.id,status:'accepted',record:accepted});
  } catch {return json(503,{error:'Resultado no confirmado. Consulta Resend antes de volver a intentar.'})}
}
