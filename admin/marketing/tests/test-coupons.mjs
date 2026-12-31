import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
const ids = Object.fromEntries(['admin','a','b','c','blocked','unverified','paid','removed','next','revoked'].map((k,i)=>[k,'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')]));
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE SQL STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
GRANT USAGE ON SCHEMA public,auth TO anon,authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated;
CREATE TABLE public.profiles(id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,blocked boolean DEFAULT false);
CREATE TABLE public.admin_users(user_id uuid PRIMARY KEY REFERENCES auth.users(id));
CREATE TABLE public.courses(id text PRIMARY KEY,title text,active boolean DEFAULT true);
CREATE TABLE public.course_enrollments(user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,course_id text REFERENCES public.courses(id),granted_by uuid REFERENCES auth.users(id),PRIMARY KEY(user_id,course_id));
CREATE TABLE public.academy_subscriptions(user_id uuid PRIMARY KEY REFERENCES auth.users(id));
CREATE FUNCTION public.academy_has_access(target_user uuid) RETURNS boolean LANGUAGE SQL STABLE AS $$SELECT EXISTS(SELECT 1 FROM public.academy_subscriptions WHERE user_id=target_user)$$;
INSERT INTO public.courses VALUES ('velas-japonesas','Velas Japonesas',true),('tradingview-basico','TradingView',true),('inactive','Curso inactivo',false);
`);
for(const [k,id] of Object.entries(ids)){
 await db.query('INSERT INTO auth.users VALUES($1,$2)',[id,k==='unverified'?null:new Date().toISOString()]);
 await db.query('INSERT INTO public.profiles VALUES($1,$2)',[id,k==='blocked']);
}
await db.query('INSERT INTO public.admin_users VALUES($1)',[ids.admin]);
await db.query('INSERT INTO public.academy_subscriptions VALUES($1)',[ids.paid]);
const sql=readFileSync('CDL_Marketing_Coupon_Enrollment.sql','utf8');
await db.exec(sql);await db.exec(sql); // migration idempotent on existing schema
const query=async (q,params=[]) => (await db.query(q,params)).rows[0]?.x;
async function as(k, cb){
 await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[k?ids[k]:'']);await db.exec('SET ROLE '+(k?'authenticated':'anon'));try{return await cb()}finally{await db.exec('RESET ROLE')}
}
const a='CDL-AAAAAAAAAAAAAAAA', b='CDL-BBBBBBBBBBBBBBBB', c='CDL-CCCCCCCCCCCCCCCC',d='CDL-DDDDDDDDDDDDDDDD';
const create=(code,max,course='velas-japonesas')=>as('admin',()=>query('SELECT public.cdl_coupon_admin_create($1,$2,$3,$4,$5) x',[code,course,'synthetic',max,72]));
const redeem=(k,code,source='facebook-trading')=>as(k,()=>query('SELECT public.cdl_coupon_redeem($1,$2) x',[code,source]));
const preview=(code)=>as(null,()=>query('SELECT public.cdl_coupon_preview($1) x',[code]));
const cases=[];
async function check(name,fn){await fn();cases.push(name);}
await check('migration twice; no campaigns created',async()=>assert.equal(Number(await query('SELECT count(*) x FROM public.cdl_coupon_campaigns')),0));
await check('anonymous cannot create or redeem; no table access',async()=>{await assert.rejects(as(null,()=>query("SELECT public.cdl_coupon_admin_list() x")));await assert.rejects(as(null,()=>query("SELECT public.cdl_coupon_redeem('CDL-AAAAAAAAAAAAAAAA') x")));await assert.rejects(as(null,()=>query('SELECT count(*) x FROM public.cdl_coupon_campaigns')));});
await check('ordinary user cannot create, list or pause; no direct access',async()=>{await assert.rejects(as('a',()=>query("SELECT public.cdl_coupon_admin_create('CDL-AAAAAAAAAAAAAAAA','velas-japonesas','x',1,72) x")));await assert.rejects(as('a',()=>query("SELECT public.cdl_coupon_admin_list() x")));await assert.rejects(as('a',()=>query("SELECT public.cdl_coupon_admin_pause('CDL-AAAAAAAAAAAAAAAA') x")));await assert.rejects(as('a',()=>query('SELECT count(*) x FROM public.cdl_coupon_redemptions')));});
await check('inactive course not offered',async()=>assert.rejects(create(d,1,'inactive')));
await check('admin creates coupon, public preview only limited metadata',async()=>{assert.equal((await create(a,2)).code,a);const p=await preview(a);assert.deepEqual(Object.keys(p).sort(),['remaining','status','title','valid_until'].sort());assert.equal(p.remaining,2);});
await check('invalid code, blocked and unverified users, active academy excluded',async()=>{assert.equal((await redeem('a','BAD')).status,'invalid');assert.equal((await redeem('blocked',a)).status,'unavailable');assert.equal((await redeem('unverified',a)).status,'email_unverified');assert.equal((await redeem('paid',a)).status,'already_access');assert.equal((await preview(a)).remaining,2);});
await check('successful enrollment, source attribution and idempotent repeat',async()=>{assert.equal((await redeem('a',a)).status,'redeemed');assert.equal((await redeem('a',a)).status,'already_redeemed');assert.equal((await preview(a)).remaining,1);assert.equal(Number(await query('SELECT count(*) x FROM public.course_enrollments WHERE user_id=$1 AND course_id=$2',[ids.a,'velas-japonesas'])),1);assert.equal(await query('SELECT source x FROM public.cdl_coupon_redemptions WHERE user_id=$1',[ids.a]),'facebook-trading');});
await check('another code cannot consume quota for already-owned course',async()=>{await create(b,3);assert.equal((await redeem('a',b)).status,'already_access');assert.equal((await preview(b)).remaining,3);});
await check('quota enforced; invalid source normalized',async()=>{assert.equal((await redeem('b',a,'private email@example.com')).status,'redeemed');assert.equal(await query('SELECT source x FROM public.cdl_coupon_redemptions WHERE user_id=$1',[ids.b]),'direct');assert.equal((await redeem('c',a)).status,'sold_out');assert.equal((await preview(a)).status,'sold_out');});
await check('pause blocks new claims, leaves enrollment unchanged',async()=>{assert.equal((await redeem('c',b)).status,'redeemed');assert.equal(await as('admin',()=>query('SELECT public.cdl_coupon_admin_pause($1) x',[b])),true);assert.equal((await redeem('next',b)).status,'expired');assert.equal((await redeem('c',b)).status,'already_redeemed');});
await check('expired campaign rejects new claims',async()=>{await create(c,2,'tradingview-basico');await db.query("UPDATE public.cdl_coupon_campaigns SET valid_from=now()-interval '2 days',valid_until=now()-interval '1 day' WHERE code=$1",[c]);assert.equal((await redeem('next',c)).status,'expired');});
await check('deleting account does not reopen coupon quota',async()=>{await db.query('DELETE FROM auth.users WHERE id=$1',[ids.b]);assert.equal((await preview(a)).status,'sold_out');assert.equal(Number(await query('SELECT redeemed_count x FROM public.cdl_coupon_campaigns WHERE code=$1',[a])),2);});
await check('admin revocation not silently reversed',async()=>{await db.query('DELETE FROM public.course_enrollments WHERE user_id=$1 AND course_id=$2',[ids.a,'velas-japonesas']);assert.equal((await redeem('a',a)).status,'unavailable');});
await check('admin stats aggregate only, no user identities',async()=>{const rows=await as('admin',()=>query('SELECT public.cdl_coupon_admin_list() x'));const campaign=rows.find(x=>x.code===a);assert.equal(campaign.redeemed,2);assert.ok(!JSON.stringify(rows).includes(ids.a));});
console.log('PASS',cases.length,cases.join(' | '));await db.close();
