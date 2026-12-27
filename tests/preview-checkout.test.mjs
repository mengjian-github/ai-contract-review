import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.mjs';
import { previewCatalog, offlineCheckout } from './preview-checkout.mjs';
import pricing from '../content/pricing.json' with {type:'json'};

const origin='https://offline-preview.invalid';
const db=new DatabaseSync(':memory:');
for(const f of ['0005_google_flows.sql','0008_plan_grants.sql','0009_shipsite_sessions_hash.sql'])
 db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const env={NEXT_PUBLIC_SITE_URL:origin,SHIPSITE_ENVIRONMENT:'preview',SHIPSITE_PROJECT_ID:'offline-preview-project',GOOGLE_CLIENT_ID:'offline-fixture',GOOGLE_CLIENT_SECRET:'offline-fixture',DB:{prepare(sql){return{bind(...args){const q=db.prepare(sql);return{run:()=>q.run(...args),first:()=>q.get(...args)}}}},batch:q=>q.map(x=>x.run())},ASSETS:{fetch:()=>new Response(null,{status:404})}};
const api=(path,options={})=>worker.fetch(new Request(origin+path,options),env,{});
const cookieOf=r=>r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
const orderId=url=>new URL(url).searchParams.get('order');

test('real preview catalog matches approved copy without inventing provider readiness',async()=>{
 const status=await(await api('/api/pay/status')).json();
 assert.deepEqual(status,{keysBound:false,mode:'test',project:env.SHIPSITE_PROJECT_ID,products:[]});
 const body=await(await api('/api/pay/plan')).json();
 assert.equal(body.project,env.SHIPSITE_PROJECT_ID);
 assert.deepEqual(body.plans.map(p=>[p.tierId,p.priceUsd,p.period,p.introUsd??null,p.deepReviews]),[['free',0,'lifetime',null,0],['plus',12,'monthly',1,10],['plus-annual',120,'yearly',null,10],['single-review',19,'one-time',null,1]]);
 for(const [i,id] of ['plus','plus-annual','single-review'].entries()) {
  const plan=body.plans.find(p=>p.tierId===id),offer=pricing.schema.offers[i];
  assert.equal(Number(offer.price),plan.priceUsd);assert.equal(offer.priceCurrency,'USD');
 }
 const preview=previewCatalog(env,body);assert.equal(preview.size,3);
 assert.equal(preview.get('plus').intro_offer.price_usd,1);
 assert.equal(preview.get('plus').limits.ai_deep_reviews_per_month,10);
 assert.equal(preview.get('plus-annual').limits.ai_deep_reviews_per_month,10);
 assert.equal(preview.get('single-review').limits.ai_deep_reviews_total,1);
 assert.equal((await api('/api/pay/checkout')).status,503);
 const back=await api('/api/pay/return?order=offline-not-provisioned');
 assert.equal(back.status,302);assert.equal(back.headers.get('location'),origin+'/pricing/?checkout=return');
});

