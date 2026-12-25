import {getStore} from '@netlify/blobs';
import {suppressions} from '../lib/cdl-marketing-optout.mjs';
const base='https://yhgqmbexjscojlrzguvh.supabase.co';
const anon="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InloZ3FtYmV4anNjb2pscnpndXZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcxNzA1NTcsImV4cCI6MjA4Mjc0NjU1N30.uXFLknfgsZ_3yH5t9cW0dfbwN_b3uOi6jcfM06inVu4";
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export default async function(request){
 if(request.method!=='POST')return json(405,{error:'Método no permitido'});
 const token=request.headers.get('x-cdl-marketing-token');
 if(!token||!/^[a-f0-9]{64}$/.test(token))return json(401,{error:'Autorización requerida'});
 try{
  const res=await fetch(base+'/rest/v1/rpc/cdl_marketing_operator_api',{method:'POST',headers:{apikey:anon,Authorization:'Bearer '+anon,'Content-Type':'application/json'},body:JSON.stringify({p_token:token,p_action:'summary'}),signal:AbortSignal.timeout(7000)});
  if(!res.ok)return json(403,{error:'Acceso no autorizado'});
  const allowed=await res.json();if(allowed?.operator!=='Samanta')return json(403,{error:'Acceso no autorizado'});
  const store=getStore({name:'cdl-marketing-resend-events',region:'eu-central-1',consistency:'strong'});
  const list=await store.list({prefix:'events/',paginate:true});
  const found=[]; for await(const page of list){for(const b of page.blobs||[]){found.push(b.key);if(found.length>=500)break;}if(found.length>=500)break;}
  const rows=[];for(const k of found){const row=await store.get(k,{type:'json',consistency:'strong'});if(row)rows.push(row);}
  rows.sort((a,b)=>a.occurredAt.localeCompare(b.occurredAt));
  const requests=suppressions();const optouts=[];
  for await(const page of await requests.list({prefix:'optouts/',paginate:true})){for(const b of page.blobs||[]){const request=await requests.get(b.key,{type:'json',consistency:'strong'});if(request)optouts.push(request);if(optouts.length>=500)break;}if(optouts.length>=500)break;}
  return json(200,{events:rows,optouts,truncated:found.length>=500||optouts.length>=500,configured:Boolean(process.env.CDL_MARKETING_RESEND_WEBHOOK_SECRET),engagementEnabled:process.env.CDL_MARKETING_ENGAGEMENT_TRACKING_ALLOWED==='true'});
 }catch{return json(503,{error:'Eventos no disponibles'});}
}
