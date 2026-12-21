// Stripe checkout for the site's paid tiers (pricing.md). Test mode is for the
// preview, live for production; the key the checkout charges with decides the
// mode, never the environment. Every price id is this project's own catalog
// (metadata shipsite_project_id + shipsite_tier_id), bound as a Worker var.
// The catalog lives in lib/pricing-contract.ts and is serialized into
// backend/api.mjs as PLANS (amounts from content/pricing.json only); that file
// has no runtime import from here, so this direction keeps it acyclic.

export const PAYMENT_PROVIDER = 'stripe';

import { PLANS } from './api.mjs';

/** A call to the provider's own API that did not succeed: the status it
 * answered with and a stable code (never a message) travel in the error so a
 * route can report an upstream failure without throwing it into the 500 path. */
export class UpstreamError extends Error {
  constructor(message, { status = 502, code = 'upstream_error' } = {}) {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
    this.code = code;
  }
}

function upstreamCode(status) {
  if (status === 401 || status === 403) return 'upstream_unauthorized';
  if (status === 429) return 'upstream_rate_limited';
  if (status >= 500) return 'upstream_unavailable';
  return 'upstream_rejected';
}

function envPriceIds(env) {
  const ids = {};
  for (const planId of Object.keys(PLANS)) {
    const key = 'STRIPE_PRICE_' + planId.toUpperCase().replace(/-/g, '_');
    const v = env[key];
    if (typeof v === 'string' && v.startsWith('price_')) ids[planId] = v;
  }
  return ids;
}

/** The hosted price each tier is actually charged with, in this environment. */
export function priceIds(env) {
  return envPriceIds(env);
}

function priceIdFor(env, tierId, interval) {
  const ids = envPriceIds(env);
  const plan = PLANS[tierId];
  if (!plan) return null;
  // A plan with its own yearly variant (pro-annual / studio-annual) keeps the
  // monthly tier's price for the monthly interval.
  if (interval === 'month' && plan.prices?.month) {
    const monthlyId = ids[tierId] ?? null;
    if (monthlyId) return monthlyId;
  }
  return ids[tierId] ?? null;
}

export function priceFor(env, tierId, interval = 'month') {
  const plan = PLANS[tierId];
  if (!plan) return null;
  const price = plan.prices?.[interval] ?? plan.prices?.once ?? plan.prices?.month ?? null;
  if (!price) return null;
  return { ...price, priceId: priceIdFor(env, tierId, interval) };
}

export function keysBound(env) {
  return Boolean(env.PAYMENT_TEST_SECRET_KEY || env.PAYMENT_SECRET_KEY);
}

/** `live` only when the key checkout charges with is a live key (owner-accounts.md). */
export function mode(env) {
  const key = env.PAYMENT_TEST_SECRET_KEY || env.PAYMENT_SECRET_KEY || '';
  if (/^sk_live_|^rk_live_/.test(key)) return 'live';
  if (/^sk_test_|^rk_test_/.test(key)) return 'test';
  return keysBound(env) ? 'unknown' : 'setup';
}

/** The ids checkout charges with; /api/pay/status reports them. */
export function products(env) {
  return Object.values(envPriceIds(env));
}

async function stripe(env, path, init = {}) {
  const key = env.PAYMENT_TEST_SECRET_KEY || env.PAYMENT_SECRET_KEY || '';
  if (!key) throw new UpstreamError('keys_unbound', { status: 503, code: 'keys_unbound' });
  let res;
  try {
    res = await fetch(`https://api.stripe.com/v1${path}`, {
      method: init.method ?? 'POST',
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: init.body ? init.body.toString() : null,
      signal: AbortSignal.timeout(15000),
    });
  } catch (cause) {
    // A refused or timed-out call never reaches res.ok; report it as the
    // upstream failure it is (502 + a stable code), never as a thrown 500.
    throw new UpstreamError(cause instanceof Error ? cause.message : 'stripe_unreachable', {
      status: 502,
      code: 'upstream_unreachable',
    });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new UpstreamError(data?.error?.message ?? `stripe_${res.status}`, {
      status: res.status,
      code: upstreamCode(res.status),
    });
    err.upstreamStatus = res.status;
    throw err;
  }
  return data;
}

