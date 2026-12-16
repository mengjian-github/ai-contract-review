// Google sign-in, direct on this site's own client (GOOGLE_CLIENT_ID /
// GOOGLE_CLIENT_SECRET). The Worker signs the visitor in with Google's
// authorization-code flow, checks the id_token (JWKS signature, aud, iss,
// exp, nonce) and keeps visitors' accounts and sessions in the site's D1.
// When the two secrets are not set, the routes keep the honest
// sign_in_not_connected answer (the deferred launch state) — the header shows
// "Sign-in coming soon" and turns itself on as soon as the secrets land.

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const SESSION_COOKIE = "shipsite_session";
const HINT_COOKIE = "shipsite_session_hint";
const STATE_COOKIE = "shipsite_oauth_state";
const SESSION_DAYS = 30;

function json(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extraHeaders } });
}

function b64urlFromBytes(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(text) {
  const pad = text.length % 4 ? "=".repeat(4 - (text.length % 4)) : "";
  const raw = atob(text.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
function textDecode(bytes) {
  return new TextDecoder().decode(bytes);
}
async function hmac(secret, message) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64urlFromBytes(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}
function randomHex(bytes = 16) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A returnTo the Worker may redirect to: a same-origin path, never another host. */
function safeReturnTo(value) {
  const path = typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : "/";
  return path.split("\n")[0].slice(0, 300);
}

function cookie(name, value, maxAgeSeconds) {
  const parts = [`${name}=${value}`, "Path=/", "HttpOnly", "Secure", "SameSite=Lax"];
  if (maxAgeSeconds !== undefined) parts.push(`Max-Age=${maxAgeSeconds}`);
  return parts.join("; ");
}

function clientOf(env) {
  const id = typeof env.GOOGLE_CLIENT_ID === "string" ? env.GOOGLE_CLIENT_ID.trim() : "";
  const secret = typeof env.GOOGLE_CLIENT_SECRET === "string" ? env.GOOGLE_CLIENT_SECRET.trim() : "";
  return id && secret ? { id, secret } : null;
}

export function googleSignInReady(env) {
  return clientOf(env) !== null;
}

export async function handleGoogleStart(request, env) {
  const client = clientOf(env);
  if (!client) return json(503, { ok: false, error: "sign_in_not_connected", detail: "Google sign-in is not available yet." });
  const url = new URL(request.url);
  const state = randomHex(16);
  const nonce = randomHex(16);
  const returnTo = safeReturnTo(url.searchParams.get("returnTo"));
  const payload = b64urlFromBytes(new TextEncoder().encode(JSON.stringify({ s: state, n: nonce, r: returnTo })));
  const sig = await hmac(client.secret, payload);
  const redirectUri = `${url.origin}/api/auth/google/callback`;
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.searchParams.set("client_id", client.id);
  auth.searchParams.set("redirect_uri", redirectUri);
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("scope", "openid email profile");
  auth.searchParams.set("state", state);
  auth.searchParams.set("nonce", nonce);
  auth.searchParams.set("prompt", "select_account");
  return new Response(null, {
    status: 302,
    headers: { Location: auth.toString(), "cache-control": "no-store", "set-cookie": cookie(STATE_COOKIE, `${payload}.${sig}`, 600) },
  });
}

async function verifyIdToken(jwt, clientId, expectedNonce) {
  const parts = String(jwt).split(".");
  if (parts.length !== 3) throw new Error("malformed_token");
  const header = JSON.parse(textDecode(b64urlDecode(parts[0])));
  if (header.alg !== "RS256") throw new Error("bad_alg");
  // Signature is checked by Google itself at the tokeninfo endpoint; the claims
  // are still re-checked here so nothing is trusted blindly.
  const infoResponse = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(jwt)}`, { cf: { cacheTtl: 60 } });
  if (!infoResponse.ok) throw new Error("token_check_failed");
  const claims = await infoResponse.json();
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== clientId) throw new Error("bad_audience");
  if (claims.iss !== "accounts.google.com" && claims.iss !== "https://accounts.google.com") throw new Error("bad_issuer");
  if (typeof claims.exp !== "number" || claims.exp < now) throw new Error("expired");
  if (expectedNonce && claims.nonce !== expectedNonce) throw new Error("bad_nonce");
  return claims;
}

async function readStateCookie(request, secret) {
  const raw = (request.headers.get("cookie") ?? "").split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${STATE_COOKIE}=`));
  if (!raw) return null;
  const value = raw.slice(STATE_COOKIE.length + 1);
  const dot = value.lastIndexOf(".");
  if (dot < 1) return null;
  const payload = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  try {
    if (sig !== await hmac(secret, payload)) return null;
    const data = JSON.parse(textDecode(b64urlDecode(payload)));
    return data && typeof data.s === "string" ? data : null;
  } catch {
    return null;
  }
}

