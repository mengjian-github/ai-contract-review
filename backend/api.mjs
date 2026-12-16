// AI Contract Review — the site's own Worker API.
// Free-first launch: sign-in and payments are deferred (lib/site-config.json
// freeFirstLaunch), so their routes answer honest not-connected states while
// the local reader runs entirely in the browser. The contact form stores in
// D1. No route ever stores contract text or review results.

import { authConfig, authMe, authGoogleStart, authGoogleCallback, authLogout } from "./auth.mjs";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function tooMany() {
  return json(429, { ok: false, error: "rate_limited", detail: "Too many messages from this address. Try again later." });
}

// The plans this site sells once payments connect. Numbers mirror the
// approved pricing contract (content/pricing.json); /api/pay/plan is read by
// QA and the owner's revenue tooling.
const PLANS = {
  free: { tierId: "free", name: "Free", priceUsd: 0, period: "lifetime", deepReviews: 0 },
  plus: { tierId: "plus", name: "Plus", priceUsd: 12, introUsd: 1, period: "monthly", deepReviews: 10, reviewUnit: "billing month" },
  "plus-annual": { tierId: "plus-annual", name: "Plus, yearly", priceUsd: 120, period: "yearly", priceUsdPerMonth: 10, deepReviews: 10, reviewUnit: "billing month" },
  "single-review": { tierId: "single-review", name: "Single Review", priceUsd: 19, period: "one-time", deepReviews: 1, reviewUnit: "lifetime" },
};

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

  // Sign in (Google) — this site's own GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET,
  // its own same-origin callback, sessions in D1. When the client pair is not
  // on the Worker yet, the routes answer honestly (config false; start goes
  // home) instead of a placeholder error.
  if (path === "/api/auth/config") return authConfig(request, env);
  if (path === "/api/auth/me") return authMe(request, env);
  if (path === "/api/auth/google/start") return authGoogleStart(request, env);
  if (path === "/api/auth/google/callback") return authGoogleCallback(request, env);
  if (path === "/api/auth/logout") return authLogout(request, env);

  // Payments (Stripe) — not connected at this launch.
  if (path === "/api/pay/plan") return json(200, { project: env.SHIPSITE_PROJECT_ID ?? null, plans: Object.values(PLANS) });
  if (path === "/api/pay/status") return json(200, { keysBound: false, mode: "test", project: env.SHIPSITE_PROJECT_ID ?? null, products: [] });
  if (path === "/api/pay/checkout" || path === "/api/pay/portal")
    return json(503, { ok: false, error: "payment_not_connected", detail: "Paid plans are not on sale yet." });
  if (path === "/api/pay/webhook") return json(503, { ok: false, error: "payment_not_connected" });
  if (path === "/api/pay/return") return Response.redirect(new URL("/pricing/", url.origin).toString(), 302);

  // Deep reviews need sign-in and a paid entitlement; neither exists yet, so
  // every review route answers auth_required rather than pretending.
  if (path === "/api/reviews" && method === "POST")
    return json(401, { ok: false, error: "auth_required", detail: "AI deep reviews need a signed-in paid plan. The offline reader needs neither." });
  const reviewId = path.match(/^\/api\/reviews\/([^/]+)$/);
  if (reviewId) return json(method === "GET" ? 401 : 405, { ok: false, error: "auth_required" });

  if (path === "/api/_site/contact") return handleContact(request, env);

  // Site events (shipsite kit): each browser event lands in shipsite_events at
  // the moment it happens, in the contract shape. purchase, refund and
  // checkout_* events stay platform-side and are refused here.
  if (path === "/api/_site/events" && method === "POST") {
    let data;
    try {
      data = await request.json();
    } catch {
      return json(400, { ok: false, error: "bad_request", detail: "Expected a JSON body." });
    }
    const events = Array.isArray(data?.events) ? data.events : [data];
    if (!env.DB) return json(503, { ok: false, error: "storage_not_connected" });
    const stmt = env.DB.prepare("INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?1, ?2, ?3, ?4, ?5, ?6)");
    const occurredAt = new Date().toISOString();
    for (const event of events) {
      const name = typeof event?.name === "string" ? event.name : "";
      if (!name || name === "purchase" || name === "refund" || name.startsWith("checkout_")) {
        return json(400, { ok: false, error: "event_refused", detail: `Event name not accepted: ${name || "(empty)"}.` });
      }
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const id = "evs_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      const props = event.props === undefined ? null : JSON.stringify(event.props);
      const sid = typeof event.sid === "string" ? event.sid : null;
      const eventPath = typeof event.path === "string" ? event.path : null;
      await stmt.bind(id, name, eventPath, props, occurredAt, sid).run();
    }
    return new Response(null, { status: 204 });
  }

  return json(404, { ok: false, error: "not_found" });
}
