// Offline checkout harness — the plan's offline-checkout.json says
// {"offlineOnly":true,"plans":[],"reject":["missing_price","unknown_plan","wrong_interval"]},
// so it runs rejection tests only (no approved plans in the fixture, so no
// mapping can be asserted) and proves the guest restore path with mock
// fixtures: the entitlement must come back on another device from the same
// verified Google identity, matched server-side by email — never granted
// from a return URL. A mock provider stands in for Stripe; global fetch is
// replaced by a thrower so any attempt at network fails the run.
//   node scripts/offline-checkout.test.mjs
import { handleCheckout, handleRestore, verifiedGrant } from "../backend/pay-checkout.mjs";
import { priceForPeriod } from "../backend/pay-fulfill.mjs";

const realFetch = globalThis.fetch;
let networkTries = 0;
globalThis.fetch = (...args) => { networkTries++; throw new Error(`network attempted in offline test: ${args[0]}`); };

let failed = 0;
function assert(ok, name, detail = "") {
  if (ok) console.log(`ok   ${name}`);
  else { failed++; console.log(`FAIL ${name} ${detail}`); }
}

// ---- Mock D1: the few statements the pay code issues, against fixtures. ----
function mockDB() {
  const sessions = []; // {id, token_hash, user_sub, user_email, expires_at}
  const users = [];    // {id, email}
  const orders = [];   // orders rows
  const grants = [];   // {purchaser_digest, plan_id, status, granted_at, order_id, note, period_end}
  return {
    sessions, users, orders, grants,
    prepare(sql) {
      const q = sql.replace(/\s+/g, " ");
      return {
        bind(...args) {
          const first = async () => {
            if (/FROM shipsite_sessions WHERE token_hash/.test(q)) {
              const s = sessions.find((r) => r.token_hash === args[0] && Date.parse(r.expires_at) > Date.now());
              return s ? { id: s.id, user_sub: s.user_sub, expires_at: s.expires_at } : null;
            }
            if (/SELECT s\.user_email, u\.email AS u_email FROM shipsite_sessions s LEFT JOIN shipsite_users u/.test(q)) {
              const s = sessions.find((r) => r.id === args[0]);
              if (!s) return null;
              const u = users.find((r) => r.id === s.user_id);
              return { user_email: s.user_email ?? null, u_email: u?.email ?? null };
            }
            if (/FROM shipsite_orders WHERE status = 'fulfilled' AND buyer_email/.test(q)) {
              const [email, project, mode] = args;
              const o = orders.filter((r) => r.status === "fulfilled" && r.buyer_email === email && r.project_id === project && r.mode === mode && r.provider === "stripe" && r.plan_id)
                .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
              return o ? { order_id: o.order_id, plan_id: o.plan_id, period: o.period ?? null } : null;
            }
            if (/JOIN shipsite_orders o ON o\.order_id=g\.order_id/.test(q)) {
              const [project, mode, digest, now] = args;
              const g = grants.filter((r) => {
                if (r.purchaser_digest !== digest || r.status !== "active") return false;
                const o = orders.find((x) => x.order_id === r.order_id && x.plan_id === r.plan_id && x.status === "fulfilled");
                if (!o || o.project_id !== project || o.mode !== mode || o.provider !== "stripe") return false;
                return (r.period_end && Date.parse(r.period_end) > Date.parse(now)) || (!r.period_end && o.period === "one-time");
              }).sort((a, b) => String(b.period_end ?? "").localeCompare(String(a.period_end ?? "")))[0];
              return g ? { plan_id: g.plan_id, period_end: g.period_end ?? null } : null;
            }
            return null;
          };
          return {
            first,
            run: async () => {
              if (/INSERT INTO shipsite_plan_grants/.test(q)) {
                const [digest, plan, grantedAt, periodEnd, orderId] = args;
                const row = grants.find((r) => r.purchaser_digest === digest && r.plan_id === plan);
                if (row) Object.assign(row, { status: "active", order_id: orderId, granted_at: grantedAt, period_end: periodEnd ?? row.period_end ?? null, note: "restore_email_match" });
                else grants.push({ purchaser_digest: digest, plan_id: plan, status: "active", granted_at: grantedAt, order_id: orderId, note: "restore_email_match", period_end: periodEnd ?? null });
                return { success: true, meta: { changes: 1 } };
              }
              if (/INSERT INTO shipsite_orders/.test(q)) {
                const [orderId, projectId, planId, mode, provider, currency, amountMinor, period] = args;
                orders.push({ order_id: orderId, project_id: projectId, plan_id: planId, mode, provider, currency, amount_minor: amountMinor, period, status: "created", created_at: new Date().toISOString() });
                return { success: true, meta: { changes: 1 } };
              }
              throw new Error("mock DB: unexpected statement " + q.slice(0, 60));
            },
          };
        },
      };
    },
  };
}

const json = async (res) => ({ status: res.status, body: await res.json() });
const checkoutReq = (plan, { cookie = "" } = {}) =>
  new Request(`https://site.test/api/pay/checkout?plan=${encodeURIComponent(plan)}`, { headers: { accept: "application/json", ...(cookie ? { cookie } : {}) } });
// sessionActor hashes the cookie token before the token_hash lookup, so
// fixture sessions store the SHA-256 of the token the request carries.
const sha256hex = async (s) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, "0")).join("");
const sessionCookie = async (token) => `shipsite_session=${await sha256hex(token)}`;
// sessionActor hashes the cookie-carried token a second time, so a session
// fixture for token T stores sha256(sessionCookie(T)'s token).
const fixtureHash = async (token) => sha256hex(await sha256hex(token));

