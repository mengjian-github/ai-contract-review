// Measures the selling side against the pricing contract as served.
// MEASURE lines, exit 0 only when all bounds hold.
import { readFileSync } from "node:fs";

const URL = process.env.SHIPSITE_URL || "http://localhost:4173";

async function get(path) {
  const res = await fetch(`${URL}${path}`);
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, body: await res.json() };
}

const results = [];
function m(name, ok, value, unit, detail) {
  results.push({ name, ok: Boolean(ok), value, unit, detail: String(detail).slice(0, 140) });
  console.log(`MEASURE ${JSON.stringify({ name, ok: Boolean(ok), value, unit, detail })}`);
}

const status = await get("/api/pay/status");
m("pay status bound", status.ok && status.body.keysBound === true, status.body && status.body.keysBound, "bool", `mode=${status.body && status.body.mode}`);

const plan = await get("/api/pay/plan");
const tiers = plan.ok && plan.body.plans ? plan.body.plans : null;
m("plans served", Array.isArray(tiers) && tiers.length >= 4, tiers && tiers.length, "tiers", tiers ? tiers.map((t) => t.tierId || t.id).join(",") : "none");
if (Array.isArray(tiers)) {
  const ids = new Set(tiers.map((t) => t.tierId || t.id));
  m("plan ids unique", ids.size === tiers.length, ids.size, "ids", [...ids].join(","));
  const free = tiers.find((t) => /free/i.test(t.tierId || t.id) || (t.priceUsd ?? t.amount_usd) === 0);
  m("free tier differs", !free || tiers.length > 1, Boolean(free), "bool", free ? "free tier present" : "no free tier in contract");
  const priced = tiers.filter((t) => (t.priceUsd ?? t.amount_usd) > 0);
  m("paid tiers priced", priced.length >= 3, priced.length, "tiers", priced.map((t) => `${t.tierId || t.id}:$${t.priceUsd ?? t.amount_usd}`).join(" "));
}

// the served pricing page must carry one checkout link per paid tier
const res = await fetch(`${URL}/pricing/`);
const html = await res.text();
const products = (html.match(/data-product="([^"]+)"/g) || []).map((s) => s.replace(/data-product="|"/g, ""));
const unique = [...new Set(products)];
m("checkout links per tier", unique.length >= (Array.isArray(tiers) ? tiers.filter((t) => (t.priceUsd ?? t.amount_usd) > 0).length : 4), unique.length, "links", unique.join(","));
m("plan ids match page", Array.isArray(tiers) ? tiers.filter((t) => (t.priceUsd ?? t.amount_usd) > 0).every((t) => unique.includes(t.tierId || t.id)) : false, true, "bool", "page products ⊇ contract paid tiers");

process.exit(results.every((r) => r.ok) ? 0 : 1);
