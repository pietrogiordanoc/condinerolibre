import {getStore} from '@netlify/blobs';
import {suppressions} from '../lib/cdl-marketing-optout.mjs';
const base='https://yhgqmbexjscojlrzguvh.supabase.co';
const anon="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InloZ3FtYmV4anNjb2pscnpndXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcxNzA1NTcsImV4cCI6MjA4Mjc0NjU1N30.uXFLknfgsZ_3yH5t9cW0dfbwN_b3uOi6jcfM06inVu4";
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const LIMIT=160,CONCURRENCY=12;
async function records(store,prefix){
 const found=[]; for await(const page of await store.list({prefix,paginate:true})){
  for(const blob of page.blobs||[]){if(typeof blob.key!=='string'||!blob.key.startsWith(prefix))continue;found.push(blob.key);if(found.length>LIMIT)break;}if(found.length>LIMIT)break;
 }
 let cursor=0;const keys=found.slice(0,LIMIT),rows=new Array(keys.length);
 await Promise.all(Array.from({length:Math.min(CONCURRENCY,keys.length)},async()=>{for(;;){const i=cursor++;if(i>=keys.length)return;const row=await store.get(keys[i],{type:'json',consistency:'strong'});if(!row)throw Error('Registro no disponible');rows[i]=row;}}));return {rows,truncated:found.length>LIMIT};
}
export default async function(request){
 if(request.method!=='POST')return json(405,{error:'Método no permitido'});
 const token=request.headers.get('x-cdl-marketing-token');
 if(!token||!/^[a-f0-9]{64}$/.test(token))return json(401,{error:'Autorización requerida'});
 try{
  const res=await fetch(base+'/rest/v1/rpc/cdl_marketing_operator_api',{method:'POST',headers:{apikey:anon,Authorization:'Bearer '+anon,'Content-Type':'application/json'},body:JSON.stringify({p_token:token,p_action:'summary'}),signal:AbortSignal.timeout(7000)});
  if(!res.ok)return json(403,{error:'Acceso no autorizado'});
  const allowed=await res.json();if(allowed?.operator!=='Samanta')return json(403,{error:'Acceso no autorizado'});
  let q;try{const raw=await request.text();if(raw.length>1024)return json(400,{error:'Solicitud demasiado grande'});q=raw?JSON.parse(raw):{};}catch{return json(400,{error:'JSON no válido'});}
  if(!q||typeof q!=='object'||Array.isArray(q)||(q.shard!==undefined&&(typeof q.shard!=='string'||!/^[a-f0-9]{0,64}$/.test(q.shard))))return json(400,{error:'Partición no válida'});const shard=q.shard||'';
  const store=getStore({name:'cdl-marketing-resend-events',region:'eu-central-1',consistency:'strong'});
  const events=await records(store,'events/'+shard); const optouts=await records(suppressions(),'optouts/'+shard);
  events.rows.sort((a,b)=>a.occurredAt.localeCompare(b.occurredAt));
  return json(200,{events:events.rows,optouts:optouts.rows,truncated:events.truncated||optouts.truncated,shard,configured:Boolean(process.env.CDL_MARKETING_RESEND_WEBHOOK_SECRET),engagementEnabled:process.env.CDL_MARKETING_ENGAGEMENT_TRACKING_ALLOWED==='true'});
 }catch{return json(503,{error:'Eventos no disponibles'});}
}
