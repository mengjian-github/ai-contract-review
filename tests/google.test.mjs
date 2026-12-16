import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.mjs';

const origin = 'https://aicontractreview.net';
const callback = origin + '/api/auth/google/callback';
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../migrations/0005_google_flows.sql',import.meta.url),'utf8'));
const env = {NEXT_PUBLIC_SITE_URL:origin,SHIPSITE_ENVIRONMENT:'production', GOOGLE_CLIENT_ID:'offline',GOOGLE_CLIENT_SECRET:'offline',
  DB:{prepare(sql){return {bind(...args){const stmt=db.prepare(sql);return {run:()=>stmt.run(...args),first:()=>stmt.get(...args)}}}},batch:queries=>queries.map(q=>q.run())},
  ASSETS:{fetch:()=>Response.json({})}};
const call = (path,cookie='',method='GET') => worker.fetch(new Request(origin+'/api/auth/'+path,{method,headers:{cookie,origin}}),env,{});
const cookies = r => r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');

test('Google start, state and PKCE, verified subject, persistent session and logout',async t=>{
  let claims, challenge, exchanges=0;
  // Google's tokeninfo endpoint (approved oauth2.googleapis.com) verifies the ID token's
  // signature and expiry, then returns the claims; the Worker enforces iss/aud/nonce/email.
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const u=String(url);
    if(u.startsWith('https://oauth2.googleapis.com/tokeninfo')) {
      const now=Math.floor(Date.now()/1000);
      return Response.json({...claims, email_verified:String(claims.email_verified), iat:String(now), exp:String(now+300)});
    }
    assert.equal(u,'https://oauth2.googleapis.com/token');
    exchanges++;
    assert.equal(options.body.get('redirect_uri'),callback);
    assert.equal(Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(options.body.get('code_verifier')))).toString('base64url'),challenge);
    return Response.json({id_token:'offline.id.token'});
  });
  async function begin(overrides={}) {
    const start=await call('google/start?returnTo=//other.example');
    assert.equal(start.status,302);
    const location=new URL(start.headers.get('location'));
    assert.equal(location.origin,'https://accounts.google.com');
    const q=location.searchParams;
    assert.equal(q.get('redirect_uri'),callback);
    assert.equal(q.get('code_challenge_method'),'S256');
    challenge=q.get('code_challenge');
    assert.match(challenge,/^[A-Za-z0-9_-]{43}$/);
    claims={iss:'https://accounts.google.com',aud:'offline',sub:'123',email:'visitor@example.org',email_verified:true,nonce:q.get('nonce'),...overrides};
    return (state=q.get('state'))=>call('google/callback?code=abc&state='+state,cookies(start));
  }
  assert.equal((await (await begin())('wrong')).status,400);
  assert.equal(exchanges,0);
  for(const changes of [{iss:'other'},{aud:'other'},{email_verified:false},{nonce:'wrong'},{sub:''}]) {
    assert.equal((await (await begin(changes))()).status,401);
  }
  assert.equal(db.prepare('select count(*) n from shipsite_users').get().n,0);
  const finish=await begin();
  const result=await finish();
  assert.equal(result.status,302);
  assert.equal(result.headers.get('Location'),origin+'/');
  assert.equal((await finish()).status,400);
  const cookie=cookies(result);
  for(const flag of ['Secure','HttpOnly','SameSite=Lax','Max-Age=2592000']) assert.ok(result.headers.get('set-cookie').includes(flag));
  assert.equal((await (await call('me',cookie)).json()).user.email,claims.email);
  assert.equal((await call('logout',cookie,'POST')).status,200);
  assert.equal((await (await call('me',cookie)).json()).user,null);
});
