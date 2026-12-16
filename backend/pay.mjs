// AI Contract Review — Stripe payments in the site's own Worker.
// The Worker picks its key and price ids by the environment it runs in
// (wrangler.toml [env.preview] / [env.production]): the preview charges with
// the PAYMENT_TEST_SECRET_KEY, production with the live PAYMENT_SECRET_KEY.
// Prices carry metadata shipsite_project_id + shipsite_tier_id on the payment
// platform; this module charges with those price ids and records verified
// webhook grants in D1. No contract text or review results are ever stored.

import { userFromRequest, googleSignInReady } from "./auth.mjs";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

// The plans this site sells, mirroring the approved pricing contract
// (content/pricing.json). /api/pay/plan is read by QA and revenue tooling.
const PLANS = {
  free: { tierId: "free", name: "Free", priceUsd: 0, period: "lifetime", deepReads: 0, deviceTool: true },
  pro: { tierId: "pro", name: "Pro", priceUsd: 15, period: "monthly", deepReads: 20, reviewUnit: "billing month" },
  "pro-annual": { tierId: "pro-annual", name: "Pro, yearly", priceUsd: 150, period: "yearly", priceUsdPerMonth: 12.5, deepReads: 20, reviewUnit: "billing month" },
  studio: { tierId: "studio", name: "Studio", priceUsd: 39, period: "monthly", deepReads: 100, reviewUnit: "billing month" },
  "studio-annual": { tierId: "studio-annual", name: "Studio, yearly", priceUsd: 390, period: "yearly", priceUsdPerMonth: 32.5, deepReads: 100, reviewUnit: "billing month" },
};

// Stripe price ids, by environment (set from the wrangler.toml vars).
const PRICE_VARS = {
  pro: "STRIPE_PRICE_PRO",
  "pro-annual": "STRIPE_PRICE_PRO_ANNUAL",
  studio: "STRIPE_PRICE_STUDIO",
  "studio-annual": "STRIPE_PRICE_STUDIO_ANNUAL",
};

function secretKey(env) {
  // The env var choice is fixed in wrangler.toml, never probed from key shapes.
  if (env.PAYMENT_KEY_NAME) {
    const named = env[env.PAYMENT_KEY_NAME];
    if (named) return named;
  }
  return env.PAYMENT_SECRET_KEY ?? null;
}

function keyMode(key) {
  return /^sk_live_|^rk_live_/.test(key ?? "") ? "live" : "test";
}

function priceIdFor(env, tierId) {
  const varName = PRICE_VARS[tierId];
  return varName ? env[varName] ?? null : null;
}

async function stripeRequest(key, path, params) {
  const body = params ? new URLSearchParams(params).toString() : undefined;
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: params ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/x-www-form-urlencoded;charset=utf-8",
    },
    body,
  });
  const data = await res.json();
  return { ok: res.ok, data };
}

export async function handlePayStatus(env) {
  const key = secretKey(env);
  const products = Object.keys(PRICE_VARS)
    .map((tier) => ({ tier, priceId: priceIdFor(env, tier) }))
    .filter((p) => p.priceId);
  return json(200, {
    keysBound: Boolean(key),
    mode: key ? keyMode(key) : null,
    provider: "stripe",
    project: env.SHIPSITE_PROJECT_ID ?? null,
    products: products.map((p) => p.priceId),
  });
}

export function handlePayPlan(env) {
  return json(200, { project: env.SHIPSITE_PROJECT_ID ?? null, plans: Object.values(PLANS) });
}

export async function handleCheckout(request, env, url) {
  const key = secretKey(env);
  if (!key) return json(503, { ok: false, error: "payment_not_connected", detail: "Paid plans are not on sale yet." });
  const tierId = url.searchParams.get("plan") ?? "";
  if (!PLANS[tierId] || tierId === "free") return json(400, { ok: false, error: "unknown_plan", detail: "That plan is not for sale." });
  const price = priceIdFor(env, tierId);
  if (!price) return json(503, { ok: false, error: "price_missing", detail: "This plan's checkout is not configured yet." });

  const origin = url.origin;
  const params = {
    mode: "subscription",
    "line_items[0][price]": price,
    "line_items[0][quantity]": "1",
    success_url: `${origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/pricing/`,
    "metadata[shipsite_tier_id]": tierId,
    "metadata[shipsite_project_id]": env.SHIPSITE_PROJECT_ID ?? "",
    "subscription_data[metadata][shipsite_tier_id]": tierId,
    "subscription_data[metadata][shipsite_project_id]": env.SHIPSITE_PROJECT_ID ?? "",
    // The contract sells reading a contract you own or may review; the custom
    // text keeps Stripe's rules visible at checkout.
    "custom_text[submit][message]": "AI Contract Review reviews a document you have the right to review. Cancel anytime from Stripe.",
  };
  const { ok, data } = await stripeRequest(key, "checkout/sessions", params);
  if (!ok) return json(502, { ok: false, error: "checkout_failed", detail: data?.error?.message ?? "Stripe refused the checkout." });
  return new Response(null, { status: 303, headers: { location: data.url, "cache-control": "no-store" } });
}

// Stripe redirects here after payment: the buyer lands back on the pricing
// page with a confirmation, never on raw JSON.
export function handlePayReturn(url) {
  const target = new URL("/pricing/", url.origin);
  target.searchParams.set("paid", "1");
  return Response.redirect(target.toString(), 302);
}

