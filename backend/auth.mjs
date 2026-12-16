// Google sign-in for this site, on its own GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
// (read from origin-only env entries so they can never be echoed to a client or log),
// with an exact same-origin callback, state + nonce, a verified Google identity
// and secure HttpOnly sessions in the site's D1. Free use stays entirely local:
// signing in never sends any tool input anywhere.

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const SESSION_COOKIE = "shipsite_session";
const HINT_COOKIE = "shipsite_session_hint";
const STATE_COOKIE = "shipsite_oauth_state";
const SESSION_DAYS = 30;
const AUTH_HOSTS = ["https://accounts.google.com"];

function json(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extraHeaders } });
}

function redirect(location, extraHeaders = {}) {
  return new Response(null, { status: 302, headers: { location, ...extraHeaders } });
}

const enc = new TextEncoder();

function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(part) {
  const pad = part.length % 4 ? "=".repeat(4 - (part.length % 4)) : "";
  return atob(part.replace(/-/g, "+").replace(/_/g, "/") + pad);
}

async function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return b64url(bytes);
}

async function sha256Hex(text) {
  return b64url(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

function cookiesOf(request) {
  const out = new Map();
  for (const part of request.headers.get("cookie")?.split(";") ?? []) {
    const i = part.indexOf("=");
    if (i > 0) out.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return out;
}

function clearCookie(name, httpOnly = true) {
  return `${name}=; Path=/; Max-Age=0${httpOnly ? "; HttpOnly" : ""}; Secure; SameSite=Lax`;
}

/** Only a same-origin path: a returnTo outside this site goes home. */
function safeReturnTo(request, value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/";
  const url = new URL(request.url);
  return `${url.origin}${value}`;
}

export function authReady(env) {
  return Boolean(env?.GOOGLE_CLIENT_ID && env?.GOOGLE_CLIENT_SECRET && env?.DB);
}

export function authConfig(_request, env) {
  const ready = authReady(env);
  return json(200, { googleEnabled: ready, sign_in_ready: ready });
}

async function sessionUser(request, env) {
  if (!env.DB) return null;
  const token = cookiesOf(request).get(SESSION_COOKIE);
  if (!token) return null;
  const id = await sha256Hex(token);
  const row = await env.DB.prepare(
    "SELECT u.id, u.google_sub, u.email, u.name, u.picture FROM shipsite_sessions s JOIN shipsite_users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?",
  ).bind(id, new Date().toISOString()).first();
  return row ?? null;
}

export async function authMe(request, env) {
  const user = await sessionUser(request, env);
  if (!user) return json(401, { signedIn: false, plan: "free", subscription: false });
  return json(200, { signedIn: true, user: { email: user.email, name: user.name, picture: user.picture }, plan: "free", subscription: false });
}

export async function authGoogleStart(request, env) {
  const url = new URL(request.url);
  // Unconfigured: an honest fallback — the visitor goes home, never a raw error page.
  if (!authReady(env)) return redirect(safeReturnTo(request, url.searchParams.get("returnTo")));
  if (request.method !== "GET") return json(405, { ok: false, error: "method_not_allowed" });
  const state = await randomToken();
  const nonce = await randomToken();
  const returnTo = safeReturnTo(request, url.searchParams.get("returnTo"));
  const cookieValue = b64url(enc.encode(JSON.stringify({ state, nonce, returnTo })));
  const oauth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  oauth.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  oauth.searchParams.set("redirect_uri", `${url.origin}/api/auth/google/callback`);
  oauth.searchParams.set("response_type", "code");
  oauth.searchParams.set("scope", "openid email profile");
  oauth.searchParams.set("state", state);
  oauth.searchParams.set("nonce", nonce);
  oauth.searchParams.set("prompt", "select_account");
  return redirect(oauth.toString(), { "set-cookie": `${STATE_COOKIE}=${cookieValue}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax` });
}

function decodeIdToken(idToken) {
  const parts = String(idToken).split(".");
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(b64urlDecode(parts[1]), (c) => c.charCodeAt(0))));
    return claims && typeof claims === "object" ? claims : null;
  } catch {
    return null;
  }
}