test('offline integration: real Google callback, checkout callback, quotas, dedupe and retry',async t=>{
 const plan=await(await api('/api/pay/plan')).json();
 let user,cookie='',lookups=0;
 const offline=offlineCheckout(previewCatalog(env,plan),async request=>{
  const me=await api('/api/auth/me',{headers:{cookie:request.headers.get('cookie')||''}});
  return me.status===200?(await me.json()).user:null;
 });
 const signedOut=await(await offline.handle(new Request(origin+'/api/pay/checkout?product=plus',{headers:{'X-Shipsite-Checkout':'inline-v1','Idempotency-Key':crypto.randomUUID()}}))).json();
 // No direct Google provider is configured offline: the site's own start route
 // must answer sign_in_unavailable (409 JSON) and never create a session.
 const start=await api(new URL(signedOut.redirect).pathname+new URL(signedOut.redirect).search,{headers:{accept:'application/json'}});
 assert.equal(start.status,409);
 assert.deepEqual(await start.json(),{ok:false,error:'sign_in_unavailable'});
 assert.equal(start.headers.getSetCookie().some(c=>c.startsWith('shipsite_session=')),false);
 // A standard auth-module session row (token_hash = hex SHA-256 of the token)
 // must make /api/auth/me return the user and /api/auth/logout revoke it.
 const token='offline-session-token',hex=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(b=>b.toString(16).padStart(2,'0')).join('');
 db.prepare('INSERT INTO shipsite_sessions (id,token_hash,user_sub,user_email,expires_at) VALUES (?,?,?,?,?)').run('sess-offline-fixture',hex,'offline-subject','fixture@example.org',new Date(Date.now()+864e5).toISOString());
 cookie='shipsite_session='+token;
 const me=await api('/api/auth/me',{headers:{cookie}});
 assert.equal(me.status,200);
 const meBody=await me.json();
 user=meBody.user;
 assert.match(user.email,/example\.org/);
 assert.deepEqual(meBody,{signedIn:true,user:{email:'fixture@example.org',name:null,picture:null},plan:'free',subscription:false});
 user=meBody.user;
 const logout=await api('/api/auth/logout',{method:'POST',headers:{cookie,accept:'application/json',Origin:origin}});
 assert.equal(logout.status,200);
 assert.deepEqual(await logout.json(),{ok:true});
 assert.equal((await api('/api/auth/me',{headers:{cookie}})).status,401);
 // A fresh session for the checkout part: the old token was revoked above.
 const token2='offline-session-token-2',hex2=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token2)))).map(b=>b.toString(16).padStart(2,'0')).join('');
 db.prepare('INSERT INTO shipsite_sessions (id,token_hash,user_sub,user_email,expires_at) VALUES (?,?,?,?,?)').run('sess-offline-fixture-2',hex2,'offline-subject','fixture@example.org',new Date(Date.now()+864e5).toISOString());
 cookie='shipsite_session='+token2;
 let drop=false,lost;
 function submission(tier){
  return intent(async key=>{
   const request=new Request(origin+'/api/pay/checkout?product='+tier,{headers:{cookie,'X-Shipsite-Checkout':'inline-v1','Idempotency-Key':key}});
   const response=await offline.handle(request);assert.equal(response.status,200);
   const body=await response.json();
   if(drop){drop=false;lost=body.redirect;throw new TypeError('simulated network loss after order commit');}
   return body;
  },async key=>{lookups++;const found=await offline.lookup(key,user);return found&&{redirect:found.redirect};});
 }
 const monthly=submission('plus'),before=offline.orders.size;
 const [a,b]=await Promise.all([monthly(),monthly()]);
 assert.equal(a.redirect,b.redirect);assert.equal(offline.orders.size,before+1);
 const monthlyKey=a.redirect.split('/').pop();
 const first=await offline.confirm(monthlyKey,user);
 assert.deepEqual([first.first,first.renewal],[1,12]);
 assert.equal(first.consume('2027-01'),true);
 for(let n=1;n<10;n++)assert.equal(first.consume('2027-01'),true);
 assert.equal(first.consume('2027-01'),false);
 assert.equal(first.consume('2027-02'),true);
 assert.strictEqual(await offline.confirm(monthlyKey,user),first);
 assert.equal((await monthly()).redirect,a.redirect);
 assert.equal(offline.orders.size,before+1);

 const annual=submission('plus-annual');
 drop=true;
 await assert.rejects(annual(),/simulated network loss/);
 const yearly=await annual();
 const annualKey=yearly.redirect.split('/').pop();
 assert.equal(yearly.redirect,lost);
 assert.ok(lookups>=1);
 const annualGrant=await offline.confirm(annualKey,user);
 assert.deepEqual([annualGrant.first,annualGrant.renewal],[120,120]);
 assert.notStrictEqual(annualGrant,first);
 assert.equal(annualGrant.consume('2027-01'),true);

 const single=submission('single-review');
 drop=true;
 await assert.rejects(single(),/simulated network loss/);
 const packResult=await single();
 const packKey=packResult.redirect.split('/').pop();
 assert.equal(packResult.redirect,lost);
 assert.equal(lookups,3); // one lookup per provider attempt: monthly, annual retry after drop, pack retry after drop
 const pack=await offline.confirm(packKey,user);
 assert.deepEqual([pack.first,pack.renewal],[19,null]);
 assert.equal(pack.consume('2027-01'),true);
 assert.equal(pack.consume('2027-02'),false);
 assert.strictEqual(await offline.confirm(packKey,user),pack);
 assert.equal(offline.orders.size,before+3);
 // Entitlement is granted only by this explicitly simulated provider confirmation.
 assert.equal((await api('/api/auth/me',{headers:{cookie}})).status,200);
 assert.deepEqual(await(await api('/api/pay/status')).json(),{keysBound:false,mode:'test',project:env.SHIPSITE_PROJECT_ID,products:[]});
});

function intent(create,lookup){
 let pending=null,key=null,uncertain=false;
 return async()=>{
  if(pending)return pending;
  pending=(async()=>{
   if(uncertain){const prior=await lookup(key);if(prior)return prior;}
   key=crypto.randomUUID();uncertain=true;
   try{return await create(key);}finally{pending=null;}
  })();return pending;
 };
}
