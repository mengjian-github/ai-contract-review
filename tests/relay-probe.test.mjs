import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { handleRelay } from '../backend/pay-relay.mjs';

// Runs the real POST /api/pay/relay handler offline with a temporary key and
// the exact raw body the probe carries. No network, no provider, no live
// credentials: the secret is generated for this run and thrown away with it.
const SECRET = 'test-relay-secret-0123456789abcdef';
const PROJECT = 'prj_55e7882c-3f3';
const HOST = 'aicontractreview.net';
const RAW = '{"type":"shipsite.relay.probe","project":"prj_55e7882c-3f3","host":"aicontractreview.net"}';

function sign(raw, secret = SECRET, ts = Math.floor(Date.now() / 1000)) {
  const t = String(ts);
  const v1 = createHmac('sha256', secret).update(`${t}.${raw}`, 'utf8').digest('hex');
  return { header: `t=${t},v1=${v1}`, ts };
}

function env(extra = {}) {
  return { SHIPSITE_PROJECT_ID: PROJECT, OWNER_RELAY_SECRET: SECRET, HOST, ...extra };
}

function post(raw, header, extra = {}) {
  return handleRelay(new Request('https://example.test/api/pay/relay', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(header ? { 'stripe-signature': header } : {}) },
    body: raw,
  }), env(extra));
}

test('probe with a fresh correct signature answers 204 and the relay host', async () => {
  const { header } = sign(RAW);
  const res = await post(RAW, header);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('x-shipsite-relay-host'), HOST);
});

test('wrong host in a correctly signed probe answers 403', async () => {
  const raw = '{"type":"shipsite.relay.probe","project":"prj_55e7882c-3f3","host":"evil.example"}';
  const { header } = sign(raw);
  const res = await post(raw, header);
  assert.equal(res.status, 403);
});

test('wrong project in a correctly signed probe answers 403', async () => {
  const raw = '{"type":"shipsite.relay.probe","project":"prj_other_project","host":"aicontractreview.net"}';
  const { header } = sign(raw);
  const res = await post(raw, header);
  assert.equal(res.status, 403);
});

test('a wrong signature answers 400', async () => {
  const { ts } = sign(RAW);
  const bad = `t=${ts},v1=${'0'.repeat(64)}`;
  const res = await post(RAW, bad);
  assert.equal(res.status, 400);
});

test('a stale timestamp answers 400 even with a correct signature', async () => {
  const stale = Math.floor(Date.now() / 1000) - 3600;
  const { header } = sign(RAW, SECRET, stale);
  const res = await post(RAW, header);
  assert.equal(res.status, 400);
});

test('without OWNER_RELAY_SECRET the route fails closed with 501', async () => {
  const { header } = sign(RAW);
  const res = await post(RAW, header, { OWNER_RELAY_SECRET: '' });
  assert.equal(res.status, 501);
});

test('the probe never reads or writes orders', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0007_pay_relay_orders.sql', import.meta.url), 'utf8'));
  const calls = [];
  const counting = {
    prepare(sql) {
      calls.push(sql);
      return {
        bind: (...args) => ({
          run: async () => db.prepare(sql).run(...args),
          all: async () => db.prepare(sql).all(...args),
          first: async () => db.prepare(sql).get(...args),
        }),
      };
    },
  };
  const { header } = sign(RAW);
  const res = await post(RAW, header, { DB: counting });
  assert.equal(res.status, 204);
  const touchesOrders = calls.filter((sql) => /shipsite_orders|shipsite_plan_grants|shipsite_applied_events|shipsite_pay_notifications/.test(sql));
  assert.deepEqual(touchesOrders, [], 'the probe must not touch business tables');
});

test('a real event without an id is rejected before fulfillment', async () => {
  const raw = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_test_1' } } });
  const { header } = sign(raw);
  const res = await post(raw, header, { DB: { prepare: () => { throw new Error('must not reach storage'); } } });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error, 'event_id_required');
});
