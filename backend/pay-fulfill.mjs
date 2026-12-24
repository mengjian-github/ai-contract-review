// Fulfillment shared by the direct Stripe webhook and the signed relay
// (backend/pay-relay.mjs): one plan catalog, one durable entitlement table
// and one idempotent grant/revoke, so no path can apply the same payment
// twice or grant anything a different path has not verified.
//
// The catalog mirrors the approved pricing contract (content/pricing.json).
// Intro prices are never re-derivable from an event: the order saves the
// amount the buyer actually agreed to at checkout, and renewal checks use
// it — a promotion code's restriction is the provider's business.

export const PRICING_PLANS = {
  free: {
    tierId: "free", name: "Free", priceUsd: 0, period: "lifetime",
    reviewUnit: "lifetime", deepReviews: 0, currency: "USD", mode: null, priceKind: null,
  },
  plus: {
    tierId: "plus", name: "Plus", priceUsd: 12, introUsd: 1, period: "monthly",
    reviewUnit: "billing month", deepReviews: 10, currency: "USD",
    mode: "subscription", priceKind: "recurring_monthly",
  },
  "plus-annual": {
    tierId: "plus-annual", name: "Plus, yearly", priceUsd: 120, period: "yearly",
    reviewUnit: "billing month", deepReviews: 10, currency: "USD",
    mode: "subscription", priceKind: "recurring_yearly",
  },
  "single-review": {
    tierId: "single-review", name: "Single Review", priceUsd: 19, period: "one-time",
    reviewUnit: "lifetime", deepReviews: 1, currency: "USD",
    mode: "payment", priceKind: "one_time",
  },
};

export const PLAN_IDS = Object.keys(PRICING_PLANS);

// The price mode a tier is sold in: one-time packs take a PaymentIntent
// ("payment"), every recurring plan a subscription ("subscription").
export function priceModeForPlan(planId) {
  const plan = PRICING_PLANS[planId];
  return plan ? plan.mode : null;
}

// The catalog id checkout charges with, saved on the durable order.
export function priceKindForPlan(planId) {
  const plan = PRICING_PLANS[planId];
  return plan ? plan.priceKind : null;
}

function periodOf(planId) {
  const plan = PRICING_PLANS[planId];
  return plan ? plan.period : null;
}

// The approved amount and currency for a tier's period, in minor units.
// Period and amount are always read from the catalog — never from an event.
export function priceForPeriod(planId, period) {
  const plan = PRICING_PLANS[planId];
  if (!plan || plan.period !== period) return null;
  if (!plan.priceUsd || !plan.currency) return null;
  return { currency: plan.currency, amount_minor: Math.round(plan.priceUsd * 100) };
}

// What the buyer agreed to pay for one period: the intro price for a
// first-time buyer's first period, the approved price afterwards.
// `agreedMinor` (saved on the order at checkout) wins when present so a
// first-period price is honored for exactly one period.
export function agreedAmountMinor(planId, { intro = false, agreedMinor = null } = {}) {
  const plan = PRICING_PLANS[planId];
  if (!plan || !plan.priceUsd) return null;
  if (agreedMinor !== null && Number.isFinite(agreedMinor) && agreedMinor > 0) return Math.round(agreedMinor);
  return Math.round((intro && plan.introUsd != null ? plan.introUsd : plan.priceUsd) * 100);
}

function sha256Hex(value) {
  // Global WebCrypto is available in Workers and in Node >= 18.
  const bytes = new TextEncoder().encode(String(value));
  return crypto.subtle.digest("SHA-256", bytes).then((buf) =>
    Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join(""),
  );
}

// The purchaser a durable order is bound to. Anonymous buyers are bound to
// their signed-in account when there is one, else to their guest session —
// never to anything the browser claims about a plan.
export function purchaserDigestOf(accountId, guestToken) {
  const raw = typeof accountId === "string" && accountId ? `account:${accountId}`
    : typeof guestToken === "string" && guestToken ? `guest:${guestToken}`
    : null;
  return raw ? sha256Hex(raw) : Promise.resolve(null);
}

function uniqueViolation(err) {
  const message = String(err?.message ?? err ?? "");
  return message.includes("UNIQUE") || message.includes("SQLITE_CONSTRAINT_PRIMARYKEY") || err?.cause?.code === "SQLITE_CONSTRAINT_PRIMARYKEY";
}

async function insertAppliedEvent(env, eventKey, eventId, planId, orderRef) {
  await env.DB.prepare(
    "INSERT INTO shipsite_applied_events (event_key, event_id, plan_id, order_id, amount_minor, applied_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
  ).bind(eventKey, eventId ?? null, planId, orderRef ?? null, 0, new Date().toISOString()).run();
}

