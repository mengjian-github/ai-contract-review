import { auth } from './google.mjs';
import { keysBound, mode, products, startCheckout, handleWebhook, verifyReturn } from './pay.mjs';
// The local reader stays anonymous. No contract text is stored.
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
export const PLANS = {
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

// A row's props.site_version_id must be a validated `ver_…` token the site
// actually rendered — the exact shape the browser-side kit enforces
// (lib/shipsite-events.ts). It is only ever taken from the server's own
// environment: a browser that posts its own claim is never trusted (the
// kit's `site_version_id` is overwritten here). If the environment does not
// carry one, the property is omitted — the count still counts, without a
// version claim (no placeholder, no empty token).
const EVENT_VERSION_RE = /^ver_[a-zA-Z0-9_.-]{1,124}$/;
function serverEventVersion(env) {
  const raw = typeof env?.SHIPSITE_EVENT_VERSION === "string" ? env.SHIPSITE_EVENT_VERSION.trim() : "";
  return EVENT_VERSION_RE.test(raw) ? raw : null;
}

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method.toUpperCase();

  if (path.startsWith("/api/auth/")) return auth(request, env, path);

  // Payments (Stripe): the key bound in this environment decides the mode,
// never the environment itself (owner-accounts.md).
if (path === "/api/pay/plan") {
    const { priceIds } = await import("./pay.mjs");
    // The site's tiers are the fact (content/pricing.json via PLANS); the
    // hosted price ids the checkout can actually charge ride along per tier.
    const ids = priceIds(env);
    const plans = Object.entries(PLANS).map(([tierId, row]) => ({ ...row, priceId: ids[tierId] ?? null }));
    return json(200, { project: env.SHIPSITE_PROJECT_ID ?? null, plans, catalog: ids });
  }
  if (path === "/api/pay/status")
    return json(200, { keysBound: keysBound(env), mode: mode(env), project: env.SHIPSITE_PROJECT_ID ?? null, products: products(env) });
  if (path === "/api/pay/checkout" && method === "GET") return startCheckout(env, request, url);
  if (path === "/api/pay/webhook") return handleWebhook(env, request);
  if (path === "/api/pay/return") return verifyReturn(env, url);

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
      const bytes = crypto.getRandomValues(new Uint8Array(8));
      const id = "evt_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      // The version claim on a stored row is the server's own, never the
      // browser's: props.site_version_id is overwritten with the validated
      // env.SHIPSITE_EVENT_VERSION, or removed when the environment carries
      // none (no placeholder, no empty token). Everything else the visitor
      // sent stays as posted, and no vendor path exists here.
      let stored = event.props;
      if (stored && typeof stored === "object" && !Array.isArray(stored)) {
        stored = { ...stored };
        const serverVersion = serverEventVersion(env);
        if (serverVersion) stored.site_version_id = serverVersion;
        else delete stored.site_version_id;
      }
      const props = stored === undefined ? null : JSON.stringify(stored ?? null);
      const sid = typeof event.sid === "string" ? event.sid : null;
      const eventPath = typeof event.path === "string" ? event.path : null;
      await stmt.bind(id, name, eventPath, props, occurredAt, sid).run();
    }
    return new Response(null, { status: 204 });
  }

  return json(404, { ok: false, error: "not_found" });
}

/** One answer to a thrown handler: a JSON status, never a raw 500. A refusal keeps the status it named; an upstream call that failed reports its status with a stable code. */
export async function handleApiSafely(request, env) {
  try {
    return await handleApi(request, env);
  } catch (err) {
    const status = Number(err && err.upstreamStatus);
    if (Number.isInteger(status) && status >= 400 && status < 600) {
      const code = String((err && err.code) || "upstream_error");
      return json(status, { ok: false, error: code, upstream_status: status });
    }
    return json(500, { ok: false, error: "handler_error" });
  }
}
