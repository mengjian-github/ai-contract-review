// Hosted Stripe checkout for the approved pricing contract. The preview
// charges with the TEST key (PAYMENT_TEST_SECRET_KEY), production with the
// live key (PAYMENT_SECRET_KEY) — picked by the environment this Worker runs
// in, never by which key it happens to find. Price ids come from Worker vars
// (STRIPE_PRICE_*) provisioned in the site's payment setup, so the Worker
// never guesses a catalog. A browser navigation that reaches checkout before
// it is ready gets a redirect to /pricing/?checkout=unavailable (a real page,
// never raw JSON); the page's own fetch calls keep the JSON error.
import { PRICING_PLANS, purchaserDigestOf, checkoutMetadata } from "./pay-fulfill.mjs";

const GUEST_COOKIE = "acr_guest";

export function paymentKeyForEnv(env) {
  const preview = env.SHIPSITE_ENVIRONMENT === "preview";
  return preview ? env.PAYMENT_TEST_SECRET_KEY : env.PAYMENT_SECRET_KEY;
}

export function paymentModeOf(key) {
  return /^sk_live_|^rk_live_/.test(String(key ?? "")) ? "live" : "test";
}

// The catalog checkout charges with, read from the environment (never a
// literal), in the pricing contract's tier order.
export function catalogForEnv(env) {
  return {
    plus: env.STRIPE_PRICE_PLUS ?? null,
    "plus-annual": env.STRIPE_PRICE_PLUS_ANNUAL ?? null,
    "single-review": env.STRIPE_PRICE_SINGLE_REVIEW ?? null,
  };
}

function guestTokenOf(request) {
  const cookie = request.headers.get("cookie") ?? "";
  const m = cookie.match(new RegExp(`${GUEST_COOKIE}=([A-Za-z0-9_-]+)`));
  return m ? m[1] : null;
}

function newGuestToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function guestCookie(token) {
  return `${GUEST_COOKIE}=${token}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`;
}

export function wantsPage(request) {
  const mode = (request.headers.get("sec-fetch-mode") ?? "").toLowerCase();
  if (mode === "navigate") return true;
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("text/html") && !accept.includes("application/json");
}

function unavailableRedirect(origin) {
  return Response.redirect(new URL("/pricing/?checkout=unavailable", origin).toString(), 302);
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function stripeForm(key, path, params) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) body.set(k, String(v));
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const data = await res.json();
  return { ok: res.ok, data };
}

// GET /api/pay/status — keysBound reads the key this environment's checkout
// actually charges with; products are the catalog price ids from the vars.
export function payStatus(env) {
  const key = paymentKeyForEnv(env);
  const catalog = catalogForEnv(env);
  return {
    keysBound: Boolean(key),
    mode: paymentModeOf(key),
    project: env.SHIPSITE_PROJECT_ID ?? null,
    products: Object.entries(catalog)
      .filter(([, priceId]) => Boolean(priceId))
      .map(([planId, priceId]) => ({ planId, priceId })),
  };
}

