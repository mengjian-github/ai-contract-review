// AI Contract Review — the site's own Worker API.
import { handlePayPlan, handlePayStatus, handleCheckout, handleWebhook, handlePayReturn } from "./pay.mjs";
// Free-first launch: sign-in and payments are deferred (lib/site-config.json
// freeFirstLaunch), so their routes answer honest not-connected states while
// the local reader runs entirely in the browser. The contact form stores in
// D1. No route ever stores contract text or review results.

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

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method.toUpperCase();

  // Sign in (Google) — deferred at this launch; the header renders no
  // sign-in control until it connects.
  if (path === "/api/auth/config") return json(200, { googleEnabled: false, deferred: ["google_sign_in"] });
  if (path === "/api/auth/google/start" || path === "/api/auth/google/callback")
    return json(503, { ok: false, error: "sign_in_not_connected", detail: "Google sign-in is not available yet." });
  if (path === "/api/auth/me") return json(200, { user: null });
  if (path === "/api/auth/logout") return json(200, { ok: true });

  // Payments (Stripe) — backend/pay.mjs picks key and price ids by environment.
  if (path === "/api/pay/plan") return handlePayPlan(env);
  if (path === "/api/pay/status") return handlePayStatus(env);
  if (path === "/api/pay/checkout") return handleCheckout(request, env, url);
  if (path === "/api/pay/portal")
    return json(503, { ok: false, error: "payment_not_connected", detail: "No billing portal yet. Manage your subscription from Stripe." });
  if (path === "/api/pay/webhook") return handleWebhook(request, env);
  if (path === "/api/pay/return") return handlePayReturn(url);

  // Deep reviews need sign-in and a paid entitlement; neither exists yet, so
  // every review route answers auth_required rather than pretending.
  if (path === "/api/reviews" && method === "POST")
    return json(401, { ok: false, error: "auth_required", detail: "AI deep reviews need a signed-in paid plan. The offline reader needs neither." });
  const reviewId = path.match(/^\/api\/reviews\/([^/]+)$/);
  if (reviewId) return json(method === "GET" ? 401 : 405, { ok: false, error: "auth_required" });

  if (path === "/api/_site/contact") return handleContact(request, env);

  // Site events (shipsite kit): accept-and-drop in aggregate mode. Nothing is
  // stored and no identifier is retained; the response only acknowledges.
  if (path === "/api/_site/events" && method === "POST") {
    try { await request.json(); } catch { /* a malformed event is dropped */ }
    return new Response(null, { status: 204 });
  }

  return json(404, { ok: false, error: "not_found" });
}
