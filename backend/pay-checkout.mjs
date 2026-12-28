// Hosted Stripe checkout for the approved pricing contract. The preview
// charges with the TEST key (PAYMENT_TEST_SECRET_KEY), production with the
// live key (PAYMENT_SECRET_KEY) — picked by the environment this Worker runs
// in, never by which key it happens to find. Price ids come from Worker vars
// (STRIPE_PRICE_*) provisioned in the site's payment setup, so the Worker
// never guesses a catalog. A browser navigation that reaches checkout before
// it is ready gets a redirect to /pricing/?checkout=unavailable (a real page,
// never raw JSON); the page's own fetch calls keep the JSON error.
import { PRICING_PLANS, purchaserDigestOf, checkoutMetadata } from "./pay-fulfill.mjs";

const GUEST_COOKIE = "__Host-acr-receipt";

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

function onlyCookie(req,name) {
  const parts = (req.headers.get('Cookie') || '').split(/;\s*/).filter(c => c.startsWith(name+'='));
  return parts.length===1 ? parts[0].slice(name.length+1) : null;
}

export async function sessionActor(req,env) {
  const token = onlyCookie(req,'shipsite_session');
  if (!token || !env.DB || token.length>2048) return null;
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  const row=await env.DB.prepare('SELECT id,user_sub,expires_at FROM shipsite_sessions WHERE token_hash=?').bind(hash).first();
  if(!row?.id || !row.user_sub?.trim() || !(Date.parse(row.expires_at)>Date.now())) return null;
  return row;
}

async function recipient(request,env,create=false) {
  const actor=await sessionActor(request,env);
  if(actor) return {digest:await purchaserDigestOf(actor.user_sub,null),guest:null,session:actor.id};
  const token=onlyCookie(request,GUEST_COOKIE);
  const guest=token && /^[a-f0-9]{32}$/.test(token) ? token : create?newGuestToken():null;
  if(!guest) return null;
  return {digest:await purchaserDigestOf(null,guest),guest,session:null};
}

export async function verifiedGrant(request,env) {
  const buyer=await recipient(request,env);
  if(!buyer || !env.DB || !env.SHIPSITE_PROJECT_ID)return null;
  const mode=env.SHIPSITE_ENVIRONMENT==='production'?'live':env.SHIPSITE_ENVIRONMENT==='preview'?'test':null;
  if (!mode) return null;
  return env.DB.prepare(
    "SELECT g.plan_id,g.period_end FROM shipsite_plan_grants g JOIN shipsite_orders o ON o.order_id=g.order_id AND o.plan_id=g.plan_id AND o.status='fulfilled' WHERE o.project_id=? AND o.mode=? AND o.provider='stripe' AND g.purchaser_digest=? AND g.status='active' AND (g.period_end>? OR (g.period_end IS NULL AND o.period='one-time')) ORDER BY g.period_end DESC LIMIT 1"
  ).bind(env.SHIPSITE_PROJECT_ID,mode,buyer.digest,new Date().toISOString()).first();
}

// The plan endpoint's entitlement: only a signed-in, verified session may see
// its own paid plan. A guest cookie never identifies a buyer here, so a
// cookie-free or merely-anonymous visitor is answered "free" with no grant.
export async function verifiedSignedInGrant(request,env) {
  const actor=await sessionActor(request,env);
  if(!actor) return null;
  const digest=await purchaserDigestOf(actor.user_sub,null);
  if(!env.DB || !env.SHIPSITE_PROJECT_ID)return null;
  const mode=env.SHIPSITE_ENVIRONMENT==='production'?'live':env.SHIPSITE_ENVIRONMENT==='preview'?'test':null;
  if (!mode) return null;
  return env.DB.prepare(
    "SELECT g.plan_id,g.period_end FROM shipsite_plan_grants g JOIN shipsite_orders o ON o.order_id=g.order_id AND o.plan_id=g.plan_id AND o.status='fulfilled' WHERE o.project_id=? AND o.mode=? AND o.provider='stripe' AND g.purchaser_digest=? AND g.status='active' AND (g.period_end>? OR (g.period_end IS NULL AND o.period='one-time')) ORDER BY g.period_end DESC LIMIT 1"
  ).bind(env.SHIPSITE_PROJECT_ID,mode,digest,new Date().toISOString()).first();
}