// GET/POST /api/pay/checkout?plan=<tier>
export async function handleCheckout(request, env) {
  const url = new URL(request.url);
  const origin = env.NEXT_PUBLIC_SITE_URL && env.SHIPSITE_ENVIRONMENT === "production"
    ? env.NEXT_PUBLIC_SITE_URL
    : url.origin;
  const planId = url.searchParams.get("plan") ?? "";
  const plan = PRICING_PLANS[planId];
  const ready = (reason, detail) => {
    if (wantsPage(request)) return unavailableRedirect(url.origin);
    return json(503, { ok: false, error: reason, detail });
  };
  if (request.method !== "GET" && request.method !== "POST")
    return json(405, { ok: false, error: "method_not_allowed" });
  if (!plan || planId === "free") return ready("unknown_plan", "That plan is not one of this site's plans.");
  const key = paymentKeyForEnv(env);
  if (!key) return ready("payment_not_connected", "Checkout is not open yet. Please try again soon.");
  const priceId = catalogForEnv(env)[planId];
  if (!priceId) return ready("missing_price", `Checkout for this plan is not set up yet. Please try again soon.`);

  const mode = plan.mode; // subscription | payment
  const period = plan.period === "one-time" ? "one_time" : "subscription";
  const priceKind = mode === "payment" ? "payment_intent" : "subscription";
  const guest = guestTokenOf(request) ?? newGuestToken();
  const accountId = url.searchParams.get("account") || null;
  const purchaserDigest = await purchaserDigestOf(accountId, guest);
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const orderId = "ord_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const amountMinor = Math.round(plan.priceUsd * 100);
  const now = new Date().toISOString();

  // The durable order is persisted before the redirect: opaque id, project,
  // tier, mode, approved amount and currency, bound to the buyer/guest session.
  try {
    await env.DB.prepare(
      `INSERT INTO shipsite_orders
        (order_id, project_id, plan_id, mode, provider, currency, amount_minor, period, price_kind,
         purchaser_digest, status, provider_price_id, session_id, created_at, updated_at)
       VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'created',?11,?12,?13,?13)`,
    ).bind(orderId, env.SHIPSITE_PROJECT_ID ?? "", planId, paymentModeOf(key), "stripe", plan.currency,
      amountMinor, period, priceKind, purchaserDigest, priceId, guest, now).run();
  } catch (err) {
    console.error("order persist failed:", err?.message ?? err);
    return ready("storage_not_connected", "Checkout could not be started. Please try again.");
  }

  const metadata = checkoutMetadata({ projectId: env.SHIPSITE_PROJECT_ID ?? "", planId, orderId, accountId });
  const params = {
    mode,
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": 1,
    success_url: `${origin}/api/pay/return?order=${orderId}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/pricing/?checkout=cancelled`,
    client_reference_id: orderId,
  };
  // Stripe's form API takes metadata as key-value pairs, never a JSON string.
  const withMetadata = (prefix, obj) => {
    for (const [k, v] of Object.entries(obj)) params[`${prefix}[${k}]`] = String(v);
  };
  withMetadata("metadata", metadata);
  // The $1 first month is Stripe's own mechanism: one coupon for one billing
  // period, restricted to a customer's first purchase. Only the monthly Plus
  // plan carries it.
  const introCoupon = planId === "plus" ? env.STRIPE_COUPON_PLUS_INTRO : null;
  if (introCoupon) {
    params["discounts[0][promotion_code]"] = introCoupon;
    withMetadata("subscription_data[metadata]", metadata);
  } else if (mode === "subscription") {
    withMetadata("subscription_data[metadata]", metadata);
  } else {
    withMetadata("payment_intent_data[metadata]", metadata);
  }

  const { ok, data } = await stripeForm(key, "checkout/sessions", params);
  if (!ok || !data?.url) {
    console.error("stripe checkout failed:", data?.error?.message ?? data);
    return ready("checkout_failed", "Checkout could not be started. Please try again.");
  }
  try {
    await env.DB.prepare(
      "UPDATE shipsite_orders SET status = 'redirecting', provider_checkout_id = ?1, updated_at = ?2 WHERE order_id = ?3",
    ).bind(data.id, new Date().toISOString(), orderId).run();
  } catch { /* the redirect still stands; the webhook/relay verifies the order */ }

  if (wantsPage(request)) {
    return new Response(null, {
      status: 303,
      headers: { location: data.url, "set-cookie": guestCookie(guest), "cache-control": "no-store" },
    });
  }
  return json(200, { ok: true, url: data.url, orderId, planId, amountMinor });
}

// GET /api/pay/return — the buyer is back from the hosted page. The order
// stays ungranted until the provider's verified event or relay confirms it;
// the page explains that in plain words.
export async function handleReturn(request, env) {
  const url = new URL(request.url);
  const orderId = url.searchParams.get("order");
  if (orderId && env.DB) {
    try {
      await env.DB.prepare(
        "UPDATE shipsite_orders SET status = 'open', updated_at = ?1 WHERE order_id = ?2 AND status = 'redirecting'",
      ).bind(new Date().toISOString(), orderId).run();
    } catch { /* status is advisory; fulfillment verifies the provider order */ }
  }
  return Response.redirect(new URL("/pricing/?checkout=return", url.origin).toString(), 302);
}
