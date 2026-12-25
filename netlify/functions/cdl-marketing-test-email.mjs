import {createHash} from 'node:crypto';
const base='https://yhgqmbexjscojlrzguvh.supabase.co';
const anon="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InloZ3FtYmV4anNjb2pscnpndXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcxNzA1NTcsImV4cCI6MjA4Mjc0NjU1N30.uXFLknfgsZ_3yH5t9cW0dfbwN_b3uOi6jcfM06inVu4";
const digest=s=>createHash('sha256').update(s).digest('hex');
const permitted='8156dc71e9c791527df7ca7c4694c067aa5721c55a9144e6defc7ea73879d424';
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
    if(!recipient||recipient.length>254||digest(recipient)!==permitted)return json(403,{error:'Solo se permite la dirección demo autorizada'});
    const headers={apikey:anon,Authorization:authorization};
    const get=path=>fetch(base+path,{headers,signal:AbortSignal.timeout(7000)});
    const userResponse=await get('/auth/v1/user');if(!userResponse.ok)return json(401,{error:'Sesión no válida'});
    const user=await userResponse.json();
    if(typeof user.id!=='string'||!(/^[0-9a-f-]{36}$/i.test(user.id)))return json(401,{error:'Sesión no válida'});
    const adminResponse=await get('/rest/v1/admin_users?select=user_id&user_id=eq.'+encodeURIComponent(user.id));
    if(!adminResponse.ok)return json(403,{error:'Permiso no verificado'});
    const admins=await adminResponse.json();
    if(!Array.isArray(admins)||!admins.some(x=>x.user_id===user.id))return json(403,{error:'Acceso reservado a administradores'});
    const secret=process.env.CDL_MARKETING_RESEND_API_KEY;if(!secret)return json(503,{error:'Clave de Resend no configurada en producción'});
    const result=await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json','Idempotency-Key':'cdl-marketing-demo-v1/'+new Date().toISOString().slice(0,10)},
      body:JSON.stringify({from:'ConDineroLibre <equipo@envios.condinerolibre.com>',to:[recipient],reply_to:'info@condinerolibre.com',subject:'ConDineroLibre · prueba de bienvenida',
        text:'Hola, Pietro:\nGracias por formar parte de ConDineroLibre.\nEste mensaje de prueba nos permite comprobar el envío y las respuestas antes de activar el CRM.\nUn saludo,\nEquipo ConDineroLibre',
        html:'<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#222;line-height:1.55"><h2 style="color:#137d4d">ConDineroLibre</h2><p>Hola, Pietro:</p><p>Gracias por formar parte de ConDineroLibre.</p><p>Este mensaje de prueba nos permite comprobar el envío y las respuestas antes de activar el CRM.</p><p>Un saludo,<br>Equipo ConDineroLibre</p><p style="font-size:12px;color:#666">Prueba interna · no es una campaña comercial.</p></div>'}),signal:AbortSignal.timeout(9000)});
    const data=await result.json().catch(()=>({}));if(!result.ok||typeof data.id!=='string')return json(502,{error:'Resend no confirmó el envío',providerStatus:result.status});
    return json(200,{id:data.id,status:'accepted'});
  } catch {return json(503,{error:'Resultado no confirmado. Consulta Resend antes de volver a intentar.'})}
}
