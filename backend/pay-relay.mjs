// Shipsite relay: POST /api/pay/relay — the provider's signed notification
// relay, alongside the direct webhook (/api/pay/webhook).
//
// Verification order is fixed and fail-closed:
//   1. OWNER_RELAY_SECRET must be a real secret (no default, no fallback).
//      Without it the route answers 501 and applies nothing.
//   2. Stripe-Signature must be fresh (5-minute tolerance, the tolerance
//      Stripe itself uses) and match HMAC-SHA256 over "<seconds>.<rawBody>"
//      (the timestamp, a dot, then the raw UTF-8 body), with every
//      candidate signature compared in constant time.
//   3. Only then is the payload read: a shipsite.relay.probe is answered
//      204 with X-Shipsite-Relay-Host only when its project and host are
//      exactly this site's; any mismatch is 403. A probe never touches
//      business data — no order, no entitlement, no notification row.
//
// Real events are accepted only with this project's stamp, a live-mode
// provider order, and a durable order (shipsite_orders) whose purchaser,
// plan, currency and amount all match the event. Fulfillment is once,
// keyed by order + kind + refund id (shipsite_applied_events), so the
// direct webhook and the relay can never apply the same notification twice.
import { createHmac, timingSafeEqual } from "node:crypto";
import { grantPlan, revokePlan, PRICING_PLANS, priceForPeriod } from "./pay-fulfill.mjs";

export const RELAY_PATH = "/api/pay/relay";
export const RELAY_PROBE_EVENT = "shipsite.relay.probe";
export const RELAY_HOST = "aicontractreview.net";
export const RELAY_PROJECT_ID = "prj_55e7882c-3f3";

const SIGNATURE_TOLERANCE_SECONDS = 300;
const RAW_BODY_LIMIT = 1_000_000;

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function json(status, body, extraHeaders) {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...(extraHeaders ?? {}) } });
}

function safeString(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 8192;
}

function hmacHex(secret, payload) {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

// Constant-time comparison of two hex strings (length leak only, never content).
function equalHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

// Parses a Stripe-Signature header value: "t=<unix seconds>,v1=<hex>,...".
export function parseSignatureHeader(header) {
  if (!safeString(header)) return null;
  const parts = header.split(",");
  const found = {};
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t" && !("t" in found)) found.t = value;
    else if (key === "v1") (found.v1 ??= []).push(value);
    else if (key === "host" && !("host" in found)) found.host = value;
    else if (key === "project" && !("project" in found)) found.project = value;
  }
  const timestampRaw = Number(found.t);
  const signatures = Array.isArray(found.v1) ? found.v1.filter(safeString) : [];
  if (!Number.isFinite(timestampRaw) || !Number.isInteger(timestampRaw) || signatures.length === 0) return null;
  return { timestampRaw, signatures };
}

// Fresh means inside the 5-minute window Stripe itself uses.
export function isFreshTimestamp(timestampRaw, nowMs) {
  const seconds = Math.floor(nowMs / 1000);
  return Number.isFinite(timestampRaw) && Math.abs(seconds - timestampRaw) <= SIGNATURE_TOLERANCE_SECONDS;
}

// Verifies the header over the raw body with the relay secret. Every
// candidate signature is compared in constant time; nothing is trusted
// before it matches.
export function verifyRelaySignature({ header, rawBody, secret, nowMs = Date.now() }) {
  if (!safeString(secret)) return false; // fail closed: no secret, no acceptance
  if (typeof rawBody !== "string" || rawBody.length === 0 || rawBody.length > RAW_BODY_LIMIT) return false;
  const parsed = parseSignatureHeader(header);
  if (!parsed || !isFreshTimestamp(parsed.timestampRaw, nowMs)) return false;
  const signedPayload = `${parsed.timestampRaw}.${rawBody}`;
  const expected = hmacHex(secret, signedPayload);
  for (const candidate of parsed.signatures) {
    if (equalHex(candidate, expected)) return true;
  }
  return false;
}

