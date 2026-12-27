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
import { PRICING_PLANS, purchaserDigestOf } from "./pay-fulfill.mjs";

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

function sha256Hex(value) {
  return createHmac("sha256", "shipsite-purchaser").update(value, "utf8").digest("hex");
}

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

const keyOf = v=>typeof v==='string'? v : v?.id;
const endpointKey = env => env.SHIPSITE_ENVIRONMENT==='production' ? env.PAYMENT_SECRET_KEY :
  env.SHIPSITE_ENVIRONMENT==='preview' ? env.PAYMENT_TEST_SECRET_KEY : null;
const strict=(ok,why)=>{if(!ok)throw new Error(why)};
const ignored=(reason)=>({received:true,applied:false,reason});
function linePrice(line){return keyOf(line?.price) || line?.pricing?.price_details?.price}
async function providerGet(env,path) {
  const key=endpointKey(env);
  strict(key && (env.SHIPSITE_ENVIRONMENT==='production' ? /^(?:sk|rk)_live_/ : /^(?:sk|rk)_test_/).test(key),'provider_not_ready');
  const r=await fetch('https://api.stripe.com/v1/'+path,{headers:{authorization:'Bearer '+key},redirect:'manual'});
  strict(r.ok,'provider_read_failed');
  return r.json();
}
async function verifyHosted(env,o,obj,meta,plan,live) {
  strict(obj.object==='checkout.session' && obj.id===o.provider_checkout_id && /^cs_[a-zA-Z0-9_]+$/.test(obj.id) &&
    obj.client_reference_id===o.order_id && obj.mode===plan.mode,'session_mismatch');
  strict(obj.amount_total===o.amount_minor && obj.currency===o.currency.toLowerCase(),'amount_mismatch');
  const session=await providerGet(env,'checkout/sessions/'+obj.id+'?expand[]=line_items&expand[]=subscription');
  const entries=session.line_items;
  strict(session.id===obj.id && session.payment_status==='paid' && session.status==='complete' &&
    session.mode===plan.mode && session.livemode===live && session.amount_total===obj.amount_total &&
    session.currency===obj.currency && session.client_reference_id===o.order_id &&
    session.metadata?.shipsite_order_id===o.order_id && session.metadata?.shipsite_project_id===o.project_id &&
    session.metadata?.shipsite_buyer_link===meta.shipsite_buyer_link && session.metadata?.shipsite_tier_id===o.plan_id &&
    entries?.data?.length===1 && entries.has_more===false && entries.data[0].quantity===1 &&
    linePrice(entries.data[0])===o.provider_price_id,'unconfirmed_checkout');
  const base=Math.round(plan.priceUsd*100), discount=base-obj.amount_total;
  strict(session.amount_subtotal===base && discount>=0 && (!discount ||
    (plan.introUsd!=null && obj.amount_total===Math.round(plan.introUsd*100) && session.total_details?.amount_discount===discount)),'unexpected_discount');
  // The buyer email the provider itself recorded — the only source this site
  // trusts for later purchase-restore matching. Never the browser's claim.
  const email=(session.customer_details?.email ?? session.customer_email ?? '').trim().toLowerCase()||null;
  if(plan.mode==='payment'){
    const ref=keyOf(obj.payment_intent);
    strict(typeof ref==='string' && /^pi_[\w]+$/.test(ref) && keyOf(session.payment_intent)===ref,'intent');
    return {ref,until:null,email};
  }
  const sub=session.subscription;
  const item=sub?.items?.data?.[0];
  const until=Number(sub?.current_period_end || item?.current_period_end);
  strict(typeof sub?.id==='string' && /^sub_\w+$/.test(sub.id) && sub.id===keyOf(obj.subscription) &&
    sub.livemode===live && sub.status==='active' && sub.items?.data?.length===1 &&
    item?.quantity===1 && linePrice(item)===o.provider_price_id &&
    sub.metadata?.shipsite_project_id===o.project_id && sub.metadata?.shipsite_order_id===o.order_id &&
    Number.isSafeInteger(until)&&until*1000>Date.now(),'subscription');
  return {ref:sub.id,until:new Date(until*1000).toISOString(),email};
}
async function settleVerified(env,order,kind,ref,until,amount,event,email=null) {
  const db=env.DB,paid=kind==='purchase'||kind==='renewal';
  const o=order, stamp=new Date().toISOString(), id=event.id;
  const stage=paid?'fulfilled':kind==='refund'?'refunded':'canceled';
  const item=kind==='renewal'?event.data.object.id:'';
  const key=[o.project_id,o.provider,o.order_id,kind,item].join('|');
  const link=db.prepare("SELECT * FROM shipsite_applied_events WHERE event_key=?").bind(key);
  const prior=await link.first();
  const existing=await db.prepare("SELECT * FROM shipsite_plan_grants WHERE purchaser_digest=? AND plan_id=?").bind(o.purchaser_digest,o.plan_id).first();
  if(['refunded','canceled'].includes(o.status)&&paid)return ignored('order_closed');
  if(o.provider_order_id && o.provider_order_id!==ref)throw Error('reference_changed');
  if(prior){
    strict(prior.plan_id===o.plan_id && prior.order_id===o.order_id && prior.amount_minor===amount,'receipt_mismatch');
    if(o.status===stage && (!paid || existing?.status==='active' && existing.order_id===o.order_id))return ignored('already_applied');
  }
  if(existing && existing.order_id!==o.order_id && existing.status==='active' && (!existing.period_end || existing.period_end>stamp) && paid)
    throw Error('earlier_active_order');
  if(paid && existing?.status==='revoked' && existing.order_id===o.order_id)return ignored('revoked');
  if(paid && o.refunded_minor>=o.amount_minor)return ignored('already_refunded');
  const group=[];
  group.push(db.prepare("UPDATE shipsite_orders SET status=?,provider_order_id=coalesce(provider_order_id,?),buyer_email=coalesce(buyer_email,?),updated_at=?,refunded_minor=CASE WHEN ?='refunded' THEN ? ELSE refunded_minor END WHERE order_id=? AND project_id=? AND mode=? AND status=? AND (provider_order_id IS NULL OR provider_order_id=?) AND provider_checkout_id=? AND purchaser_digest=? AND amount_minor=? AND provider_price_id=? AND plan_id=? AND currency=?")
    .bind(stage,ref,email,stamp,stage,amount,o.order_id,o.project_id,o.mode,o.status,ref,o.provider_checkout_id,o.purchaser_digest,o.amount_minor,o.provider_price_id,o.plan_id,o.currency));
  group.push(db.prepare("INSERT INTO shipsite_applied_events(event_key,plan_id,order_id,amount_minor,applied_at) SELECT 'guard',NULL,NULL,0,'' WHERE changes()<>1"));
  if(paid)group.push(db.prepare("INSERT INTO shipsite_plan_grants(purchaser_digest,plan_id,status,granted_at,period_end,order_id,note) VALUES(?,?,'active',?,?,?,?) ON CONFLICT(purchaser_digest,plan_id) DO UPDATE SET status='active',granted_at=CASE WHEN order_id=excluded.order_id THEN granted_at ELSE excluded.granted_at END,period_end=CASE WHEN order_id=excluded.order_id AND period_end>excluded.period_end THEN period_end ELSE excluded.period_end END,revoked_at=NULL,order_id=excluded.order_id,note=excluded.note WHERE (order_id=excluded.order_id AND status='active') OR (order_id<>excluded.order_id AND (status='revoked' OR period_end<=excluded.granted_at))")
    .bind(o.purchaser_digest,o.plan_id,stamp,until,o.order_id,kind));
  else group.push(db.prepare("UPDATE shipsite_plan_grants SET status='revoked',revoked_at=?,note=? WHERE purchaser_digest=? AND plan_id=? AND order_id=?").bind(stamp,kind,o.purchaser_digest,o.plan_id,o.order_id));
  if(paid)group.push(db.prepare("INSERT INTO shipsite_applied_events(event_key,plan_id,order_id,amount_minor,applied_at) SELECT 'guard',NULL,NULL,0,'' WHERE changes()<>1"));
  group.push(db.prepare("INSERT INTO shipsite_applied_events(event_key,event_id,plan_id,order_id,amount_minor,applied_at) VALUES(?,?,?,?,?,?) ON CONFLICT(event_key) DO UPDATE SET applied_at=excluded.applied_at WHERE order_id=excluded.order_id AND plan_id=excluded.plan_id AND amount_minor=excluded.amount_minor")
    .bind(key,id,o.plan_id,o.order_id,amount,stamp));
  group.push(db.prepare("INSERT INTO shipsite_applied_events(event_key,plan_id,order_id,amount_minor,applied_at) SELECT 'guard',NULL,NULL,0,'' WHERE changes()<>1"));
  const digest=sha256Hex([o.provider,o.project_id,o.mode,ref,key].join('|'));
  group.push(db.prepare("INSERT INTO shipsite_pay_notifications(digest,provider,project_id,mode,provider_order_id,kind,plan_id,amount_minor,received_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(digest) DO NOTHING")
    .bind(digest,o.provider,o.project_id,o.mode,ref,kind,o.plan_id,amount,stamp));
  const results=await db.batch(group);
  strict(results?.length===group.length&&results.every(r=>r.success===true),'db_commit');
  return {received:true,applied:true};
}