/** Persist an opaque order bound to project, session, tier and price before redirect. */
export async function saveCheckout(env, order) {
  if (!env.DB) return;
  await env.DB.prepare(
    `INSERT OR REPLACE INTO shipsite_checkouts
       (id, provider, mode, order_id, project, sid, tier_id, interval, price_id, amount_usd, currency, status, created_at)
     VALUES (?1, 'stripe', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'usd', 'open', ?10)`
  ).bind(
    order.id, order.mode, order.orderId, order.project, order.sid,
    order.tierId, order.interval, order.priceId, order.amount, order.createdAt
  ).run();
}

export async function loadCheckout(env, orderId) {
  if (!env.DB || !orderId) return null;
  return (await env.DB.prepare('SELECT * FROM shipsite_checkouts WHERE id = ?1').bind(orderId).first()) ?? null;
}

function sidOf(request) {
  const m = (request.headers.get('cookie') ?? '').match(/(?:^|;\s*)shipsite_sid=([^;]+)/);
  return m ? m[1] : null;
}

/** Start hosted checkout: one session per order, its price, its metadata, its return URLs. */
export async function startCheckout(env, request, url) {
  const planId = (url.searchParams.get('plan') ?? '').trim();
  const plan = PLANS[planId];
  if (!plan || planId === 'free') {
    return { status: 404, body: { ok: false, error: 'unknown_plan', detail: 'That plan is not on sale.' } };
  }
  const interval = plan.prices?.once ? 'once' : (url.searchParams.get('interval') === 'year' ? 'year' : 'month');
  const price = priceFor(env, planId, interval);
  if (!price) {
    return { status: 409, body: { ok: false, error: 'price_unavailable', detail: 'That plan cannot be bought right now.' } };
  }
  if (!price.priceId) {
    return { status: 503, body: { ok: false, error: 'price_not_provisioned', detail: 'That plan cannot be bought right now.' } };
  }
  const origin = new URL(request.url).origin;
  const orderId = 'chks_' + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

  const params = new URLSearchParams({
    mode: 'payment',
    success_url: `${origin}/api/pay/return?order=${orderId}`,
    cancel_url: `${origin}/pricing/?canceled=1`,
  });
  params.append('line_items[0][quantity]', '1');
  params.append('line_items[0][price]', price.priceId);
  for (const [k, v] of Object.entries({
    order_id: orderId,
    project: env.SHIPSITE_PROJECT_ID ?? '',
    tier_id: planId,
    interval: price.interval,
    amount_usd: String(price.amount),
    shipsite_project_id: env.SHIPSITE_PROJECT_ID ?? '',
    shipsite_tier_id: planId,
  })) params.append(`metadata[${k}]`, v);

  let session;
  try {
    session = await stripe(env, '/checkout/sessions', { body: params });
  } catch {
    return { status: 502, body: { ok: false, error: 'checkout_unavailable', detail: 'The checkout could not start. Try again shortly.' } };
  }

  await saveCheckout(env, {
    id: orderId,
    mode: mode(env),
    orderId: session.id,
    project: env.SHIPSITE_PROJECT_ID ?? '',
    sid: sidOf(request),
    tierId: planId,
    interval: price.interval,
    priceId: price.priceId,
    amount: price.amount,
    createdAt: new Date().toISOString(),
  });

  return { status: 303, redirect: session.url };
}

