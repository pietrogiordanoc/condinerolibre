import {createHmac,createHash,timingSafeEqual} from 'node:crypto';
import {getStore} from '@netlify/blobs';
import {recordOptout} from '../lib/cdl-marketing-optout.mjs';
const outbound=new Set(['email.sent','email.delivered','email.delivery_delayed','email.bounced','email.complained','email.failed','email.scheduled','email.suppressed','email.opened','email.clicked']);
const engagement=new Set(['email.opened','email.clicked']);
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const idHash=x=>createHash('sha256').update(x).digest('hex');
const validId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(x);
function parseAddr(x){if(typeof x!=='string')return '';return (x.match(/<([^<>]+)>\s*$/)?.[1]||x).trim().toLowerCase();}
function safeClick(x){try{const u=new URL(x);if(u.protocol!=='https:'||!['condinerolibre.com','www.condinerolibre.com'].includes(u.hostname))return null;const p=u.pathname;return ['/', '/aprende', '/aprende/'].includes(p)?u.origin+p:u.origin;}catch{return null;}}
function validSignature(secret,id,ts,sig,body,now=Date.now()){
  if(!secret?.startsWith('whsec_')||!validId(id)||!/^\d{10}$/.test(ts||'')||Math.abs(now/1000-Number(ts))>300||!sig||sig.length>10000)return false;
  const raw=Buffer.from(secret.slice(6),'base64');if(raw.length<16)return false;
  const expected=createHmac('sha256',raw).update(id+'.'+ts+'.').update(body).digest();
  return sig.split(' ').some(item=>{const [version,value]=item.split(',');if(version!=='v1'||!value)return false;const provided=Buffer.from(value,'base64');return provided.length===expected.length&&timingSafeEqual(expected,provided);});
}
export default async function (request){
 if(request.method!=='POST')return json(405,{error:'Método no permitido'});
 const secret=process.env.CDL_MARKETING_RESEND_WEBHOOK_SECRET;
 if(!secret)return json(503,{error:'Webhook no configurado'});
 if(Number(request.headers.get('content-length')||0)>131072)return json(413,{error:'Payload demasiado grande'});
 try{
  const raw=Buffer.from(await request.arrayBuffer());if(raw.length>131072)return json(413,{error:'Payload demasiado grande'});
  const sid=request.headers.get('svix-id'),ts=request.headers.get('svix-timestamp'),signature=request.headers.get('svix-signature');
  if(!validSignature(secret,sid,ts,signature,raw))return json(401,{error:'Firma no válida'});
  let event;try{event=JSON.parse(raw.toString('utf8'))}catch{return json(400,{error:'JSON no válido'})}
  if(!event||!event.data)return json(400,{error:'Evento no válido'});
  const type=event.type,data=event.data;
  if(type==='contact.updated'){
    if(data.unsubscribed!==true)return json(200,{ignored:'Sin baja global'});
    const recipient=parseAddr(data.email);
    if(!recipient||recipient.length>254||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipient))return json(400,{error:'Destinatario no válido'});
    await recordOptout(recipient);return json(200,{received:true,optout:true});
  }
  const isEngagement=engagement.has(type);
  let isInbound=type==='email.received';
  if(!outbound.has(type)&&!isInbound)return json(200,{ignored:'Evento ajeno al CRM'});
  if(isInbound){
   const inbound=String(process.env.CDL_MARKETING_INBOUND_ADDRESS||'').trim().toLowerCase();
   if(!inbound||!Array.isArray(data.to)||!data.to.map(parseAddr).includes(inbound))return json(200,{ignored:'Recepción no configurada'});
  }else if(!parseAddr(data.from).endsWith('@envios.condinerolibre.com'))return json(200,{ignored:'Dominio ajeno a CDL'});
  if(!validId(data.email_id))return json(400,{error:'ID de correo no válido'});
  const when=event.created_at||data.created_at;const parsed=Date.parse(when);if(!Number.isFinite(parsed))return json(400,{error:'Fecha no válida'});
  const row={providerEventId:sid,resendId:data.email_id,eventType:type,occurredAt:new Date(parsed).toISOString(),
    clickTarget:type==='email.clicked'?safeClick(data.click?.link):null,
    bounceType:type==='email.bounced'?String(data.bounce?.type||'').slice(0,40):null,
    messageId:typeof data.message_id==='string'?data.message_id.slice(0,254):null,
    ...(isInbound?{inboundFrom:parseAddr(data.from).slice(0,254)}:{})};
  if(!isInbound&&validId(data.broadcast_id))row.broadcastId=data.broadcast_id;
  if(type==='email.sent'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(row.broadcastId||'')&&Array.isArray(data.to)&&data.to.length===1){const recipient=parseAddr(data.to[0]);if(recipient.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipient))row.recipient=recipient;}
  if(type==='email.complained'&&Array.isArray(data.to)&&data.to.length===1){
    const recipient=parseAddr(data.to[0]);
    if(recipient.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipient))await recordOptout(recipient);
  }
  const store=getStore({name:'cdl-marketing-resend-events',region:'eu-central-1',consistency:'strong'});
  let prefix='events/';
  if(isEngagement){
    const demos=getStore({name:'cdl-marketing-test-history',region:'eu-central-1',consistency:'strong'});
    const demo=await demos.get('demo-tracking-2026',{type:'json',consistency:'strong'});
    if(demo?.status==='pending')return json(503,{error:'Prueba pendiente de confirmación'});
    if(demo?.status!=='accepted'||demo.trackingAllowed!==true||demo.id!==data.email_id||!Array.isArray(data.to)||data.to.length!==1||parseAddr(data.to[0])!==demo.recipient)return json(200,{ignored:'Seguimiento sin autorización individual'});
    prefix='demo-tracking/'+idHash(demo.id)+'/';
  }
  const key=prefix+idHash(sid);const existing=await store.get(key,{type:'json',consistency:'strong'});
  if(!existing)await store.setJSON(key,row);
  else if(existing.resendId===row.resendId&&existing.eventType===row.eventType&&(!existing.broadcastId||existing.broadcastId===row.broadcastId)){const patch={};if(row.broadcastId&&!existing.broadcastId)patch.broadcastId=row.broadcastId;if(row.recipient&&!existing.recipient)patch.recipient=row.recipient;if(Object.keys(patch).length)await store.setJSON(key,{...existing,...patch});}
  return json(200,{received:true,duplicate:Boolean(existing)});
 }catch{return json(503,{error:'No se confirmó almacenamiento; reintento requerido'});}
}
