// Offline fixtures for the sign-in and session routes (no network, no broker).
// lib/shipsite-auth.mjs owns the Google flow when the platform bridge is
// bound; without a provider it returns null and the site's own routes answer:
//   - /api/auth/google/* and /api/auth/config are never a dead link
//     (303 home for a browser, JSON 409 for a client), and a failed callback
//     never creates a session row;
//   - /api/auth/me and /api/auth/logout read the standard shipsite_sessions
//     table (token_hash = lower-case hex SHA-256 of the cookie token).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.mjs';

const origin = 'https://aicontractreview.net';
const db = new DatabaseSync(':memory:');
for (const f of ['0005_google_flows.sql','0008_plan_grants.sql','0009_shipsite_sessions_hash.sql'])
  db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
const env = {NEXT_PUBLIC_SITE_URL:origin,SHIPSITE_ENVIRONMENT:'production',
  SHIPSITE_PROJECT_ID:'prj_test',
  DB:{prepare(sql){const st=db.prepare(sql);return {
    bind:(...a)=>({
      run:()=>{st.run(...a);return {success:true}},
      first:()=>st.get(...a) ?? null,
      all:()=>({results:st.all(...a)})})}},
    batch:q=>q.map(x=>x.run())},
  ASSETS:{fetch:()=>Response.json({})}};
const call = (path,{cookie='',method='GET',browser=false}={}) =>
  worker.fetch(new Request(origin+path,{method,headers:{
    ...(cookie?{cookie}:{}) , origin,
    ...(browser?{accept:'text/html'}:{'x-requested-with':'fetch'})}}),env,{});
const hex = async v => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))).map(b=>b.toString(16).padStart(2,'0')).join('');

test('without a configured provider, sign-in is unavailable, never a dead link or a session',async()=>{
  const rows=()=>db.prepare('select count(*) n from shipsite_sessions').get().n;
  const browser=await call('/api/auth/google/start?returnTo=/',{browser:true});
  assert.equal(browser.status,303);
  assert.equal(browser.headers.get('location'),origin+'/');
  const client=await call('/api/auth/google/start?returnTo=/');
  assert.equal(client.status,409);
  assert.equal((await client.json()).error,'sign_in_unavailable');
  for(const path of ['/api/auth/google/callback?code=abc&state=x','/api/auth/config']) {
    const r=await call(path);
    assert.ok([303,409].includes(r.status),path);
    const b=await call(path,{browser:true});
    assert.equal(b.status,303);
  }
  assert.equal(rows(),0,'a failed or refused callback must not create a session');
});

test('a standard session row answers /api/auth/me and /api/auth/logout clears it',async()=>{
  const token='offline-session-token';
  await db.prepare(`insert into shipsite_sessions (id,token_hash,user_sub,user_email,expires_at)
    values (?,?,?,?,?)`).run('sess-1',await hex(token),'sub-123','visitor@example.org',
    new Date(Date.now()+86400e3).toISOString());
  const me=await call('/api/auth/me',{cookie:'shipsite_session='+token});
  assert.equal(me.status,200);
  const body=await me.json();
  assert.equal(body.signedIn,true);
  assert.equal(body.user.email,'visitor@example.org');
  assert.equal(body.plan,'free');
  assert.equal(body.subscription,false);
  // an expired row is signed out
  await db.prepare("update shipsite_sessions set expires_at=? where id='sess-1'")
    .run(new Date(Date.now()-1000).toISOString());
  const stale=await call('/api/auth/me',{cookie:'shipsite_session='+token});
  assert.equal(stale.status,401);
  assert.equal((await stale.json()).signedIn,false);
  // logout revokes the row and clears the cookies
  await db.prepare("update shipsite_sessions set expires_at=? where id='sess-1'")
    .run(new Date(Date.now()+86400e3).toISOString());
  const out=await call('/api/auth/logout',{cookie:'shipsite_session='+token,method:'POST'});
  assert.equal(out.status,200);
  assert.ok((await out.json()).ok);
  const names=out.headers.getSetCookie().map(c=>c.split('=')[0]);
  assert.ok(names.includes('shipsite_session')&&names.includes('shipsite_session_hint'));
  assert.equal(db.prepare('select count(*) n from shipsite_sessions').get().n,0);
  const gone=await call('/api/auth/me',{cookie:'shipsite_session='+token});
  assert.equal(gone.status,401);
});

test('a browser logout goes home with a 303 and clears the cookies',async()=>{
  const token='offline-browser-token';
  await db.prepare(`insert into shipsite_sessions (id,token_hash,user_sub,user_email,expires_at)
    values (?,?,?,?,?)`).run('sess-2',await hex(token),'sub-123','visitor@example.org',
    new Date(Date.now()+86400e3).toISOString());
  const out=await call('/api/auth/logout',{cookie:'shipsite_session='+token,method:'POST',browser:true});
  assert.equal(out.status,303);
  assert.equal(out.headers.get('location'),origin+'/');
  assert.equal(db.prepare('select count(*) n from shipsite_sessions').get().n,0);
});