export async function fulfillStripeEvent(event,env) {
  const project=projectOf(env), model=eventKind(event?.type);
  if(!project || project!==RELAY_PROJECT_ID || !event?.id || !env.DB)return null;
  if(!model)return ignored('not_supported');
  const obj=event?.data?.object;
  const live=env.SHIPSITE_ENVIRONMENT==='production';
  strict((live||env.SHIPSITE_ENVIRONMENT==='preview') && event.livemode===live && obj?.livemode===live,'environment');
  if(model==='purchase'&&(obj.payment_status==='unpaid'||obj.payment_status==='no_payment_required'))return ignored('payment_pending');
  if(model==='purchase')strict(obj.payment_status==='paid'&&obj.status==='complete','unconfirmed');
  const stamps=[obj.metadata,obj.subscription_details?.metadata,obj.parent?.subscription_details?.metadata].filter(m=>m?.shipsite_project_id);
  const meta=stamps[0];
  if(!meta || meta.shipsite_project_id!==project)return ignored('unrelated');
  strict(typeof meta.shipsite_order_id==='string' && stamps.every(m=>m.shipsite_project_id===project&&m.shipsite_order_id===meta.shipsite_order_id&&m.order_id===meta.shipsite_order_id&&m.shipsite_plan===meta.shipsite_plan&&m.shipsite_tier_id===meta.shipsite_plan),'metadata_conflict');
  const order=await env.DB.prepare("SELECT * FROM shipsite_orders WHERE project_id=? AND provider='stripe' AND mode=? AND order_id=?").bind(project,live?'live':'test',meta.shipsite_order_id).first();
  strict(order && order.provider_checkout_id && order.purchaser_digest && order.plan_id===meta.shipsite_plan && order.provider_price_id && order.amount_minor>0,'order_mismatch');
  const verifiedLink=await purchaserDigestOf("receipt:"+[order.project_id,order.order_id,order.plan_id,order.provider_price_id,order.amount_minor,order.purchaser_digest].join("|"),null);
  strict(stamps.every(stamp=>stamp.shipsite_buyer_link===verifiedLink),"subject_changed");
  const plan=PRICING_PLANS[order.plan_id];
  strict(plan && plan.mode && order.currency===plan.currency && order.period===plan.period &&
    order.price_kind===(plan.mode==='payment'?'payment_intent':'subscription') &&
    Number.isSafeInteger(order.amount_minor) && [plan.priceUsd,plan.introUsd].some(x=>x && Math.round(x*100)===order.amount_minor),'order_terms');
  if(model==='purchase'){
    const result=await verifyHosted(env,order,obj,meta,plan,live);
    return settleVerified(env,order,model,result.ref,result.until,obj.amount_total,event,result.email);
  }
  const ref=order.provider_order_id;
  if(!ref && model!=='refund')throw Error('wait_for_checkout');
  if(model==='renewal'){
    strict(order.status==='fulfilled'&&obj.status==='paid'&&obj.paid!==false&&obj.currency===plan.currency.toLowerCase()&&
      plan.mode==='subscription'&&ref===keyOf(obj.subscription||obj.parent?.subscription_details?.subscription),'invoice_unpaid');
    const lines=obj.lines?.data;
    strict(lines?.length===1&&linePrice(lines[0])===order.provider_price_id,'invoice_price');
    if(obj.billing_reason==='subscription_create' && obj.amount_paid===order.amount_minor)return ignored('initial_invoice');
    strict(obj.billing_reason==='subscription_cycle'&&obj.amount_paid===Math.round(plan.priceUsd*100)&&
      Number.isSafeInteger(lines[0].period?.end)&&lines[0].period.end*1000>Date.now(),'renewal_terms');
    return settleVerified(env,order,model,ref,new Date(lines[0].period.end*1000).toISOString(),obj.amount_paid,event);
  }
  if(model==='cancellation'){
    strict(obj.id===ref && plan.mode==='subscription' && obj.status==='canceled','subscription_mismatch');
    return settleVerified(env,order,model,ref,null,0,event);
  }
  if(model==='refund'){
    if(obj.object!=='charge')return ignored('await_confirmed_refund');
    strict(obj.paid===true && obj.currency===order.currency.toLowerCase() && obj.amount>0 && Number.isSafeInteger(obj.amount_refunded) &&
      obj.amount_refunded>=0 && obj.amount_refunded<=obj.amount,'refund_mismatch');
    const refundRef=keyOf(obj.payment_intent);
    let owned;
    if(plan.mode==='payment'){
      strict(obj.amount===order.amount_minor && refundRef&&/^pi_\w+$/.test(refundRef),'intent_mismatch');
      if(!ref){
        const payment=await providerGet(env,'checkout/sessions/'+order.provider_checkout_id);
        strict(payment.id===order.provider_checkout_id && payment.client_reference_id===order.order_id &&
          payment.livemode===live && payment.amount_total===obj.amount && payment.currency===obj.currency && keyOf(payment.payment_intent)===refundRef,'unlinked_refund');
      }
      owned=refundRef;
    }else{
      const invoice=keyOf(obj.invoice);
      strict(invoice && /^in_\w+$/.test(invoice) && !!ref,'unlinked_invoice');
      const original=await providerGet(env,'invoices/'+invoice);
      strict(original.id===invoice && original.livemode===live && original.currency===obj.currency && keyOf(original.payment_intent)===refundRef &&
        original.amount_paid===obj.amount && keyOf(original.subscription||original.parent?.subscription_details?.subscription)===ref &&
        original.lines?.data?.length===1&&linePrice(original.lines.data[0])===order.provider_price_id,'invoice_refund_mismatch');
      const ends=original.lines.data[0].period?.end;
      const current=await env.DB.prepare("SELECT period_end FROM shipsite_plan_grants WHERE purchaser_digest=? AND plan_id=? AND order_id=?").bind(order.purchaser_digest,order.plan_id,order.order_id).first();
      strict(current?.period_end&&Number.isSafeInteger(ends)&&Date.parse(current.period_end)===ends*1000,'refund_period_mismatch');
      owned=ref;
    }
    strict(!ref||owned===ref,'foreign_refund');
    if(obj.amount_refunded!==obj.amount||obj.refunded!==true)return ignored('partial_refund');
    return settleVerified(env,order,model,owned,null,obj.amount_refunded,event);
  }
  return ignored('unsupported');
}