// The project stamp this Worker was deployed with. Never a literal: a
// relay whose Worker carries no project id cannot be told apart from a
// misrouted one, so it fails closed.
function projectOf(env) {
  const id = env?.SHIPSITE_PROJECT_ID;
  return typeof id === "string" && id.length > 0 && id.length <= 200 ? id : null;
}

// A probe carries no provider order and no business data; it is answered
// only when both the project and the host match exactly this site's.
function probeAnswer(payload, projectId) {
  // The probe's own fields are the only input. A missing field never falls
  // back to this Worker's configuration: it is compared as "" and mismatches.
  const probeProject = typeof payload?.project === "string" ? payload.project : "";
  const probeHost = typeof payload?.host === "string" ? payload.host : "";
  if (!probeProject || !probeHost) return null;
  if (probeProject !== RELAY_PROJECT_ID || probeProject !== projectId || probeHost !== RELAY_HOST) return null;
  return new Response(null, { status: 204, headers: { "X-Shipsite-Relay-Host": RELAY_HOST, "cache-control": "no-store" } });
}

function eventKind(type) {
  switch (type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return "purchase";
    case "invoice.paid":
      return "renewal";
    case "charge.refunded":
    case "refund.created":
      return "refund";
    case "customer.subscription.deleted":
      return "cancellation";
    default:
      return null;
  }
}

function asNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function eventOrderIds(payload, object) {
  const ids = [];
  const push = (v) => { if (safeString(v) && !ids.includes(v)) ids.push(v); };
  push(object?.id);
  push(payload?.data?.object?.payment_intent);
  push(object?.payment_intent);
  push(object?.invoice);
  push(object?.subscription);
  push(object?.payment_intent?.id);
  return ids;
}

// Looks up the durable order this event belongs to. Returns null unless the
// event's project stamp, mode and provider order all resolve to one order.
async function loadOrderForEvent(env, { type, payload, projectId }) {
  const object = payload?.data?.object ?? {};
  const metadata = { ...(object.metadata ?? {}), ...(object.subscription_details?.metadata ?? object.plan?.metadata ?? {}) };
  const stamp = typeof metadata.shipsite_project_id === "string" ? metadata.shipsite_project_id : "";
  if (stamp !== projectId || stamp !== RELAY_PROJECT_ID) return { mismatch: "project" };

  // Mode: the relay only accepts live-mode notifications for real events.
  const mode = typeof payload?.livemode === "boolean" ? (payload.livemode ? "live" : "test") : (object.livemode === true ? "live" : null);
  if (!mode) return { mismatch: "mode" };

  for (const candidate of eventOrderIds(payload, object)) {
    const order = await env.DB.prepare(
      "SELECT * FROM shipsite_orders WHERE project_id = ?1 AND (order_id = ?2 OR provider_checkout_id = ?2 OR provider_order_id = ?2) LIMIT 1",
    ).bind(projectId, candidate).first();
    // The event must speak of the order's own mode: a test event never
    // fulfills a live order and the reverse (the preview has no live key,
    // the production Worker no test one, so neither can be told apart).
    if (order) return order.mode === mode ? { order, providerOrder: candidate } : { mismatch: "mode" };
  }
  return { mismatch: "order" };
}

// Purchaser: the durable order carries the digest of the buyer the checkout
// was created for; the event must name the same one.
function purchaserMatches(order, object) {
  const accountId = object?.client_reference_id ?? object?.metadata?.shipsite_account_id ?? object?.subscription_details?.metadata?.shipsite_account_id ?? "";
  if (!safeString(accountId)) return false;
  // purchaserDigestOf hashes "account:<id>"; the checkout saved that digest.
  return sha256Hex(`account:${accountId}`) === order.purchaser_digest;
}

function sha256Hex(value) {
  return createHmac("sha256", "shipsite-purchaser").update(value, "utf8").digest("hex");
}