const baseEnv = (over = {}) => ({
  DB: mockDB(),
  SHIPSITE_PROJECT_ID: "prj_test",
  SHIPSITE_ENVIRONMENT: "preview",
  PAYMENT_TEST_SECRET_KEY: "sk_test_x",
  STRIPE_PRICE_PLUS: "price_plus",
  STRIPE_PRICE_PLUS_ANNUAL: "price_plus_annual",
  STRIPE_PRICE_SINGLE_REVIEW: "price_single",
  ...over,
});

// ---- Rejection tests (offline-checkout.json: plans empty) ----
{
  const env = baseEnv();
  assert((await json(await handleCheckout(checkoutReq("nonsense-plan"), env))).body.error === "unknown_plan", "reject unknown_plan");
  assert((await json(await handleCheckout(checkoutReq("free"), env))).body.error === "unknown_plan", "reject free as unknown_plan");
  assert((await json(await handleCheckout(checkoutReq("plus-weekly"), env))).body.error === "unknown_plan", "reject wrong_interval (interval not in contract)");
  assert(priceForPeriod("plus", "yearly") === null && priceForPeriod("plus-annual", "monthly") === null, "reject wrong period at the price mapping");
  assert((await json(await handleCheckout(checkoutReq("plus"), baseEnv({ STRIPE_PRICE_PLUS: null })))).body.error === "missing_price", "reject missing_price");
  assert((await json(await handleCheckout(checkoutReq("single-review"), baseEnv({ STRIPE_PRICE_SINGLE_REVIEW: null })))).body.error === "missing_price", "reject missing_price (one-time pack)");
  assert((await json(await handleCheckout(checkoutReq("plus"), baseEnv({ PAYMENT_TEST_SECRET_KEY: null })))).body.error === "payment_not_connected", "reject when no key (sales closed)");
  assert((await json(await handleCheckout(checkoutReq("plus"), baseEnv({ SHIPSITE_PROJECT_ID: null })))).body.error === "wrong_mode", "reject without project binding");
}
// Every rejection above returned before the provider was touched.
assert(networkTries === 0, "no network call was made", `${networkTries} tries`);

// ---- Restore fixtures: verified identity matches paid email server-side ----
{
  const db = mockDB();
  db.users.push({ id: "usr_1", email: "buyer@example.com" });
  db.sessions.push({ id: "sess_deviceA", token_hash: await fixtureHash("sessA"), user_id: "usr_1", user_sub: "usr_1", user_email: "buyer@example.com", expires_at: new Date(Date.now() + 864e5).toISOString() });
  db.sessions.push({ id: "sess_deviceB", token_hash: await fixtureHash("sessB"), user_id: "usr_1", user_sub: "usr_1", user_email: "buyer@example.com", expires_at: new Date(Date.now() + 864e5).toISOString() });
  db.orders.push({ order_id: "ord_fixture1", project_id: "prj_test", plan_id: "plus", mode: "test", provider: "stripe", currency: "USD", amount_minor: 1200, period: "monthly", status: "fulfilled", buyer_email: "buyer@example.com", created_at: new Date().toISOString() });
  const env = baseEnv({ DB: db });
  const post = (cookie) => new Request("https://site.test/api/pay/restore", { method: "POST", headers: cookie ? { cookie } : {} });

  assert((await json(await handleRestore(new Request("https://site.test/api/pay/restore"), env))).status === 405, "reject GET on restore");
  assert((await json(await handleRestore(post(null), env))).status === 401, "restore without a session: 401");
  assert((await json(await handleRestore(post("shipsite_session=hashNone"), env))).status === 401, "restore with unknown session: 401");
  db.sessions.push({ id: "sess_noemail", token_hash: await fixtureHash("hashNoEmail"), user_id: "usr_2", user_sub: "usr_2", user_email: null, expires_at: new Date(Date.now() + 864e5).toISOString() });
  assert((await json(await handleRestore(post(`shipsite_session=${await sha256hex("hashNoEmail")}`), env))).status === 401, "restore without a verified email: 401");

  // Wrong buyer: an account whose email matches no paid order is not granted.
  db.users.push({ id: "usr_3", email: "other@example.com" });
  db.sessions.push({ id: "sess_other", token_hash: await fixtureHash("hashOther"), user_id: "usr_3", user_sub: "usr_3", user_email: "other@example.com", expires_at: new Date(Date.now() + 864e5).toISOString() });
  assert((await json(await handleRestore(post(`shipsite_session=${await sha256hex("hashOther")}`), env))).status === 404, "restore for an email with no paid order: 404");
  assert((await verifiedGrant(post(`shipsite_session=${await sha256hex("hashOther")}`), env)) === null, "wrong buyer gets no entitlement");

  // The buyer restores on device A…
  const done = await json(await handleRestore(post(`shipsite_session=${await sha256hex("sessA")}`), env));
  assert(done.status === 200 && done.body.ok === true && done.body.planId === "plus", "restore grants the matched plan");
  // …and the same entitlement answers on device B (a different session of the same Google account).
  const onB = await verifiedGrant(post(`shipsite_session=${await sha256hex("sessB")}`), env);
  assert(onB?.plan_id === "plus", "same entitlement returns on another device", JSON.stringify(onB));
  // A guest session with no identity is never granted.
  const guest = await verifiedGrant(post("__Host-acr-receipt=" + "a".repeat(32)), env);
  assert(guest === null, "guest without a purchase gets no grant from restore");
}
assert(networkTries === 0, "still no network call was made", `${networkTries} tries`);

globalThis.fetch = realFetch;
if (failed) { console.error(`${failed} assertion(s) failed`); process.exit(1); }
console.log("offline checkout harness: all assertions passed (rejection tests + restore fixtures, no network)");
