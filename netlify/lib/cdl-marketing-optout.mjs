import {createHash,randomBytes} from 'node:crypto';
import {getStore} from '@netlify/blobs';
const opts={region:'eu-central-1',consistency:'strong'};
export const hash=s=>createHash('sha256').update(s).digest('hex');
export const normal=s=>String(s||'').trim().toLowerCase();
export const tokens=()=>getStore({name:'cdl-marketing-unsubscribe-tokens',...opts});
export const suppressions=()=>getStore({name:'cdl-marketing-unsubscribe-requests',...opts});
export async function isSuppressed(email){return Boolean(await suppressions().get('optouts/'+hash(normal(email)),{type:'json',consistency:'strong'}));}
export async function issueToken(email,existingToken){
 const recipient=normal(email);if(!recipient||recipient.length>254||!recipient.includes('@'))throw Error('Destinatario incorrecto');
 const token=typeof existingToken==='string'&&/^[a-f0-9]{64}$/.test(existingToken)?existingToken:randomBytes(32).toString('hex');
 const store=tokens(),key='tokens/'+hash(token),prior=await store.get(key,{type:'json',consistency:'strong'});
 if(prior&&prior.recipient!==recipient)throw Error('Token conflictivo');
 if(!prior)await store.setJSON(key,{recipient,createdAt:new Date().toISOString()});
 return token;
}
export async function tokenRecord(token){
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return null;
 return tokens().get('tokens/'+hash(token),{type:'json',consistency:'strong'});
}
export async function recordOptout(recipient,reason=null){
 const email=normal(recipient),store=suppressions(),key='optouts/'+hash(email);const prior=await store.get(key,{type:'json',consistency:'strong'});
 const result={recipient:email,unsubscribedAt:prior?.unsubscribedAt||new Date().toISOString(),reason:prior?.reason||null};
 if(typeof reason==='string'&&reason.trim())result.reason=reason.trim().slice(0,300);
 await store.setJSON(key,result);return result;
}
