import { base64url } from 'jose';
const random = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
const digest = async value => base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
const flow = '__Host-google', session = '__Host-session';
const lifetime = 30 * 86400;
const cookie = (name, value, seconds) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;

function safePage(path) {
  return /^\/(?:[a-z0-9-]+\/)*$/.test(path) && !path.startsWith('/api/') ? path : '/';
}

export async function auth(request, env, path) {
  const url = new URL(request.url);
  // The public config route must answer even where the site URL is not set (a smoke
  // environment): an unset or malformed value leaves sign-in switched off, not a 500.
  let origin = '';
  try { origin = new URL(env.NEXT_PUBLIC_SITE_URL).origin; } catch { origin = ''; }
  const redirect_uri = origin + '/api/auth/google/callback';
  const { GOOGLE_CLIENT_ID: client_id, GOOGLE_CLIENT_SECRET: client_secret, DB } = env;
  const ready = Boolean(client_id && client_secret && DB && origin.startsWith('https://'));
  const headers = new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
  const json = (status, data) => Response.json(data, { status, headers });
  const fail = (status, error) => json(status, {ok:false,error});
  const redirect = location => {
    headers.set('Location', location);
    return new Response(null, {status:302,headers});
  };
  const read = name => (request.headers.get('Cookie') || '').split(/;\s*/).find(c => c.startsWith(name+'='))?.slice(name.length+1);
  const token = read(session);
  const hint = age => `shipsite_session_hint=${age ? '1' : ''}; Path=/; Secure; SameSite=Lax; Max-Age=${age}`;
  try {
    if (path === '/api/auth/logout') {
      if (request.method !== 'POST') return fail(405,'post_required');
      if (request.headers.get('Origin') !== url.origin) return fail(403,'invalid_origin');
      if (token) await DB.prepare('DELETE FROM shipsite_sessions WHERE token=?').bind(await digest(token)).run();
      headers.append('Set-Cookie',cookie(session,'',0));
      headers.append('Set-Cookie',hint(0));
      if (request.headers.get('Accept')?.includes('text/html') && !request.headers.has('X-Requested-With')) {
        headers.set('Location', origin + '/');
        return new Response(null, {status:303,headers});
      }
      return json(200,{ok:true});
    }
    if (request.method !== 'GET') return fail(405,'get_required');
    if (path === '/api/auth/config') return json(200,{googleEnabled:ready,sign_in_ready:ready});
    if (path === '/api/auth/me' || path === '/api/auth/session') {
      const user = token ? await DB.prepare(`SELECT u.id,u.email,u.name,u.picture FROM shipsite_users u
        JOIN shipsite_sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires_at>?`)
        .bind(await digest(token),new Date().toISOString()).first() : null;
      return user ? json(200,{signedIn:true,user,plan:'free',subscription:false}) : json(401,{signedIn:false,user:null});
    }
    if (!ready) return fail(503,'sign_in_not_connected');
    const params = url.searchParams;
    if (path === '/api/auth/google/start') {
      if (url.origin !== origin) return redirect(origin + path);
      const state = random(), secret = random(), verifier = random(), nonce = random();
      const now = Date.now();
      await DB.batch([
        DB.prepare('DELETE FROM google_flows WHERE expires<=?').bind(now),
        DB.prepare('DELETE FROM shipsite_sessions WHERE expires_at<=?').bind(new Date(now).toISOString()),
        DB.prepare('INSERT INTO google_flows (id,verifier,nonce,page,expires) VALUES (?,?,?,?,?)')
          .bind(await digest(secret+state),verifier,nonce,safePage(params.get('returnTo')),now+600000)
      ]);
      headers.append('Set-Cookie',cookie(flow,secret,600));
      return redirect('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        client_id,redirect_uri,response_type:'code',scope:'openid email profile',state,nonce,
        code_challenge:await digest(verifier),code_challenge_method:'S256'
      }));
    }
    if (path !== '/api/auth/google/callback') return fail(404,'not_found');
    headers.append('Set-Cookie',cookie(flow,'',0));
    const secret = read(flow), state = params.get('state'), code = params.get('code');
    if (!secret || !state || url.origin !== origin) return fail(400,'invalid_state');
    const attempt = await DB.prepare('DELETE FROM google_flows WHERE id=? AND expires>? RETURNING verifier,nonce,page')
      .bind(await digest(secret+state),Date.now()).first();
    if (!attempt) return fail(400,'invalid_state');
    if (!code || params.has('error')) return fail(400,'authorization_failed');
    const response = await fetch('https://oauth2.googleapis.com/token',{
      method:'POST',redirect:'manual',body:new URLSearchParams({client_id,client_secret,code,redirect_uri,
        grant_type:'authorization_code',code_verifier:attempt.verifier}),signal:AbortSignal.timeout(10000)
    });
    if (!response.ok) return fail(401,'authorization_failed');
    const {id_token} = await response.json();
    if (typeof id_token !== 'string' || !id_token) return fail(401,'invalid_identity');
    // Google verifies the ID token's signature and expiry on its own approved endpoint
    // (oauth2.googleapis.com/tokeninfo) and returns the claims; the issuer, audience, nonce,
    // verified email and freshness are then enforced here. Only approved hosts are called.
    const info = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(id_token),
      {redirect:'manual',signal:AbortSignal.timeout(10000)});
    if (!info.ok) return fail(401,'invalid_identity');
    const p = await info.json().catch(() => null);
    const issuedAt = Number(p?.iat), expires = Number(p?.exp), nowMs = Date.now();
    if (!p || (p.iss !== 'accounts.google.com' && p.iss !== 'https://accounts.google.com') ||
        p.aud !== client_id || (p.azp !== undefined && p.azp !== client_id) || p.nonce !== attempt.nonce ||
        typeof p.sub !== 'string' || !p.sub.trim() ||
        !(p.email_verified === true || p.email_verified === 'true') ||
        typeof p.email !== 'string' || !/^\S+@\S+$/.test(p.email) ||
        !Number.isFinite(issuedAt) || issuedAt * 1000 > nowMs + 30000 || nowMs - issuedAt * 1000 > 600000 ||
        !Number.isFinite(expires) || expires * 1000 < nowMs)
      return fail(401,'invalid_identity');
    const now = new Date().toISOString();
    const user = await DB.prepare(`INSERT INTO shipsite_users(id,google_sub,email,name,created_at) VALUES(?,?,?,?,?)
      ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email,name=excluded.name RETURNING id`)
      .bind(crypto.randomUUID(),p.sub,p.email,typeof p.name === 'string' ? p.name : null,now).first();
    const next = random();
    if (token) await DB.prepare('DELETE FROM shipsite_sessions WHERE token=?').bind(await digest(token)).run();
    await DB.prepare('INSERT INTO shipsite_sessions(token,user_id,expires_at,created_at) VALUES(?,?,?,?)')
      .bind(await digest(next),user.id,new Date(Date.now()+lifetime*1000).toISOString(),now).run();
    headers.append('Set-Cookie',cookie(session,next,lifetime));
    headers.append('Set-Cookie',hint(lifetime));
    return redirect(origin + safePage(attempt.page));
  } catch {
    return fail(503,'authentication_unavailable');
  }
}