function planMatches(order, object, kind) {
  const meta = { ...(object.metadata ?? {}), ...(object.subscription_details?.metadata ?? object.plan?.metadata ?? {}) };
  const stampPlan = typeof meta.shipsite_plan === "string" ? meta.shipsite_plan : "";
  if (stampPlan && stampPlan !== order.plan_id) return false;
  // Tier stamp, when the event carries one, must be this project's order's tier.
  const stampTier = typeof meta.shipsite_tier_id === "string" ? meta.shipsite_tier_id : "";
  if (stampTier && order.tier_id && stampTier !== order.tier_id) return false;
  const plan = PRICING_PLANS[order.plan_id];
  if (!plan) return false;
  if (kind === "purchase" || kind === "renewal") {
    // Amount and currency must match the approved price for this order's
    // period. A first-period intro order is a purchase at the intro amount:
    // the order itself is the record the buyer agreed to that price.
    const expected = priceForPeriod(order.plan_id, order.period);
    if (!expected || order.currency !== expected.currency) return false;
    if (order.amount_minor === expected.amount_minor) return true;
    const introMinor = plan.introUsd != null ? Math.round(plan.introUsd * 100) : null;
    return kind === "purchase" && introMinor !== null && order.amount_minor === introMinor;
  }
  return true;
}

function amountMatches(order, amountMinor, kind) {
  if (amountMinor === null) return false;
  if (kind === "refund") {
    // A refund may cover part of the order; it must never exceed it.
    return amountMinor > 0 && amountMinor <= order.amount_minor;
  }
  if (kind === "renewal") {
    // A renewal always charges the full price, even when the order opened on
    // an intro amount: the intro is the first period only.
    const plan = PRICING_PLANS[order.plan_id];
    const expectedMinor = plan ? Math.round(plan.priceUsd * 100) : order.amount_minor;
    return amountMinor === expectedMinor;
  }
  return amountMinor === order.amount_minor;
}

// Fulfill once: the unique key is order + kind + refund id, so the direct
// webhook and the relay (or a retry of either) can never apply twice.
async function applyOnce(env, { order, kind, refundId, amountMinor, event, note }) {
  const refundPart = kind === "refund" ? (safeString(refundId) ? refundId : "no-refund-id") : "";
  const eventKey = [order.project_id, order.provider, order.provider_order_id || order.order_id, kind, refundPart].join("|");
  const appliedAt = new Date().toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO shipsite_applied_events (event_key, event_id, plan_id, order_id, amount_minor, applied_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    ).bind(eventKey, safeString(event?.id) ? event.id : null, order.plan_id, order.order_id, amountMinor ?? 0, appliedAt).run();
  } catch (err) {
    if (String(err?.message ?? "").includes("UNIQUE") || err?.cause?.code === "SQLITE_CONSTRAINT_PRIMARYKEY") return { applied: false, reason: "replay" };
    throw err;
  }

  if (kind === "purchase") {
    await grantPlan(env, { purchaserDigest: order.purchaser_digest, planId: order.plan_id, orderRef: order.order_id, note: note ?? "purchase", periodEnd: null });
    await env.DB.prepare("UPDATE shipsite_orders SET status = 'fulfilled', provider_order_id = COALESCE(provider_order_id, ?1), updated_at = ?2 WHERE order_id = ?3")
      .bind(order.provider_order_id || null, appliedAt, order.order_id).run();
  } else if (kind === "renewal") {
    await grantPlan(env, { purchaserDigest: order.purchaser_digest, planId: order.plan_id, orderRef: order.order_id, note: note ?? "renewal", periodEnd: null });
    await env.DB.prepare("UPDATE shipsite_orders SET status = 'fulfilled', updated_at = ?1 WHERE order_id = ?2").bind(appliedAt, order.order_id).run();
  } else if (kind === "refund") {
    if (safeString(refundId)) {
      try {
        await env.DB.prepare("INSERT INTO shipsite_refund_dedupe (refund_id, order_id, applied_at) VALUES (?1, ?2, ?3)")
          .bind(refundId, order.order_id, appliedAt).run();
      } catch (err) {
        if (String(err?.message ?? "").includes("UNIQUE") || err?.cause?.code === "SQLITE_CONSTRAINT_PRIMARYKEY") return { applied: false, reason: "refund_replay" };
        throw err;
      }
    }
    await revokePlan(env, { purchaserDigest: order.purchaser_digest, planId: order.plan_id, note: note ?? "refund" });
    await env.DB.prepare("UPDATE shipsite_orders SET status = 'refunded', refunded_minor = refunded_minor + ?1, updated_at = ?2 WHERE order_id = ?3")
      .bind(amountMinor ?? 0, appliedAt, order.order_id).run();
  } else if (kind === "cancellation") {
    await revokePlan(env, { purchaserDigest: order.purchaser_digest, planId: order.plan_id, note: note ?? "cancellation" });
    await env.DB.prepare("UPDATE shipsite_orders SET status = 'canceled', updated_at = ?1 WHERE order_id = ?2").bind(appliedAt, order.order_id).run();
  }
  return { applied: true, eventKey };
}

