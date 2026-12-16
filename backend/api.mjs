// AI Contract Review — the site's own Worker API.
import { handlePayPlan, handlePayStatus, handleCheckout, handleWebhook, handlePayReturn, handlePortal } from "./pay.mjs";
import {
  googleSignInReady,
  handleGoogleStart,
  handleGoogleCallback,
  handleAuthMe,
  handleAuthLogout,
} from "./auth.mjs";
// Sign-in runs on this site's own Google client (GOOGLE_CLIENT_ID /
// GOOGLE_CLIENT_SECRET) when they are set, and answers an honest
// not-connected state while they are not — the header turns itself on as soon
// as the secrets land. The contact form stores in D1. No route ever stores
// contract text or review results.

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function tooMany() {
  return json(429, { ok: false, error: "rate_limited", detail: "Too many messages from this address. Try again later." });
}

async function handleContact(request, env) {
  if (request.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });
  let data;
  try {
    data = await request.json();
  } catch {
    return json(400, { ok: false, error: "bad_request", detail: "Expected a JSON body." });
  }
  const email = typeof data.email === "string" ? data.email.trim() : "";
  const message = typeof data.message === "string" ? data.message.trim() : "";
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { ok: false, error: "bad_email", detail: "Add a valid email so we can reply." });
  if (!message || message.length > 5000) return json(400, { ok: false, error: "bad_message", detail: "Write a message of up to 5000 characters." });
  if (!env.DB) return json(503, { ok: false, error: "storage_not_connected", detail: "The message could not be stored. Please try again later." });
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM shipsite_contact_messages WHERE created_at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-10 minutes')").first();
  if ((recent?.n ?? 0) >= 20) return tooMany();
  let path = "/contact/";
  try {
    const ref = new URL(request.headers.get("referer") ?? "");
    if (ref.origin === new URL(request.url).origin && ref.pathname.startsWith("/")) path = ref.pathname;
  } catch { /* no usable referer: keep /contact/ */ }
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const id = "msg_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const payload = JSON.stringify({ email, message });
  await env.DB.prepare("INSERT INTO shipsite_contact_messages (id, path, payload) VALUES (?1, ?2, ?3)")
    .bind(id, path, payload).run();
  return json(200, { ok: true, message: "Message received. We usually reply within two business days." });
}

/** Aggregate conversion counting: one row per event type per UTC day. */
async function recordEvents(request, env) {
  if (!env.DB) return new Response(null, { status: 204 });
  let body;
  try { body = await request.json(); } catch { return new Response(null, { status: 204 }); }
  const events = Array.isArray(body?.events) ? body.events.slice(0, 40) : (body?.name ? [body] : []);
  const day = new Date().toISOString().slice(0, 10);
  const counts = new Map();
  for (const event of events) {
    const name = typeof event?.name === "string" ? event.name.slice(0, 64) : "";
    if (!name || !/^[a-z0-9_]+$/.test(name)) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  for (const [type, n] of counts) {
    await env.DB.prepare(
      "INSERT INTO shipsite_events (type, day, n) VALUES (?1, ?2, ?3) ON CONFLICT (type, day) DO UPDATE SET n = n + ?3"
    ).bind(type, day, n).run();
  }
  return new Response(null, { status: 204 });
}

/** Real counts for the trust line: completed reviews in the last 7 days. */
async function handleStats(env) {
  if (!env.DB) return json(200, { reviewsLast7Days: 0 });
  const row = await env.DB.prepare(
    "SELECT COALESCE(SUM(n), 0) AS n FROM shipsite_events WHERE type = 'task_complete' AND day > strftime('%Y-%m-%d', 'now', '-7 days')"
  ).first();
  return json(200, { reviewsLast7Days: Number(row?.n ?? 0) });
}

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method.toUpperCase();

  // Sign in (Google) — this site's own client when its secrets are set.
  if (path === "/api/auth/config") {
    const ready = googleSignInReady(env);
    return json(200, { googleEnabled: ready, sign_in_ready: ready });
  }
  if (path === "/api/auth/google/start") return handleGoogleStart(request, env);
  if (path === "/api/auth/google/callback") return handleGoogleCallback(request, env);
  if (path === "/api/auth/me") return handleAuthMe(request, env);
  if (path === "/api/auth/logout") return handleAuthLogout(request, env);

  // Payments (Stripe) — backend/pay.mjs picks key and price ids by environment.
  if (path === "/api/pay/plan") return handlePayPlan(env);
  if (path === "/api/pay/status") return handlePayStatus(env);
  if (path === "/api/pay/checkout") return handleCheckout(request, env, url);
  if (path === "/api/pay/portal") return handlePortal(request, env);
  if (path === "/api/pay/webhook") return handleWebhook(request, env);
  if (path === "/api/pay/return") return handlePayReturn(url);

  // Deep reviews need sign-in and a paid entitlement; the review routes
  // answer auth_required rather than pretending.
  if (path === "/api/reviews" && method === "POST")
    return json(401, { ok: false, error: "auth_required", detail: "AI deep reviews need a signed-in paid plan. The offline reader needs neither." });
  const reviewId = path.match(/^\/api\/reviews\/([^/]+)$/);
  if (reviewId) return json(method === "GET" ? 401 : 405, { ok: false, error: "auth_required" });

  if (path === "/api/_site/contact") return handleContact(request, env);
  if (path === "/api/_site/events" && method === "POST") return recordEvents(request, env);
  if (path === "/api/_site/stats") return handleStats(env);

  return json(404, { ok: false, error: "not_found" });
}
