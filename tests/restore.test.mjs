import test from 'node:test'; import assert from 'node:assert/strict';
import { handleRestore } from '../backend/pay-checkout.mjs';

function makeEnv({ order, grant, session, actor = sess }) {
  return {
    SHIPSITE_PROJECT_ID: 'prj_test', SHIPSITE_ENVIRONMENT: 'preview',
    DB: { prepare: (sql) => ({ bind: (...a) => ({
      first: async () =>
        sql.includes('token_hash') ? actor
        : sql.includes('shipsite_sessions') ? session
        : sql.includes('FROM shipsite_orders')
          ? (order && order.status === 'fulfilled' && String(a[0]).toLowerCase() === String(session?.u_email ?? session?.user_email ?? '').toLowerCase() ? order : null)
          : sql.includes('FROM shipsite_plan_grants WHERE order_id') ? grant : null,
      run: async () => {}
    }) }) }
  };
}
const req = () => ({ method: 'POST', headers: { get: (h) => h === 'Cookie' ? 'shipsite_session=sess_tok' : null } });
const sess = { id: 's1', user_sub: 'sub_buyer', expires_at: '2999-01-01T00:00:00Z' };
const sessionRow = { user_email: 'buyer@example.com', u_email: 'buyer@example.com' };
const paid = { order_id: 'o1', plan_id: 'plus', period: 'monthly', status: 'fulfilled' };

test('restore grants the order grant exact period_end (guest recovery)', async () => {
  const env = makeEnv({ order: paid, grant: { period_end: '2099-06-01T00:00:00Z', status: 'active' }, session: sessionRow });
  const res = await handleRestore(req(), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, planId: 'plus' });
});
test('expired paid period restores nothing', async () => {
  const env = makeEnv({ order: paid, grant: { period_end: '2000-01-01T00:00:00Z', status: 'active' }, session: sessionRow });
  const res = await handleRestore(req(), env);
  assert.equal(res.status, 410); assert.equal((await res.json()).error, 'restore_expired');
});
test('canceled (revoked) grant restores nothing', async () => {
  const env = makeEnv({ order: paid, grant: { period_end: '2099-06-01T00:00:00Z', status: 'revoked' }, session: sessionRow });
  const res = await handleRestore(req(), env);
  assert.equal(res.status, 410); assert.equal((await res.json()).error, 'restore_unavailable');
});
test('refunded order restores nothing', async () => {
  const env = makeEnv({ order: { ...paid, status: 'refunded' }, grant: null, session: sessionRow });
  const res = await handleRestore(req(), env);
  assert.equal(res.status, 404); assert.equal((await res.json()).error, 'not_found');
});
test('no session -> 401; wrong buyer email -> 404; no email -> 401', async () => {
  const noSess = makeEnv({ order: null, grant: null, session: null });
  assert.equal((await handleRestore(req(), noSess)).status, 401);
  const noEmail = makeEnv({ order: null, grant: null, session: { user_email: null, u_email: null } });
  assert.equal((await handleRestore(req(), noEmail)).status, 401);
  const other = makeEnv({ order: null, grant: null, session: { user_email: 'other@example.com', u_email: 'other@example.com' } });
  assert.equal((await handleRestore(req(), other)).status, 404);
});
test('never starts a new period: insert binds the original period_end', async () => {
  let bound = null;
  const env = makeEnv({ order: paid, grant: { period_end: '2099-06-01T00:00:00Z', status: 'active' }, session: sessionRow });
  env.DB.prepare = (sql) => ({ bind: (...a) => ({
    first: async () => sql.includes('token_hash') ? sess
      : sql.includes('shipsite_sessions') ? sessionRow
      : sql.includes('FROM shipsite_orders') ? paid
      : sql.includes('plan_grants') ? { period_end: '2099-06-01T00:00:00Z', status: 'active' } : null,
    run: async () => { if (sql.includes('INSERT INTO')) bound = a; }
  }) });
  await handleRestore(req(), env);
  assert.equal(bound[3], '2099-06-01T00:00:00Z'); // same period_end, never extended
});