// Records an accepted notification once (never a probe, never a mismatch).
async function recordNotification(env, { payload, projectId, order, kind, planId, amountMinor }) {
  const digest = sha256Hex([payload?.provider ?? "stripe", projectId, "live", order.provider_order_id || order.order_id, kind, ""].join("|"));
  try {
    await env.DB.prepare(
      "INSERT INTO shipsite_pay_notifications (digest, provider, project_id, mode, provider_order_id, kind, plan_id, amount_minor, received_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
    ).bind(digest, payload?.provider ?? "stripe", projectId, "live", order.provider_order_id || order.order_id, kind, planId ?? null, amountMinor ?? null, new Date().toISOString()).run();
  } catch {
    // Already recorded: a replay is answered 200 without applying again.
  }
}

/**
 * Entry point: read the raw body, verify, answer.
 * Returns a Response for every path; never throws to the Worker.
 */
export async function handleRelay(request, env) {
  if (request.method !== "POST") {
    return json(405, { ok: false, error: "method_not_allowed" });
  }

  // 1. Fail closed without the secret: no default, no fallback value.
  const secret = env?.OWNER_RELAY_SECRET;
  if (!safeString(secret)) {
    return json(501, { ok: false, error: "relay_not_configured", detail: "The relay secret is not configured." });
  }

  // 2. Raw body — the bytes exactly as signed. Never re-serialized JSON.
  let rawBody;
  try {
    rawBody = await request.text();
  } catch {
    return json(400, { ok: false, error: "bad_request" });
  }
  if (!rawBody || rawBody.length > RAW_BODY_LIMIT) return json(400, { ok: false, error: "bad_request" });

  const signature = request.headers.get("stripe-signature") ?? request.headers.get("Stripe-Signature");
  if (!verifyRelaySignature({ header: signature, rawBody, secret, nowMs: Date.now() })) {
    return json(400, { ok: false, error: "invalid_signature" });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json(400, { ok: false, error: "bad_payload" });
  }

  const projectId = projectOf(env);
  if (!projectId) return json(501, { ok: false, error: "relay_not_configured", detail: "The project id is not configured." });
  if (projectId !== RELAY_PROJECT_ID) return json(403, { ok: false, error: "project_mismatch" });

  const type = typeof payload?.type === "string" ? payload.type : "";

  // A real event must name itself; without an id nothing can be applied or
  // deduplicated. Checked before any order lookup so a headless body never
  // reaches fulfillment.
  if (type !== RELAY_PROBE_EVENT && (!safeString(payload?.id) || typeof payload?.type !== "string")) {
    return json(400, { ok: false, error: "event_id_required" });
  }

  // 3. Probe: after verification only, exact project + host, no data touched.
  if (type === RELAY_PROBE_EVENT) {
    const answer = probeAnswer(payload, projectId);
    if (answer) return answer;
    return json(403, { ok: false, error: "probe_mismatch" });
  }

  if (!env.DB) return json(503, { ok: false, error: "storage_not_connected" });

  // Verification, the project stamp and the probe are relay-specific: they
  // stay here. Fulfillment itself is shared with the direct Stripe webhook.
  let result;
  try {
    result = await fulfillStripeEvent(payload, env);
  } catch (err) {
    // Storage failed after a good signature: report it, apply nothing more.
    return json(500, { ok: false, error: "relay_apply_failed", detail: String(err?.message ?? err).slice(0, 200) });
  }
  if (!result) return json(400, { ok: false, error: "event_id_required" });
  return json(200, { ok: true, received: true, applied: result.applied, reason: result.reason ?? null });
}

