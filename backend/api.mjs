import { auth } from './google.mjs';
import { handleRelay, fulfillStripeEvent } from './pay-relay.mjs';
import { payStatus, handleCheckout, handleReturn, handleRestore, verifiedGrant, verifiedSignedInGrant, sessionActor } from './pay-checkout.mjs';
import { purchaserDigestOf } from './pay-fulfill.mjs';
import { verifyStripeWebhookSignature } from './webhook-verify.mjs';
import { serverEventVersion } from './event-version.mjs';
import { TRIAL_TASK_EVENT, settleTrialTask } from './trial-task.mjs';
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

// A row's props.site_version_id must be a validated `ver_…` token the site
// actually rendered — the exact shape the browser-side kit enforces
// (lib/shipsite-events.ts). It is only ever taken from the server's own
// environment: a browser that posts its own claim is never trusted (the
// kit's `site_version_id` is overwritten here). If the environment does not
// carry one, the property is omitted — the count still counts, without a
// version claim (no placeholder, no empty token).

// POST /api/reviews — the AI deep review. Auth-aware at every step: an
// anonymous visitor gets auth_required, a signed-in visitor without an
// active paid grant gets paid_plan_required, and a signed-in paid account
// gets the real generation on the owner's LLM key (or the honest
// not-connected answer while that key is absent — never a blanket 401).
async function handleDeepReview(request, env) {
  const actor = await sessionActor(request, env);
  if (!actor)
    return json(401, { ok: false, error: "auth_required", detail: "AI deep reviews need a signed-in paid plan. The offline reader needs neither." });
  const grant = await verifiedSignedInGrant(request, env);
  if (!grant)
    return json(403, { ok: false, error: "paid_plan_required", detail: "AI deep reviews are part of the paid plans." });
  let body;
  try { body = await request.json(); } catch { return json(400, { ok: false, error: "bad_request", detail: "Expected a JSON body." }); }
  const text = typeof body?.text === "string" ? body.text : "";
  if (body?.consent !== true || !text.trim())
    return json(400, { ok: false, error: "bad_request", detail: "Send { consent: true, text } with the contract text to review." });
  const apiKey = env.LLM_API_KEY;
  if (!apiKey)
    return json(503, { ok: false, error: "api_key_missing", detail: "AI deep review is not connected yet. The offline reader stays available." });
  const base = env.LLM_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta/openai";
  let data;
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "authorization": `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: env.LLM_MODEL ?? "gemini-2.0-flash",
        messages: [
          { role: "system", content: "You are a contract reviewer. Identify risks, unclear terms, renewal and termination dates, payment obligations and missing protections. Answer in plain English, structured with short headings." },
          { role: "user", content: text.slice(0, 120000) },
        ],
      }),
    });
    data = await res.json();
    if (!res.ok) return json(502, { ok: false, error: "review_failed" });
  } catch {
    return json(502, { ok: false, error: "review_failed" });
  }
  const review = data?.choices?.[0]?.message?.content;
  if (!review) return json(502, { ok: false, error: "review_failed" });
  await settleTrialTask(env, {
    stableJobId: `deep-review:${(await purchaserDigestOf(actor.user_sub, null)).slice(0, 32)}:${Date.now()}`,
    final: true,
    accountId: actor.user_sub,
    reservedEntitlement: { access: "paid" },
    delivered: true,
  });
  return json(200, { ok: true, review });
}

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method.toUpperCase();

  if (path.startsWith("/api/auth/")) return auth(request, env, path);

  // Payments (Stripe) — not connected at this launch.
  // A cookie-free visitor sees only the public catalog ("free" entitlement);
  // the buyer's own plan is answered only to a verified signed-in session,
  // never to a guest receipt cookie.
  if (path === "/api/pay/plan") return json(200, { project: env.SHIPSITE_PROJECT_ID ?? null, plans: Object.values(PLANS),plan:(await verifiedSignedInGrant(request,env))?.plan_id??"free" });
  if (path === "/api/pay/status") return json(200, payStatus(env));
  if (path === "/api/pay/checkout") return handleCheckout(request, env);
  if (path === "/api/pay/portal")
    return Response.redirect(new URL("/pricing/?checkout=portal", url.origin).toString(), 302);
  // Direct Stripe webhook: verify the endpoint secret first, then hand the
  // verified event to the same shared fulfillment the signed relay uses
  // (dedupe by Stripe event id and order lives in fulfillStripeEvent).
  if (path === "/api/pay/webhook") {
    const secret = env.STRIPE_WEBHOOK_SECRET;
    // Signature check first, always: an event that cannot be verified — wrong
    // signature, missing header, or no endpoint secret configured yet — is a
    // refusal (400), never a 5xx, or the provider would retry it forever.
    const raw = await request.text();
    const verdict = verifyStripeWebhookSignature({ raw, signatureHeader: request.headers.get("stripe-signature"), secret });
    if (!verdict.ok) return json(400, { ok: false, error: verdict.code });
    let event;
    try { event = JSON.parse(raw); } catch { return json(400, { ok: false, error: "bad_request", detail: "Expected a Stripe event JSON body." }); }
    try {
      const result = await fulfillStripeEvent(event, env);
      if (!result) return json(400, { ok: false, error: "event_not_applicable", detail: "Event carries no recognizable order or plan." });
      return json(200, result);
    } catch (err) {
      console.error("webhook fulfillment failed:", err?.message ?? err);
      return json(500, { ok: false, error: "webhook_apply_failed" });
    }
  }
  // The relay is verified server-side (signature over the raw body with
  // OWNER_RELAY_SECRET) and fails closed without it; it never grants from a
  // redirect. See backend/pay-relay.mjs.
  if (path === "/api/pay/relay") return handleRelay(request, env);
  if (path === "/api/pay/return") return handleReturn(request, env);
  // Restore a purchase onto the signed-in account whose verified email
  // matches the order's provider-recorded buyer email. POST only.
  if (path === "/api/pay/restore") return handleRestore(request, env);

  // Deep reviews need a verified signed-in session and a paid entitlement;
  // the offline reader stays free and anonymous. A signed-in paid account
  // reaches the real review path below — never a blanket 401.
  if (path === "/api/reviews" && method === "POST")
    return handleDeepReview(request, env);
  const reviewId = path.match(/^\/api\/reviews\/([^/]+)$/);
  if (reviewId) {
    if (method !== "GET") return json(405, { ok: false, error: "method_not_allowed" });
    if (!(await sessionActor(request, env)))
      return json(401, { ok: false, error: "auth_required", detail: "AI deep reviews need a signed-in paid plan." });
    return json(404, { ok: false, error: "not_found" });
  }

  if (path === "/api/_site/contact") return handleContact(request, env);

  // Site events (shipsite kit): each browser event lands in shipsite_events at
  // the moment it happens, in the contract shape. purchase, refund and
  // checkout_* events stay platform-side and are refused here, and so is
  // trial_task: it is settled server-side only (backend/trial-task.mjs, from
  // the actual entitlement and delivery of a job), never from a browser.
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
      if (!name || name === "purchase" || name === "refund" || name === TRIAL_TASK_EVENT || name.startsWith("checkout_")) {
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
