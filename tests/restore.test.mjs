// Cross-device entitlement proof with fixtures only: a guest purchase recorded
// on device A, the buyer later signed in on device B (a new session token) gets
// the same entitlement back via /api/pay/restore. No network, no real provider.
import test from "node:test";
import assert from "node:assert/strict";
import { handleRestore, verifiedGrant } from "../backend/pay-checkout.mjs";
import { purchaserDigestOf } from "../backend/pay-fulfill.mjs";

const sha256hex = async v =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))))
    .map(b => b.toString(16).padStart(2, '0')).join('');

// Minimal in-memory D1: matches the handful of SQL statements the restore flow
// runs, by substring. Anything else throws, so the test never silently passes.
function makeDb() {
  const sessions = new Map(); // token_hash -> row
  const users = new Map();    // id -> {id,email}
  const orders = new Map();   // order_id -> row
  const grants = new Map();   // digest|plan -> row
  return {
    _sessions: sessions, _orders: orders, _grants: grants,
    prepare(sql) {
      const q = sql.replace(/\s+/g, ' ').trim();
      return {
        bind(...args) {
        return {
        async first() {
          if (q.includes('FROM shipsite_sessions WHERE token_hash=?')) {
            return sessions.get(args[0]) ?? null;
          }
          if (q.includes('FROM shipsite_sessions s LEFT JOIN shipsite_users u ON u.id = s.user_id WHERE s.id = ?')) {
            const s = [...sessions.values()].find(r => r.id === args[0]);
            if (!s) return null;
            const u = s.user_id ? users.get(s.user_id) : null;
            return { user_email: s.user_email ?? null, u_email: u?.email ?? null };
          }
          if (q.includes("FROM shipsite_orders WHERE status = 'fulfilled' AND buyer_email")) {
            const [email, project, mode] = args;
            const hit = [...orders.values()]
              .filter(o => o.status === 'fulfilled' && o.buyer_email === email && o.project_id === project && o.mode === mode && o.provider === 'stripe' && o.plan_id)
              .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
            return hit ? { order_id: hit.order_id, plan_id: hit.plan_id } : null;
          }
          if (q.includes('JOIN shipsite_orders o ON o.order_id=g.order_id')) {
            const [project, mode, digest, now] = args;
            for (const g of grants.values()) {
              if (g.purchaser_digest !== digest || g.status !== 'active') continue;
              const o = orders.get(g.order_id);
              if (!o || o.status !== 'fulfilled' || o.project_id !== project || o.mode !== mode || o.provider !== 'stripe') continue;
              const notExpired = g.period_end ? g.period_end > now : o.period === 'one-time';
              if (notExpired) return { plan_id: g.plan_id, period_end: g.period_end };
            }
            return null;
          }
          throw new Error('unexpected query: ' + q);
        },
        async run() {
          if (q.startsWith('INSERT INTO shipsite_plan_grants')) {
            const [digest, planId, grantedAt, orderId] = args;
            const key = digest + '|' + planId;
            grants.set(key, { purchaser_digest: digest, plan_id: planId, status: 'active', granted_at: grantedAt, order_id: orderId, note: 'restore_email_match', revoked_at: null, period_end: null });
            return { success: true };
          }
          if (q.startsWith('INSERT INTO shipsite_sessions')) {
            const row = args[0];
            sessions.set(row.token_hash, row);
            return { success: true };
          }
          if (q.startsWith('INSERT INTO shipsite_orders')) {
            orders.set(args[0].order_id ?? args[0], args[0]);
            return { success: true };
          }
          throw new Error('unexpected write: ' + q);
        },
        };
        },
      };
    },
    addSession(row) { sessions.set(row.token_hash, row); },
    addOrder(row) { orders.set(row.order_id, row); },
    addUser(id, email) { users.set(id, { id, email }); },
  };
}

function env(db) {
  return { DB: db, SHIPSITE_PROJECT_ID: 'proj_test', SHIPSITE_ENVIRONMENT: 'preview' };
}
const req = cookie => new Request('https://site.test/api/pay/restore', { method: 'POST', headers: cookie ? { Cookie: cookie } : {} });
const sessionCookieFor = token => `shipsite_session=${token}`;
const rowFor = async (token, { id, user_sub, user_email = null, user_id = null }) => ({
  id, user_sub, user_email, user_id, expires_at: new Date(Date.now() + 864e5).toISOString(), token_hash: await sha256hex(token),
});
const paidOrder = email => ({
  order_id: 'ord_1', project_id: 'proj_test', mode: 'test', provider: 'stripe', status: 'fulfilled',
  buyer_email: email, plan_id: 'plus', period: 'one-time', created_at: '2026-12-27T00:00:00Z',
});