// Purchase restore for a guest sale: the signed-in visitor's verified Google
// session email must match the buyer email the provider recorded on a
// fulfilled order of this project and mode. Nothing is granted from a return
// URL, and a session without a verified email grants nothing.
export async function handleRestore(request, env) {
  if (request.method !== "POST")
    return json(405, { ok: false, error: "method_not_allowed" });
  if (!env.DB || !env.SHIPSITE_PROJECT_ID)
    return json(503, { ok: false, error: "sales_not_open" });
  const mode = env.SHIPSITE_ENVIRONMENT === "production" ? "live" : env.SHIPSITE_ENVIRONMENT === "preview" ? "test" : null;
  if (!mode) return json(503, { ok: false, error: "sales_not_open" });
  const actor = await sessionActor(request, env);
  if (!actor)
    return json(401, { ok: false, error: "sign_in_required", detail: "Sign in with the Google account you paid with to restore your purchase." });
  const sess = await env.DB.prepare(
    "SELECT s.user_email, u.email AS u_email FROM shipsite_sessions s LEFT JOIN shipsite_users u ON u.id = s.user_id WHERE s.id = ?"
  ).bind(actor.id).first();
  const email = String(sess?.u_email ?? sess?.user_email ?? "").trim().toLowerCase();
  if (!email)
    return json(401, { ok: false, error: "sign_in_required", detail: "This sign-in carries no verified email, so no purchase can be matched to it." });
  const order = await env.DB.prepare(
    "SELECT order_id, plan_id, period FROM shipsite_orders WHERE status = 'fulfilled' AND buyer_email = ? AND project_id = ? AND mode = ? AND provider = 'stripe' AND plan_id IS NOT NULL ORDER BY created_at DESC LIMIT 1"
  ).bind(email, env.SHIPSITE_PROJECT_ID, mode).first();
  if (!order)
    return json(404, { ok: false, error: "not_found", detail: "No completed purchase is recorded for this account's email." });
  // Restore copies the grant the provider's verified webhook actually wrote
  // for this exact order — its own period end and status — never a fresh
  // period computed from now. An expired subscription, a canceled (revoked)
  // grant or a refunded order restores nothing.
  const grant = await env.DB.prepare(
    "SELECT period_end, status FROM shipsite_plan_grants WHERE order_id = ? AND plan_id = ? ORDER BY period_end IS NULL DESC, period_end DESC LIMIT 1"
  ).bind(order.order_id, order.plan_id).first();
  const now = new Date().toISOString();
  if (!grant || grant.status !== 'active')
    return json(410, { ok: false, error: "restore_unavailable", detail: "This purchase's access is canceled, so there is no active entitlement to restore." });
  if (grant.period_end && !(Date.parse(grant.period_end) > Date.now()))
    return json(410, { ok: false, error: "restore_expired", detail: "This purchase's paid period has ended. Renew on the pricing page to regain access." });
  const digest = await purchaserDigestOf(actor.user_sub, null);
  // Grant on this account's own digest, bound to the matched order. The grant
  // row is only ever written server-side; the order_id is what verifiedGrant
  // joins on, so the same Google account gets the entitlement back on any
  // device it signs in from. Repeated restores are idempotent: the same
  // period_end is written again, never extended, and historical access on the
  // original digest is untouched.
  await env.DB.prepare(
    `INSERT INTO shipsite_plan_grants (purchaser_digest, plan_id, status, granted_at, period_end, order_id, note)
     VALUES (?1, ?2, 'active', ?3, ?4, ?5, 'restore_email_match')
     ON CONFLICT(purchaser_digest, plan_id) DO UPDATE SET status = 'active', revoked_at = NULL, period_end = excluded.period_end, order_id = ?5, note = 'restore_email_match'`,
  ).bind(digest, order.plan_id, now, grant.period_end ?? null, order.order_id).run();
  return json(200, { ok: true, planId: order.plan_id });
}

