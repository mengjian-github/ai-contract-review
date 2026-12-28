import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  PRICING_PLANS,
  priceForPeriod,
  agreedAmountMinor,
  checkoutMetadata,
  stripeMetadataPlacement,
} from "../backend/pay-fulfill.mjs";

// The fixture lives in the git-ignored plan folder; when absent, skip its shape checks.
const planPath = new URL("../.shipsite/plan/offline-checkout.json", import.meta.url);
const hasFixture = existsSync(planPath);
const plan = hasFixture
  ? JSON.parse(readFileSync(planPath, "utf8"))
  : { offlineOnly: true, reject: ["missing_price", "unknown_plan", "wrong_interval"], plans: [] };

// Local harness only: no network, no credentials, no hosted-checkout claim.
assert.equal(plan.offlineOnly, true, "offline-checkout.json must be offlineOnly");
assert.deepEqual(
  plan.reject,
  ["missing_price", "unknown_plan", "wrong_interval"],
  "plan lists the three rejection classes"
);
const offlinePlans = Array.isArray(plan.plans) ? plan.plans : [];
assert.deepEqual(offlinePlans, [], "empty plans: rejection tests only, no hosted checkout claims");

// ---- mock provider: captures requests in-process, never performs a network call ----
function mockProvider() {
  const requests = [];
  return {
    requests,
    createCheckout(req) {
      requests.push(req);
      return { id: "cs_test_mock_1", ...req, url: "https://pay.invalid/mock" };
    },
  };
}

// Exact mapping for every approved plan period (the catalog's own periods).
const cases = [
  { plan: "plus", period: "monthly", amount_minor: 1200, interval: "monthly" },
  { plan: "plus-annual", period: "yearly", amount_minor: 12000, interval: "yearly" },
  { plan: "single-review", period: "one-time", amount_minor: 1900, interval: "one-time" },
];

function mapPlanToRequest(provider, planId, period, { intro = false } = {}) {
  if (!PRICING_PLANS[planId]) throw new Error("unknown_plan");
  const price = priceForPeriod(planId, period);
  if (!price) throw new Error("missing_price");
  const amount = agreedAmountMinor(planId, { intro });
  if (amount == null) throw new Error("missing_price");
  const metadata = checkoutMetadata({ projectId: PROJECT, planId, orderId: `ord_test_${planId}` });
  const mode = price.interval === "one-time" ? "payment" : "subscription";
  return provider.createCheckout({
    plan: planId,
    period,
    amount_minor: amount,
    currency: price.currency,
    interval: PRICING_PLANS[planId].period,
    mode,
    ...stripeMetadataPlacement({ mode, metadata }),
  });
}

const PROJECT = "prj_test_project";

test("approved prices are unchanged", () => {
  assert.equal(priceForPeriod("plus", "monthly")?.amount_minor, 1200);
  assert.equal(priceForPeriod("plus-annual", "yearly")?.amount_minor, 12000);
  assert.equal(priceForPeriod("single-review", "one-time")?.amount_minor, 1900);
  assert.equal(PRICING_PLANS.plus.introUsd, 1, "intro price is the approved $1");
  assert.equal(agreedAmountMinor("plus", { intro: true }), 100, "first period at the intro price");
  assert.equal(agreedAmountMinor("plus", {}), 1200, "renewal at the approved price");
  assert.equal(priceForPeriod("free", "monthly"), null, "free never checks out");
});

test("exact mapping captured by the mock provider (no network)", () => {
  const provider = mockProvider();
  for (const c of cases) {
    const req = mapPlanToRequest(provider, c.plan, c.period);
    assert.equal(req.plan, c.plan);
    assert.equal(req.period, c.period);
    assert.equal(req.amount_minor, c.amount_minor);
    assert.equal(req.currency, priceForPeriod(c.plan, c.period).currency);
    assert.equal(req.interval, c.interval);
    assert.equal(provider.requests.length, cases.indexOf(c) + 1);
    const md = {
      shipsite_project_id: PROJECT,
      shipsite_plan: c.plan,
      shipsite_tier_id: c.plan,
      order_id: `ord_test_${c.plan}`,
      shipsite_order_id: `ord_test_${c.plan}`,
    };
    assert.deepEqual(req.metadata, md, "session metadata carries the project, order and tier stamp");
    if (req.mode === "subscription") {
      assert.deepEqual(req.subscription_data?.metadata, md, "subscription carries the same stamp");
      assert.equal(req.payment_intent_data, undefined, "no payment_intent_data on a subscription");
    } else {
      assert.deepEqual(req.payment_intent_data?.metadata, md, "one-off payment carries the same stamp");
      assert.equal(req.subscription_data, undefined, "no subscription_data on a one-off payment");
    }
  }
  assert.equal(provider.requests.length, cases.length);
});

test("unknown plan is rejected and never reaches the provider", () => {
  const provider = mockProvider();
  assert.throws(() => mapPlanToRequest(provider, "enterprise", "month"), /unknown_plan/);
  assert.equal(provider.requests.length, 0);
});

test("wrong period is rejected and never reaches the provider", () => {
  const provider = mockProvider();
  assert.throws(() => mapPlanToRequest(provider, "plus", "yearly"), /missing_price/);
  assert.throws(() => mapPlanToRequest(provider, "plus-annual", "monthly"), /missing_price/);
  assert.throws(() => mapPlanToRequest(provider, "single-review", "monthly"), /missing_price/);
  assert.equal(provider.requests.length, 0);
});

test("missing price is rejected and never reaches the provider", () => {
  const provider = mockProvider();
  assert.throws(() => mapPlanToRequest(provider, "free", "monthly"), /missing_price/);
  assert.throws(() => mapPlanToRequest(provider, "plus", "quarterly"), /missing_price/);
  assert.equal(provider.requests.length, 0);
});

test("the project stamp rides on every captured checkout", () => {
  const provider = mockProvider();
  mapPlanToRequest(provider, "plus", "monthly");
  const meta = provider.requests[0].metadata;
  assert.equal(meta.shipsite_plan, "plus");
  assert.equal(meta.shipsite_project_id, PROJECT);
  assert.ok(String(meta.shipsite_order_id).startsWith("ord_test_"));
});