test('device B sign-in restores the entitlement paid by email on device A', async () => {
  const db = makeDb();
  db.addOrder(paidOrder('buyer@example.com'));
  const tokenA = 'a'.repeat(32), tokenB = 'b'.repeat(32);
  // device A: the session that made the purchase (guest checkout, later signed in)
  db.addSession(await rowFor(tokenA, { id: 'sess_a', user_sub: 'acct_A', user_id: 'u1' }));
  // device B: a NEW session row (different token) for the SAME Google account
  db.addSession(await rowFor(tokenB, { id: 'sess_b', user_sub: 'acct_A', user_id: 'u1' }));
  db.addUser('u1', 'buyer@example.com');
  const res = await handleRestore(req(sessionCookieFor(tokenB)), env(db));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.planId, 'plus');
  // the entitlement reads back on device B's own session via verifiedGrant
  const grant = await verifiedGrant(req(sessionCookieFor(tokenB)), env(db));
  assert.equal(grant?.plan_id, 'plus');
  // and on device A too — same account, same grant
  const grantA = await verifiedGrant(req(sessionCookieFor(tokenA)), env(db));
  assert.equal(grantA?.plan_id, 'plus');
});

test('a new session for a different Google account cannot restore the purchase', async () => {
  const db = makeDb();
  db.addOrder(paidOrder('buyer@example.com'));
  db.addSession(await rowFor('c'.repeat(32), { id: 'sess_c', user_sub: 'acct_C', user_id: 'u2' }));
  db.addUser('u2', 'other@example.com');
  const res = await handleRestore(req(sessionCookieFor('c'.repeat(32))), env(db));
  assert.equal(res.status, 404);
  const grant = await verifiedGrant(req(sessionCookieFor('c'.repeat(32))), env(db));
  assert.equal(grant, null);
});

test('unsigned guest gets 401 and nothing is granted', async () => {
  const db = makeDb();
  db.addOrder(paidOrder('buyer@example.com'));
  const res = await handleRestore(req(null), env(db));
  assert.equal(res.status, 401);
  assert.equal(db._grants.size, 0);
});

test('a session without a verified email gets 401 and nothing is granted', async () => {
  const db = makeDb();
  db.addOrder(paidOrder('buyer@example.com'));
  db.addSession(await rowFor('d'.repeat(32), { id: 'sess_d', user_sub: 'acct_D', user_id: null, user_email: null }));
  const res = await handleRestore(req(sessionCookieFor('d'.repeat(32))), env(db));
  assert.equal(res.status, 401);
  assert.equal(db._grants.size, 0);
});

test('a signed-in account with no fulfilled order gets 404', async () => {
  const db = makeDb();
  db.addSession(await rowFor('e'.repeat(32), { id: 'sess_e', user_sub: 'acct_E', user_id: 'u3' }));
  db.addUser('u3', 'fresh@example.com');
  const res = await handleRestore(req(sessionCookieFor('e'.repeat(32))), env(db));
  assert.equal(res.status, 404);
});

test('a refunded order is not restorable', async () => {
  const db = makeDb();
  const o = paidOrder('buyer@example.com');
  o.status = 'refunded';
  db.addOrder(o);
  db.addSession(await rowFor('f'.repeat(32), { id: 'sess_f', user_sub: 'acct_F', user_id: 'u4' }));
  db.addUser('u4', 'buyer@example.com');
  const res = await handleRestore(req(sessionCookieFor('f'.repeat(32))), env(db));
  assert.equal(res.status, 404);
});

test('sales closed (no environment) answers 503 and grants nothing', async () => {
  const db = makeDb();
  db.addOrder(paidOrder('buyer@example.com'));
  db.addSession(await rowFor('g'.repeat(32), { id: 'sess_g', user_sub: 'acct_G', user_id: 'u5' }));
  db.addUser('u5', 'buyer@example.com');
  const res = await handleRestore(req(sessionCookieFor('g'.repeat(32))), { DB: db, SHIPSITE_PROJECT_ID: 'proj_test' });
  assert.equal(res.status, 503);
  assert.equal(db._grants.size, 0);
});

test('digest binding: restore grants on the account digest verifiedGrant joins on', async () => {
  const db = makeDb();
  db.addOrder(paidOrder('buyer@example.com'));
  const token = 'h'.repeat(32);
  db.addSession(await rowFor(token, { id: 'sess_h', user_sub: 'acct_H', user_id: 'u6' }));
  db.addUser('u6', 'buyer@example.com');
  await handleRestore(req(sessionCookieFor(token)), env(db));
  const grant = [...db._grants.values()][0];
  assert.equal(grant.purchaser_digest, await purchaserDigestOf('acct_H', null));
});