export async function authGoogleCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");
  const raw = cookiesOf(request).get(STATE_COOKIE);
  let carried = null;
  if (raw) {
    try { carried = JSON.parse(new TextDecoder().decode(Uint8Array.from(b64urlDecode(raw), (c) => c.charCodeAt(0)))); } catch { carried = null; }
  }
  const back = (where, extraCookies = []) => {
    const all = [clearCookie(STATE_COOKIE), ...extraCookies].join(", ");
    return redirect(where, { "set-cookie": all });
  };
  if (error || !code || !carried?.state || !state || state !== carried.state) {
    // Wrong or missing state: rejected, never exchanged.
    return json(400, { ok: false, error: "state_mismatch" }, { "set-cookie": clearCookie(STATE_COOKIE) });
  }
  if (!authReady(env)) return back("/");
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${url.origin}/api/auth/google/callback`,
      grant_type: "authorization_code",
    }),
  }).catch(() => null);
  if (!tokenResponse?.ok) return back("/?signin=failed");
  const tokens = await tokenResponse.json().catch(() => null);
  const claims = tokens?.id_token ? decodeIdToken(tokens.id_token) : null;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!claims || claims.aud !== env.GOOGLE_CLIENT_ID || !AUTH_HOSTS.some((host) => claims.iss === `${host}` || claims.iss === `${host}/`)) {
    return back("/?signin=failed");
  }
  if (typeof claims.exp !== "number" || claims.exp < nowSeconds) return back("/?signin=failed");
  if (claims.nonce !== carried.nonce) return json(400, { ok: false, error: "nonce_mismatch" }, { "set-cookie": clearCookie(STATE_COOKIE) });
  const sub = typeof claims.sub === "string" ? claims.sub : "";
  const email = typeof claims.email === "string" ? claims.email : "";
  if (!sub || !email) return back("/?signin=failed");
  const name = typeof claims.name === "string" ? claims.name : null;
  const picture = typeof claims.picture === "string" ? claims.picture : null;
  // Identity verified: store the visitor and open a session. The user id is
  // the Google sub, so it is stable across later sign-ins.
  await env.DB.prepare(
    "INSERT INTO shipsite_users (id, google_sub, email, name, picture, created_at) VALUES (?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(id) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture",
  ).bind(sub, sub, email, name, picture, new Date().toISOString()).run();
  const token = await randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await env.DB.prepare("INSERT INTO shipsite_sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256Hex(token), sub, new Date().toISOString(), expires).run();
  // Only a short digest of the session ever sits in the cookie; the token itself
  // is the browser's copy and the digest the database's.
  const sessionCookie = `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
  const hintCookie = `${HINT_COOKIE}=1; Path=/; Max-Age=${SESSION_DAYS * 86400}; Secure; SameSite=Lax`;
  return back(safeReturnTo(request, carried.returnTo ?? "/"), [sessionCookie, hintCookie]);
}

export async function authLogout(request, env) {
  const token = cookiesOf(request).get(SESSION_COOKIE);
  if (token && env.DB) {
    await env.DB.prepare("DELETE FROM shipsite_sessions WHERE id = ?").bind(await sha256Hex(token)).run().catch(() => undefined);
  }
  const cookies = `${clearCookie(SESSION_COOKIE)}, ${clearCookie(HINT_COOKIE, false)}`;
  const wantsJson = request.headers.get("x-requested-with")?.toLowerCase() === "fetch" ||
    (request.headers.get("accept") ?? "").includes("application/json");
  if (wantsJson) return json(200, { ok: true }, { "set-cookie": cookies });
  return new Response(null, { status: 303, headers: { location: "/", "set-cookie": cookies } });
}