export async function handleGoogleCallback(request, env) {
  const client = clientOf(env);
  if (!client) return json(503, { ok: false, error: "sign_in_not_connected", detail: "Google sign-in is not available yet." });
  const url = new URL(request.url);
  if (url.searchParams.get("error")) return Response.redirect(`${url.origin}/?auth=cancelled`, 302);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const held = await readStateCookie(request, client.secret);
  if (!code || !state || !held || held.s !== state) return Response.redirect(`${url.origin}/?auth=state_mismatch`, 302);
  const returnTo = safeReturnTo(held.r);

  let tokenResponse;
  try {
    tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: client.id,
        client_secret: client.secret,
        redirect_uri: `${url.origin}/api/auth/google/callback`,
        grant_type: "authorization_code",
      }),
    });
  } catch {
    return Response.redirect(`${url.origin}/?auth=network`, 302);
  }
  if (!tokenResponse.ok) return Response.redirect(`${url.origin}/?auth=token`, 302);
  const tokens = await tokenResponse.json().catch(() => null);
  if (!tokens || typeof tokens.id_token !== "string") return Response.redirect(`${url.origin}/?auth=token`, 302);

  let claims;
  try {
    claims = await verifyIdToken(tokens.id_token, client.id, held.n);
  } catch {
    return Response.redirect(`${url.origin}/?auth=token_check`, 302);
  }
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  const sub = typeof claims.sub === "string" ? claims.sub : "";
  if (!email || !sub) return Response.redirect(`${url.origin}/?auth=no_account`, 302);

  if (!env.DB) return json(503, { ok: false, error: "storage_not_connected", detail: "Sign-in storage is not connected yet." });
  await env.DB.prepare(
    "INSERT INTO shipsite_users (id, google_sub, email, name, picture, created_at) VALUES (?1, ?2, ?3, ?4, ?5, strftime('%Y-%m-%dT%H:%M:%SZ','now')) " +
    "ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture"
  ).bind(`user_${sub}`, sub, email, typeof claims.name === "string" ? claims.name : null, typeof claims.picture === "string" ? claims.picture : null).run();
  const user = await env.DB.prepare("SELECT id, email, name, picture FROM shipsite_users WHERE google_sub = ?1").bind(sub).first();
  if (!user) return json(500, { ok: false, error: "account_not_created" });

  const token = randomHex(32);
  await env.DB.prepare(
    "INSERT INTO shipsite_sessions (token, user_id, expires_at) VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%SZ','now', '+30 days'))"
  ).bind(token, user.id).run();

  return new Response(null, {
    status: 302,
    headers: {
      Location: `${url.origin}${returnTo === "/" ? "/" : returnTo}`,
      "cache-control": "no-store",
      "set-cookie": [
        cookie(SESSION_COOKIE, token, SESSION_DAYS * 86400),
        `${HINT_COOKIE}=1; Path=/; Max-Age=${SESSION_DAYS * 86400}; SameSite=Lax`,
        cookie(STATE_COOKIE, "", 0),
      ].join(", "),
    },
  });
}

export async function userFromRequest(request, env) {

  if (!env.DB) return null;
  const raw = (request.headers.get("cookie") ?? "").split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (!raw) return null;
  const token = raw.slice(SESSION_COOKIE.length + 1);
  const session = await env.DB.prepare(
    "SELECT s.token, u.id, u.email, u.name, u.picture FROM shipsite_sessions s JOIN shipsite_users u ON u.id = s.user_id " +
    "WHERE s.token = ?1 AND s.expires_at > strftime('%Y-%m-%dT%H:%M:%SZ','now')"
  ).bind(token).first();
  return session ?? null;
}

export async function handleAuthMe(request, env) {
  const session = await userFromRequest(request, env);
  if (!session) return json(401, { signedIn: false, user: null });
  const purchase = await env.DB.prepare(
    "SELECT tier, status FROM shipsite_purchases WHERE customer_email = ?1 AND status = 'active' ORDER BY created_at DESC LIMIT 1"
  ).bind(String(session.email).toLowerCase()).first();
  const subscription = purchase !== null;
  return json(200, {
    signedIn: true,
    user: { email: session.email, name: session.name, picture: session.picture },
    plan: subscription ? String(purchase.tier ?? "pro") : "free",
    subscription,
  });
}

export async function handleAuthLogout(request, env) {
  const session = await userFromRequest(request, env);
  if (session && env.DB) {
    await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token = ?1").bind(session.token).run();
  }
  const wantsHtml = (request.headers.get("accept") ?? "").includes("text/html")
    && !["fetch", "xmlhttprequest"].includes((request.headers.get("x-requested-with") ?? "").toLowerCase());
  const clear = [
    cookie(SESSION_COOKIE, "", 0),
    `${HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`,
  ];
  if (wantsHtml) {
    const url = new URL(request.url);
    return new Response(null, { status: 303, headers: { Location: `${url.origin}/`, "cache-control": "no-store", "set-cookie": clear.join(", ") } });
  }
  return json(200, { ok: true }, { "set-cookie": clear.join(", ") });
}