// Answer a signed-out caller by how it asked: a browser opening the link
// (Sec-Fetch-Mode navigate, or an Accept that takes text/html) gets a redirect
// or a real page; a script's fetch gets JSON.
function wantsBrowser(request) {
  const accept = request.headers.get("accept") ?? "";
  if (accept.includes("text/html")) return true;
  const mode = (request.headers.get("sec-fetch-mode") ?? "").toLowerCase();
  return mode === "navigate";
}

function redirect302(location) {
  return new Response(null, { status: 302, headers: { location, "cache-control": "no-store" } });
}

function page(html) {
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

function shell(title, bodyHtml) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · AI Contract Review</title></head><body><main style="max-width:40rem;margin:4rem auto;padding:0 1.25rem;font-family:system-ui,sans-serif;line-height:1.6"><h1>${title}</h1>${bodyHtml}<p><a href="/">Back to AI Contract Review</a></p></main></body></html>`;
}

function notConnectedPage() {
  return page(shell("Billing is not connected yet", "<p>Subscription management is being set up. If you already have a plan, you can cancel or change it any time from your Stripe account, or write to us and we will help.</p>"));
}

function howToFindPurchasePage(signInNeeded) {
  const first = signInNeeded
    ? "<p>Sign in with Google first — after signing in you come straight back to your billing page.</p>"
    : "<p>Your account does not have an active plan yet.</p>";
  return page(shell("Manage your plan", `${first}<p>How to find your purchase:</p><ul><li>Plans are billed through Stripe, so every receipt and invoice comes from Stripe by email — search your inbox for your Stripe receipt.</li><li>From the receipt you can open Stripe's own billing page to change or cancel the plan.</li><li>Or sign in here with the Google address you paid with, and this page opens your Stripe billing portal directly.</li></ul>`));
}

// The buyer's own cancel / manage page: a Stripe billing portal session for
// the signed-in customer (the pricing page's data-shipsite-billing-portal
// control and the account menu both point here).
export async function handlePortal(request, env) {
  const wantsHtml = wantsBrowser(request);
  const key = secretKey(env);
  if (!key) return wantsHtml ? notConnectedPage() : json(503, { ok: false, error: "payment_not_connected", detail: "Billing management is not connected yet." });
  const session = await userFromRequest(request, env);
  if (!session) {
      if (wantsHtml && googleSignInReady(env)) return redirect302(`/api/auth/google/start?returnTo=${encodeURIComponent("/api/pay/portal")}`);
    return wantsHtml ? howToFindPurchasePage(true) : json(401, { ok: false, error: "sign_in_required", detail: "Sign in with Google to manage your subscription." });
  }
  const row = await env.DB?.prepare(
    "SELECT stripe_customer_id FROM shipsite_purchases WHERE customer_email=?1 AND stripe_customer_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1"
  ).bind(session.email).first();
  if (!row?.stripe_customer_id) return wantsHtml ? howToFindPurchasePage(false) : json(404, { ok: false, error: "no_subscription", detail: "No subscription found for this account." });
  const { ok, data } = await stripeRequest(key, "billing_portal/sessions", {
    customer: row.stripe_customer_id,
    return_url: `${new URL(request.url).origin}/pricing/`,
  });
  if (!ok) return json(502, { ok: false, error: "portal_failed", detail: data?.error?.message ?? "Stripe refused the billing portal session." });
  return new Response(null, { status: 303, headers: { location: data.url, "cache-control": "no-store" } });
}

export async function handleWebhook(request, env) {
  // The signature is checked first, always: without the secret nothing can be
  // verified, so the route refuses with 400 — never a 503 the provider retries.
  const secret = env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) return json(400, { ok: false, error: "bad_signature" });
  const payload = await request.text();
  const sigHeader = request.headers.get("stripe-signature") ?? "";
  const parts = Object.fromEntries(sigHeader.split(",").map((p) => p.split("=")));
  const timestamp = parts.t;
  const signature = parts.v1;
  if (!timestamp || !signature) return json(400, { ok: false, error: "bad_signature" });
  const expected = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    .then((k) => crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${timestamp}.${payload}`)))
    .then((buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""));
  if (expected !== signature) return json(400, { ok: false, error: "bad_signature" });

  let event;
  try { event = JSON.parse(payload); } catch { return json(400, { ok: false, error: "bad_payload" }); }
  const type = event.type ?? "";
  const object = event.data?.object ?? {};

  if (type === "checkout.session.completed" && object.id) {
    const tier = object.metadata?.shipsite_tier_id ?? "unknown";
    await env.DB?.prepare(
      "INSERT INTO shipsite_purchases (id, stripe_customer_id, stripe_subscription_id, tier_id, amount_usd, status, customer_email) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) " +
      "ON CONFLICT(id) DO UPDATE SET status=excluded.status, customer_email=excluded.customer_email, updated_at=strftime('%Y-%m-%dT%H:%M:%SZ','now')"
    ).bind(`cs_${object.id}`, object.customer ?? null, object.subscription ?? null, tier, (object.amount_total ?? 0) / 100, "paid", object.customer_details?.email ?? null).run();
  } else if (type === "customer.subscription.deleted" && object.id) {
    await env.DB?.prepare(
      "UPDATE shipsite_purchases SET status='canceled', updated_at=strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE stripe_subscription_id=?1"
    ).bind(object.id).run();
  }
  return json(200, { received: true });
}