export async function includeLocalPlan(request,env,res) {
  if(!res.ok || !['/api/auth/me','/api/auth/session'].includes(new URL(request.url).pathname))return res;
  const original=await res.clone().json().catch(()=>null);
  if(!original?.signedIn || (original.plan && original.plan!=='free') || !await sessionActor(request,env))return res;
  const paid=await verifiedGrant(request,env);
  if(!paid)return res;
  const headers=new Headers(res.headers);
  for(const h of ['content-length','content-encoding','etag'])headers.delete(h);
  headers.set('cache-control','private, no-store');
  return new Response(JSON.stringify({...original,plan:paid.plan_id,subscription:paid.plan_id!=='single-review'}),{status:res.status,headers});
}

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
  if(["0","false"].includes(String(env.PUBLIC_SALES_ALLOWED)) || !env.SHIPSITE_PROJECT_ID || !["production","preview"].includes(env.SHIPSITE_ENVIRONMENT) ||
    paymentModeOf(key)!==(env.SHIPSITE_ENVIRONMENT==="production"?"live":"test"))return ready("wrong_mode","Checkout is unavailable.");
  const period = plan.period;
  const priceKind = mode==="payment"?"payment_intent":"subscription";
  const owner = await recipient(request,env,true);
  if(!owner) return ready("missing_buyer","Checkout is unavailable.");
  const {digest:purchaserDigest,guest,session}=owner;
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const orderId = "ord_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const introCoupon=planId==="plus"?env.STRIPE_COUPON_PLUS_INTRO:null;
  const amountMinor = Math.round((introCoupon?plan.introUsd:plan.priceUsd)*100);
  const now = new Date().toISOString();

  // The durable order is persisted before the redirect: opaque id, project,
  // tier, mode, approved amount and currency, bound to the buyer/guest session.
  try {
    const created=await env.DB.prepare(
      `INSERT INTO shipsite_orders
        (order_id, project_id, plan_id, mode, provider, currency, amount_minor, period, price_kind,
         purchaser_digest, status, provider_price_id, session_id, created_at, updated_at)
       VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'created',?11,?12,?13,?13)`,
    ).bind(orderId, env.SHIPSITE_PROJECT_ID ?? "", planId, paymentModeOf(key), "stripe", plan.currency,
      amountMinor, period, priceKind, purchaserDigest, priceId, session, now).run();
    if(!created.success || created.meta.changes!==1) throw Error("order_unavailable");
  } catch (err) {
    console.error("order persist failed:", err?.message ?? err);
    return ready("storage_not_connected", "Checkout could not be started. Please try again.");
  }

  const metadata = checkoutMetadata({ projectId: env.SHIPSITE_PROJECT_ID, planId, orderId });
  metadata.shipsite_buyer_link=await purchaserDigestOf("receipt:"+[env.SHIPSITE_PROJECT_ID,orderId,planId,priceId,amountMinor,purchaserDigest].join("|"),null);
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

  if (introCoupon) {
    params["discounts[0][promotion_code]"] = introCoupon;
    withMetadata("subscription_data[metadata]", metadata);
  } else if (mode === "subscription") {
    withMetadata("subscription_data[metadata]", metadata);
  } else {
    withMetadata("payment_intent_data[metadata]", metadata);
  }

  const { ok, data } = await stripeForm(key, "checkout/sessions", params);
  if (!ok || !data?.url || !/^cs_[a-zA-Z0-9_]+$/.test(data?.id||"")) {
    console.error("stripe checkout failed:", data?.error?.message ?? data);
    return ready("checkout_failed", "Checkout could not be started. Please try again.");
  }
  try {
    const bound=await env.DB.prepare(
      "UPDATE shipsite_orders SET status = 'redirecting', provider_checkout_id = ?1, updated_at = ?2 WHERE order_id = ?3 AND status = 'created' AND provider_checkout_id IS NULL",
    ).bind(data.id, new Date().toISOString(), orderId).run();
    if(!bound.success||bound.meta.changes!==1) throw Error("unbound");
  } catch { return ready("persistence_failed","Payment cannot begin safely. Please try again later."); }
  const receipt=guest?{"set-cookie":guestCookie(guest)}:{};
  if (wantsPage(request)) {
    return new Response(null, {
      status: 303,
      headers: { location: data.url, ...receipt, "cache-control": "no-store" },
    });
  }
  return new Response(JSON.stringify({ok:true,url:data.url,orderId,planId,amountMinor}),{headers:{...receipt,"cache-control":"no-store","content-type":"application/json"}});
}

// GET /api/pay/return — the buyer is back from the hosted page. The order
// stays ungranted until the provider's verified event or relay confirms it;
// the page explains that in plain words.
export async function handleReturn(request, env) {
  const url = new URL(request.url);
  const orderId = url.searchParams.get("order");
  const owner=await recipient(request,env);
  if (owner && orderId && env.DB) {
    try {
      await env.DB.prepare(
        "UPDATE shipsite_orders SET status = 'open', updated_at = ?1 WHERE order_id = ?2 AND status = 'redirecting' AND purchaser_digest=?3 AND provider_checkout_id=?4",
      ).bind(new Date().toISOString(),orderId,owner.digest,url.searchParams.get("session_id")).run();
    } catch { /* status is advisory; fulfillment verifies the provider order */ }
  }
  return Response.redirect(new URL("/pricing/?checkout=return", url.origin).toString(), 302);
}
