import Stripe from "stripe";
const key = process.env.SHIPSITE_SECRET_PAYMENT_TEST_SECRET_KEY;
if (!key || !key.startsWith("sk_test_")) { console.error("no test key"); process.exit(1); }
const s = new Stripe(key);
const project = process.env.SHIPSITE_PROJECT_ID || "prj_55e7882c-3f3";
const meta = (tier) => ({ shipsite_project_id: project, shipsite_tier_id: tier });
const want = [
  { tier: "pro", amount: 600, interval: "month", recurring: true },
  { tier: "pro", amount: 1200, interval: "month", recurring: true },
  { tier: "pro-annual", amount: 12000, interval: "year", recurring: true },
  { tier: "studio", amount: 2900, interval: "month", recurring: true },
  { tier: "studio-annual", amount: 29000, interval: "year", recurring: true },
  { tier: "pack-5", amount: 900, interval: null, recurring: false },
];
// existing products (both modes possible under test key? test key sees test-mode objects)
const products = await s.products.list({ limit: 100, expand: ["data.default_price"] });
console.log("products:", products.data.length);
const prices = await s.prices.list({ limit: 100, expand: ["data.product"] });
const out = [];
for (const w of want) {
  let prod = products.data.find((p) => p.metadata?.shipsite_project_id === project && p.metadata?.shipsite_tier_id === w.tier && (w.recurring ? (p.default_price?.unit_amount === w.amount && p.default_price?.recurring?.interval === w.interval) : true));
  // find a price matching amount+interval+tier on some product of this project
  const price = prices.data.find((pr) => {
    const p = pr.product && typeof pr.product === "object" ? pr.product : null;
    if (!p || p.metadata?.shipsite_project_id !== project) return false;
    if (p.metadata?.shipsite_tier_id !== w.tier) return false;
    if (pr.unit_amount !== w.amount) return false;
    if (w.recurring) return !!pr.recurring && pr.recurring.interval === w.interval;
    return !pr.recurring;
  });
  if (price) { out.push({ ...w, price: price.id, product: typeof price.product === "object" ? price.product.id : price.product, created: "reused" }); continue; }
  if (!prod) {
    const nm = w.tier === "pack-5" ? "5-Check Credit Pack" : (w.tier.endsWith("-annual") ? w.tier.replace("-annual","") + " (billed yearly)" : w.tier.charAt(0).toUpperCase()+w.tier.slice(1));
    const pc = { name: nm + " — AI Contract Review", metadata: meta(w.tier) };
    if (!w.recurring) pc.unit_label = "checks";
    prod = await s.products.create(pc);
  }
  const np = await s.prices.create({ product: prod.id, unit_amount: w.amount, currency: "usd",
    ...(w.recurring ? { recurring: { interval: w.interval } } : {}),
    metadata: meta(w.tier) });
  out.push({ ...w, price: np.id, product: prod.id, created: "new" });
}
console.log(JSON.stringify(out, null, 2));