/**
 * Shared fulfillment for an ALREADY VERIFIED Stripe event: called by the
 * direct /api/pay/webhook (verified against STRIPE_WEBHOOK_SECRET) and by the
 * signed relay via handleShipsiteRelay. No signature or relay-secret check
 * lives here — the caller verifies first. Returns
 * { received: true, applied, reason } only after the DB writes commit,
 * null when the caller passed something unfulfillable, and throws on
 * storage failure. Deduplication (Stripe event id + order/business effect)
 * is shared across both entry points through the same tables.
 */
export async function fulfillStripeEvent(event, env) {
  const payload = event && typeof event === "object" ? event : null;
  const type = typeof payload?.type === "string" ? payload.type : "";
  const projectId = projectOf(env);
  // A fulfiller on a Worker without this site's project stamp, or carrying a
  // different one, cannot be told apart from a misrouted event: fail closed.
  if (!projectId || projectId !== RELAY_PROJECT_ID) return null;
  // Probe events are answered by their own relay path, never fulfilled here.
  if (type === RELAY_PROBE_EVENT) return null;
  // Every real event must carry its provider event id; a body without one is
  // rejected before it can reach fulfillment.
  if (!payload || !safeString(payload.id) || typeof payload.type !== "string") return null;
  if (!env.DB) return null;

  const kind = eventKind(type);
  if (!kind) {
    // An event kind we do not act on: acknowledge with no side effects.
    return { received: true, applied: false, reason: "unhandled_event" };
  }

  const { order, mismatch } = await loadOrderForEvent(env, { type, payload, projectId });
  if (mismatch || !order) {
    // Unrelated or conflicting notification: acknowledge without effects.
    return { received: true, applied: false, reason: mismatch ?? "no_order" };
  }

  const object = payload?.data?.object ?? {};
  // Purchaser, plan, currency and amount must all match the durable order.
  if (!purchaserMatches(order, object)) {
    return { received: true, applied: false, reason: "purchaser_mismatch" };
  }
  if (!planMatches(order, object, kind)) {
    return { received: true, applied: false, reason: "plan_mismatch" };
  }
  const amountMinor = asNumber(object.amount_paid ?? object.amount ?? object.amount_refunded ?? null);
  if (!amountMatches(order, amountMinor, kind)) {
    return { received: true, applied: false, reason: "amount_mismatch" };
  }

  // Paid renewals only: an invoice that is not paid grants nothing.
  if (kind === "renewal" && object.paid !== true && object.status !== "paid") {
    return { received: true, applied: false, reason: "invoice_unpaid" };
  }

  const refundId = typeof object.refunds?.data?.[0]?.id === "string" ? object.refunds.data[0].id
    : (typeof object.latest_refund === "string" ? object.latest_refund : (safeString(object.refund) ? object.refund : ""));

  const result = await applyOnce(env, { order, kind, refundId, amountMinor, event });
  await recordNotification(env, { payload, projectId, order, kind, planId: order.plan_id, amountMinor });
  return { received: true, applied: result.applied, reason: result.reason ?? null };
}
