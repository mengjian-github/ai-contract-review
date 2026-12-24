import { base64url } from 'jose';
import { purchaserDigestOf } from './pay-fulfill.mjs';
const random = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
const digest = async value => base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
const hexDigest = async value =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
    .map(b => b.toString(16).padStart(2, '0')).join('');
const lifetime = 30 * 86400;
const cookie = (name, value, seconds) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;

// Sign-in (start, callback, config) is owned by the platform module mounted
// before the site's API dispatch (lib/shipsite-auth.mjs via worker.mjs). This
// handler only serves the site's own session routes against the standard
// shipsite_sessions table: new rows keyed by token_hash (hex SHA-256 of the
// cookie token), legacy rows by their old token digest.
export async function auth(request, env, path) {
  const url = new URL(request.url);
  const DB = env.DB;
  const headers = new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
  const json = (status, data) => Response.json(data, { status, headers });
  const fail = (status, error) => json(status, {ok:false,error});
  const read = name => (request.headers.get('Cookie') || '').split(/;\s*/).find(c => c.startsWith(name+'='))?.slice(name.length+1);
  const token = read('shipsite_session') || read('__Host-session');
  const hint = age => `shipsite_session_hint=${age ? '1' : ''}; Path=/; Secure; SameSite=Lax; Max-Age=${age}`;
  try {
    if (path === '/api/auth/logout') {
      if (request.method !== 'POST') return fail(405,'post_required');
      if (request.headers.get('Origin') !== url.origin) return fail(403,'invalid_origin');
      if (token && DB) {
        const [hex, legacy] = await Promise.all([hexDigest(token), digest(token)]);
        await DB.prepare('DELETE FROM shipsite_sessions WHERE token_hash=? OR token=?').bind(hex, legacy).run();
      }
      headers.append('Set-Cookie', cookie('shipsite_session', '', 0));
      headers.append('Set-Cookie', cookie('__Host-session', '', 0));
      headers.append('Set-Cookie', hint(0));
      if (request.headers.get('Accept')?.includes('text/html') && !request.headers.has('X-Requested-With')) {
        headers.set('Location', url.origin + '/');
        return new Response(null, {status:303, headers});
      }
      return json(200,{ok:true});
    }
    if (request.method !== 'GET') return fail(405,'get_required');
    if (path === '/api/auth/me' || path === '/api/auth/session') {
      const now = new Date().toISOString();
      let row = null;
      if (token && DB) {
        const [hex, legacy] = await Promise.all([hexDigest(token), digest(token)]);
        row = await DB.prepare(`SELECT s.user_sub, s.user_email, u.email AS u_email, u.name AS u_name,
          u.picture AS u_picture, u.google_sub AS u_google_sub
          FROM shipsite_sessions s LEFT JOIN shipsite_users u ON u.id = s.user_id
          WHERE (s.token_hash=? OR s.token=?) AND s.expires_at>?`).bind(hex, legacy, now).first();
      }
      if (!row) return json(401,{signedIn:false, user:null});
      const email = row.u_email ?? row.user_email;
      const user = { email, name: row.u_name ?? null, picture: row.u_picture ?? null };
      const subs = [row.user_sub, row.u_google_sub, email].filter(v => typeof v === 'string' && v);
      const digests = (await Promise.all(subs.map(v => purchaserDigestOf(v, null)))).filter(Boolean);
      const grant = digests.length ? await DB.prepare(
        `SELECT plan_id FROM shipsite_plan_grants
         WHERE purchaser_digest IN (${digests.map(() => '?').join(',')})
           AND status='active' AND (period_end IS NULL OR period_end>?)
         ORDER BY granted_at DESC LIMIT 1`).bind(...digests, now).first() : null;
      return json(200, { signedIn:true, user, plan: grant?.plan_id ?? 'free', subscription: Boolean(grant) });
    }
    if (path === '/api/auth/config' || path === '/api/auth/google/start' || path === '/api/auth/google/callback') {
      // Reached only when the platform sign-in module returned null (no
      // configured provider): never a dead link. Browsers are sent home,
      // clients get a JSON 409. A failed callback never creates a session.
      if (request.headers.get('Accept')?.includes('text/html') && !request.headers.has('X-Requested-With')) {
        headers.set('Location', url.origin + '/');
        return new Response(null, {status:303, headers});
      }
      return fail(409,'sign_in_unavailable');
    }
    return fail(404,'not_found');
  } catch {
    return fail(503,'authentication_unavailable');
  }
}