/** Read back the exact session this order started and confirm what settled. */
export async function verifyReturn(env, url) {
  const orderId = url.searchParams.get('order') ?? '';
  const row = await loadCheckout(env, orderId);
  if (!row) return { status: 409, body: { ok: false, error: 'order_not_found', detail: 'That checkout is not on this site.' } };
  let session;
  try {
    session = await stripe(env, `/checkout/sessions/${row.order_id}`, { method: 'GET' });
  } catch {
    return { status: 502, body: { ok: false, error: 'checkout_unverifiable', detail: 'The payment could not be confirmed yet.' } };
  }
  const settled = session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
  const project = session.metadata?.project ?? '';
  const tierId = session.metadata?.tier_id ?? '';
  if (project !== (env.SHIPSITE_PROJECT_ID ?? '') || tierId !== row.tier_id) {
    return { status: 409, body: { ok: false, error: 'order_mismatch', detail: 'That checkout does not match this order.' } };
  }
  if (settled && row.status !== 'granted') {
    await env.DB?.prepare('UPDATE shipsite_checkouts SET status = ?2 WHERE id = ?1').bind(orderId, 'granted').run();
    await grantEntitlement(env, { orderId, tierId, mode: row.mode, amountUsd: row.amount_usd });
  }
  return { status: 200, redirect: settled ? '/pricing/?paid=1' : '/pricing/?pending=1' };
}

/** The one atomic, idempotent grant: keyed by order id, safe on duplicate callbacks. */
export async function grantEntitlement(env, { orderId, tierId, mode, amountUsd }) {
  if (!env.DB) return false;
  const res = await env.DB.prepare(
    `INSERT INTO shipsite_entitlements (id, tier_id, project, order_id, provider, mode, amount_usd, granted_at)
     VALUES (?1, ?2, ?3, ?4, 'stripe', ?5, ?6, ?7)
     ON CONFLICT(order_id) DO NOTHING`
  ).bind(`ent_${orderId}`, tierId, env.SHIPSITE_PROJECT_ID ?? '', orderId, mode, amountUsd ?? 0, new Date().toISOString()).run();
  return (res?.meta?.changes ?? 0) > 0;
}

/** Signed webhook: verify with the endpoint's own secret, then the same grant. */
export async function handleWebhook(env, request) {
  const payload = await request.text();
  const sig = request.headers.get('stripe-signature') ?? '';
  // Signature first: an event we cannot authenticate is a refusal (400 with a
  // stable code), never a 5xx — the provider retries a 5xx and a wrong
  // signature would be retried forever. The secret is read only to check it,
  // so a 503 can no longer hide a bad signature behind a missing one.
  const secret = env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) return json(400, { ok: false, error: 'webhook_secret_missing' });
  if (!sig) return json(400, { ok: false, error: 'invalid_signature' });
  let event;
  try {
    event = verifyStripeSignature(payload, sig, secret);
  } catch {
    return json(400, { ok: false, error: 'bad_signature' });
  }
  const type = event?.type ?? '';
  const obj = event?.data?.object ?? {};
  const orderId = obj.metadata?.order_id ?? '';
  const row = orderId ? await loadCheckout(env, orderId) : null;
  const project = obj.metadata?.project ?? '';

  // Unrelated or conflicting notifications are acknowledged without side effects.
  if (!row || project !== (env.SHIPSITE_PROJECT_ID ?? '')) return json(200, { ok: true, ignored: true });
  if (type === 'checkout.session.completed' && obj.payment_status === 'paid') {
    await grantEntitlement(env, { orderId, tierId: row.tier_id, mode: row.mode, amountUsd: row.amount_usd });
    await env.DB?.prepare('UPDATE shipsite_checkouts SET status = ?2 WHERE id = ?1').bind(orderId, 'granted').run();
  }
  return json(200, { ok: true });
}

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

/** Stripe's signature scheme: t=timestamp,v1=hmac(`${t}.${payload}`) with the endpoint secret. */
export function verifyStripeSignature(payload, header, secret) {
  const fields = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const timestamp = Number(fields.t);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300) throw new Error('stale');
  const candidates = (header.match(/v1=[0-9a-f]+/g) ?? []).map((c) => c.slice(3));
  if (!candidates.includes(hmacSha256(`${timestamp}.${payload}`, secret))) throw new Error('mismatch');
  return JSON.parse(payload);
}

function hmacSha256(message, secret) {
  const enc = new TextEncoder();
  return crypto.subtle
    .importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    .then((key) => crypto.subtle.sign('HMAC', key, enc.encode(message)))
    .then((buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join(''));
}