// Grant a plan once. `eventKey` is the caller's idempotency key (order +
// kind + refund id); a repeat answers {applied:false, reason:"replay"} and
// writes nothing. Entitlement rows are keyed by (purchaser, plan), so a
// renewal re-grants the same row instead of stacking a second one.
export async function grantPlan(env, { purchaserDigest, planId, orderRef = null, eventId = null, eventKey = null, periodEnd = null, note = null }) {
  if (!env?.DB) return { applied: false, reason: "storage_not_connected" };
  if (!purchaserDigest || !planId || !PRICING_PLANS[planId]) return { applied: false, reason: "invalid_grant" };

  if (eventKey) {
    try {
      await insertAppliedEvent(env, eventKey, eventId, planId, orderRef);
    } catch (err) {
      if (uniqueViolation(err)) return { applied: false, reason: "replay" };
      throw err;
    }
  }

  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO shipsite_plan_grants (purchaser_digest, plan_id, status, granted_at, period_end, order_id, note)
     VALUES (?1, ?2, 'active', ?3, ?4, ?5, ?6)
     ON CONFLICT(purchaser_digest, plan_id) DO UPDATE SET
       status = 'active',
       granted_at = CASE WHEN shipsite_plan_grants.status = 'active' THEN shipsite_plan_grants.granted_at ELSE excluded.granted_at END,
       period_end = excluded.period_end,
       order_id = excluded.order_id,
       note = excluded.note`,
  ).bind(purchaserDigest, planId, now, periodEnd, orderRef, note).run();

  return { applied: true, eventKey };
}

// Revoke a plan (refund, cancellation). Idempotent by eventKey like grantPlan.
export async function revokePlan(env, { purchaserDigest, planId, orderRef = null, eventId = null, eventKey = null, note = null }) {
  if (!env?.DB) return { applied: false, reason: "storage_not_connected" };
  if (!purchaserDigest || !planId) return { applied: false, reason: "invalid_revoke" };

  if (eventKey) {
    try {
      await insertAppliedEvent(env, eventKey, eventId, planId, orderRef);
    } catch (err) {
      if (uniqueViolation(err)) return { applied: false, reason: "replay" };
      throw err;
    }
  }

  await env.DB.prepare(
    "UPDATE shipsite_plan_grants SET status = 'revoked', revoked_at = ?1, note = ?2 WHERE purchaser_digest = ?3 AND plan_id = ?4",
  ).bind(new Date().toISOString(), note ?? null, purchaserDigest, planId).run();

  return { applied: true, eventKey };
}

// Restores an entitlement from local data (no provider, no network): a
// durable order for this purchaser that is fulfilled and not refunded, or a
// grant row the server itself wrote, re-activates the plan. Used when the
// buyer comes back after an outage; never trusts a browser claim.
export async function restoreEntitlement(env, { purchaserDigest, planId }) {
  if (!env?.DB || !purchaserDigest || !planId || !PRICING_PLANS[planId]) return false;
  const order = await env.DB.prepare(
    "SELECT order_id FROM shipsite_orders WHERE purchaser_digest = ?1 AND plan_id = ?2 AND status = 'fulfilled' ORDER BY created_at DESC LIMIT 1",
  ).bind(purchaserDigest, planId).first();
  if (order) {
    await env.DB.prepare(
      `INSERT INTO shipsite_plan_grants (purchaser_digest, plan_id, status, granted_at, order_id, note)
       VALUES (?1, ?2, 'active', ?3, ?4, 'restored_offline')
       ON CONFLICT(purchaser_digest, plan_id) DO UPDATE SET status = 'active', revoked_at = NULL, note = 'restored_offline'`,
    ).bind(purchaserDigest, planId, new Date().toISOString(), order.order_id).run();
    return true;
  }
  const grant = await env.DB.prepare(
    "SELECT status FROM shipsite_plan_grants WHERE purchaser_digest = ?1 AND plan_id = ?2 LIMIT 1",
  ).bind(purchaserDigest, planId).first();
  if (grant && grant.status === "active") return true;
  if (grant) {
    await env.DB.prepare(
      "UPDATE shipsite_plan_grants SET status = 'active', revoked_at = NULL, note = 'restored_offline' WHERE purchaser_digest = ?1 AND plan_id = ?2",
    ).bind(purchaserDigest, planId).run();
    return true;
  }
  return false;
}

export async function getGrant(env, purchaserDigest, planId) {
  if (!env?.DB || !purchaserDigest || !planId) return null;
  return env.DB.prepare(
    "SELECT * FROM shipsite_plan_grants WHERE purchaser_digest = ?1 AND plan_id = ?2 LIMIT 1",
  ).bind(purchaserDigest, planId).first();
}

// The durable order row checkout persists before the provider redirect is
// sent. Nothing is granted here: only a verified provider notification is.
export async function saveOrder(env, order) {
  if (!env?.DB) throw new Error("storage_not_connected");
  await env.DB.prepare(
    `INSERT INTO shipsite_orders
       (order_id, project_id, plan_id, mode, provider, currency, amount_minor, period, price_kind,
        price_id, provider_checkout_id, provider_order_id, session_id, purchaser_digest, account_id,
        guest_session, status, provider_created_at, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?18)
     ON CONFLICT(order_id) DO NOTHING`,
  ).bind(
    order.order_id, order.project_id, order.plan_id, order.mode, order.provider, order.currency,
    order.amount_minor, order.period, order.price_kind, order.price_id ?? null,
    order.provider_checkout_id ?? null, order.session_id ?? null, order.purchaser_digest,
    order.account_id ?? null, order.guest_session ?? null, order.status ?? "pending",
    order.provider_created_at ?? null, order.created_at ?? new Date().toISOString(),
  ).run();
}

// The project stamp checkout puts on the provider session, so every later
// notification can be matched to this project and no other's.
export function checkoutMetadata({ projectId, planId, orderId, accountId = null }) {
  return {
    shipsite_project_id: projectId,
    shipsite_plan: planId,
    shipsite_tier_id: planId,
    order_id: orderId,
    shipsite_order_id: orderId,
    ...(accountId ? { shipsite_account_id: accountId } : {}),
  };
}

// Where the stamp rides on a Stripe Checkout Session: subscriptions carry it
// under subscription_data (it reaches the created Subscription), one-off
// payments under payment_intent_data (it reaches the PaymentIntent), and the
// session itself always under metadata.
export function stripeMetadataPlacement({ mode, metadata }) {
  const base = { metadata };
  if (mode === "subscription") return { ...base, subscription_data: { metadata } };
  if (mode === "payment") return { ...base, payment_intent_data: { metadata } };
  return base;
}
