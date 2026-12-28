import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStripe, createWebhook, fromEnv, envNames, parseEnabled, idempotencyKey, isRead, stripeCallsIn, billingEventOf, sqlLedger, StripeUnavailable } from '../index.js';

// A stand-in for the stripe-node class: records every request and the options it was given.
function fakeSdk() {
  const sent = [];
  class FakeStripe {
    constructor(secret, opts) { this.secret = secret; this.opts = opts; FakeStripe.made.push(opts); }
    get customers() { return { create: async (params, opts) => { sent.push({ path: 'customers.create', params, opts }); return { id: 'cus_1' }; }, retrieve: async (id, params, opts) => { sent.push({ path: 'customers.retrieve', id, params, opts }); return { id }; } }; }
  }
  FakeStripe.made = [];
  FakeStripe.webhooks = { constructEvent: (raw, sig) => { if (sig !== 'good') throw new Error('bad sig'); return JSON.parse(String(raw)); } };
  return { FakeStripe, sent };
}

const env = (o = {}) => ({ X_STRIPE_TEST_SECRET_KEY: 'sk_test_1', X_STRIPE_TEST_WEBHOOK_SECRET: 'whsec_t', ...o });
function make(e = env(), extra = {}) {
  const { FakeStripe, sent } = fakeSdk();
  let current = e;
  const s = createStripe({ Stripe: FakeStripe, config: () => fromEnv(current, 'X_'), apiVersion: '2026-10-28.endive', appName: 'Test', ...extra });
  return { s, sent, FakeStripe, setEnv: (n) => { current = n; } };
}

test('parseEnabled: unset is on by default (Restful, TatamiWay) or off when asked (MorphSight)', () => {
  assert.equal(parseEnabled(undefined), true);
  for (const v of ['off', 'FALSE', '0', 'no']) assert.equal(parseEnabled(v), false, v);
  assert.equal(parseEnabled('', { unsetMeans: false }), false);
  assert.equal(parseEnabled('true', { unsetMeans: false }), true);
  assert.equal(envNames('TS_').liveSecret, 'TS_STRIPE_LIVE_SECRET_KEY');
});

test('a write without an idempotency key is refused before anything leaves; a read needs none', async () => {
  const { s, sent } = make();
  await assert.rejects(s.caller('test').call('customers.create', [{ name: 'x' }]), /idempotency key is required/);
  assert.equal(sent.length, 0);
  await s.caller('test').call('customers.create', [{ name: 'x' }], 'k1');
  assert.deepEqual(sent[0].opts, { idempotencyKey: 'k1' });
  await s.caller('test').call('customers.retrieve', ['cus_1']);
  assert.deepEqual(sent[1].params, {}, 'params come before options so options are never sent as query');
  assert.equal(isRead('customers.list'), true);
  assert.equal(isRead('invoices.createPreview'), true, 'a preview changes nothing at Stripe');
  assert.equal(isRead('refunds.create'), false);
});

test('the kill switch and a missing key stop every call with their own 503 code; the switch is read on every call', async () => {
  const { s, sent, setEnv } = make();
  setEnv(env({ X_STRIPE_ENABLED: 'off' }));
  await assert.rejects(s.caller('test').call('customers.create', [{}], 'k'), (e) => e instanceof StripeUnavailable && e.code === 'STRIPE_OFF' && e.status === 503);
  setEnv(env());
  await assert.rejects(s.caller('live').call('customers.create', [{}], 'k'), (e) => e.code === 'STRIPE_NOT_CONFIGURED');
  assert.equal(sent.length, 0);
  assert.deepEqual(s.status().modes, { test: { configured: true, webhook: true }, live: { configured: false, webhook: false } });
});

test('a connected account rides on every request (TatamiWay Connect)', async () => {
  const { s, sent } = make();
  await s.caller('test', { account: 'acct_123' }).call('customers.create', [{}], 'k');
  assert.deepEqual(sent[0].opts, { idempotencyKey: 'k', stripeAccount: 'acct_123' });
  assert.throws(() => s.caller('test', { account: 'cus_1' }), /connected account/);
});

test('the API version must be pinned; a test API base is refused in production; config warnings', () => {
  const { FakeStripe } = fakeSdk();
  assert.throws(() => createStripe({ Stripe: FakeStripe, config: () => fromEnv({}), apiVersion: 'latest', appName: 'x' }), /pin apiVersion/);
  const { s } = make(env({ X_STRIPE_API_BASE: 'http://127.0.0.1:12111' }), { production: true });
  return assert.rejects(s.caller('test').call('customers.create', [{}], 'k'), /refused in production/).then(() => {
    const w = make(env({ X_STRIPE_LIVE_SECRET_KEY: 'sk_test_oops' })).s.configWarnings();
    assert.equal(w.length, 2);
  });
});

test('idempotencyKey: stable for the same parts, different for different parts, refuses a missing part', () => {
  assert.equal(idempotencyKey('sub_start', 't1', 'form-9'), idempotencyKey('sub_start', 't1', 'form-9'));
  assert.notEqual(idempotencyKey('sub_start', 't1', 'form-9'), idempotencyKey('sub_start', 't1', 'form-8'));
  assert.notEqual(idempotencyKey('sub_start', 'ab', 'c'), idempotencyKey('sub_start', 'a', 'bc'), 'parts are separated');
  assert.throws(() => idempotencyKey('sub_start', 't1', undefined), /every part/);
  assert.throws(() => idempotencyKey('Sub Start', 't1'), /snake_case/);
});

function memLedger() {
  const rows = new Map();
  return {
    rows,
    claim: async (evt, mode, tenantId) => { if (rows.has(evt.id)) return false; rows.set(evt.id, { tenantId, processed: false }); return true; },
    finish: async (id, error) => { if (error) rows.delete(id); else rows.get(id).processed = true; },
    record: async (evt, mode, tenantId, note) => { if (!rows.has(evt.id)) rows.set(evt.id, { tenantId, processed: true, note }); },
    note: async (id, note) => { rows.get(id).note = note; },
  };
}
const body = (o) => JSON.stringify({ id: 'evt_1', type: 'customer.subscription.updated', livemode: false, data: { object: { id: 'sub_1', customer: 'cus_1' } }, ...o });

test('webhook: verified, claimed once, a repeat does nothing, a failed handler releases its claim', async () => {
  const { s } = make();
  const ledger = memLedger();
  let calls = 0, fail = false;
  const wh = createWebhook({ stripe: s, ledger, findTenant: async () => ({ tenantId: 't1' }), report: () => {},
    handlers: { 'customer.subscription.updated': async ({ tenant, object }) => { calls++; assert.equal(tenant.tenantId, 't1'); assert.equal(object.id, 'sub_1'); if (fail) throw new Error('db down'); } } });
  assert.equal((await wh.handleDelivery('test', body(), 'bad')).status, 400);
  assert.equal((await wh.handleDelivery('nope', body(), 'good')).status, 404);
  assert.equal((await wh.handleDelivery('test', body({ livemode: true }), 'good')).status, 400, 'a live event on the test endpoint');
  assert.deepEqual(await wh.handleDelivery('test', body(), 'good'), { status: 200, body: { received: true } });
  assert.deepEqual(await wh.handleDelivery('test', body(), 'good'), { status: 200, body: { received: true, replay: true } });
  assert.equal(calls, 1);
  fail = true;
  assert.equal((await wh.handleDelivery('test', body({ id: 'evt_2' }), 'good')).status, 500);
  assert.equal(ledger.rows.has('evt_2'), false, 'claim released so the retry runs');
  fail = false;
  assert.equal((await wh.handleDelivery('test', body({ id: 'evt_2' }), 'good')).status, 200);
  assert.equal(calls, 3);
  assert.deepEqual(wh.events, ['customer.subscription.updated']);
});

test('webhook: no signing secret is 503 (Stripe retries); unknown type and no tenant are recorded and 200', async () => {
  const { s } = make(env({ X_STRIPE_TEST_WEBHOOK_SECRET: '' }));
  const wh = createWebhook({ stripe: s, ledger: memLedger(), findTenant: async () => null, handlers: {} });
  assert.equal((await wh.handleDelivery('test', body(), 'good')).status, 503);
  const ok = make();
  const ledger = memLedger();
  const wh2 = createWebhook({ stripe: ok.s, ledger, findTenant: async () => null, handlers: { 'customer.subscription.updated': async () => assert.fail('not for no tenant') } });
  assert.deepEqual((await wh2.handleDelivery('test', body({ type: 'balance.available' }), 'good')).body, { received: true, ignored: true });
  assert.equal(ledger.rows.get('evt_1').note, 'not handled');
  assert.deepEqual((await wh2.handleDelivery('test', body({ id: 'evt_3' }), 'good')).body, { received: true, ignored: true });
  assert.equal(ledger.rows.get('evt_3').note, 'no tenant for it');
});

test('webhook: billing switched off part-way is noted and 200, not retried', async () => {
  const { s } = make();
  const ledger = memLedger();
  const wh = createWebhook({ stripe: s, ledger, findTenant: async () => ({ tenantId: 't1' }), handlers: { 'customer.subscription.updated': async () => { throw new StripeUnavailable('STRIPE_OFF', 'off'); } } });
  const r = await wh.handleDelivery('test', body(), 'good');
  assert.deepEqual(r, { status: 200, body: { received: true, not_acted_on: 'STRIPE_OFF' } });
  assert.equal(ledger.rows.get('evt_1').note, 'not acted on: STRIPE_OFF');
});

test('sqlLedger issues insert-or-skip, release on failure, and refuses a bad table name', async () => {
  const seen = [];
  const l = sqlLedger(async (sql, params) => { seen.push([sql, params]); return { rows: sql.startsWith('insert') && sql.includes('returning') ? [{ id: params[0] }] : [] }; });
  assert.equal(await l.claim({ id: 'evt', type: 't' }, 'test', 't1'), true);
  await l.finish('evt', 'boom');
  assert.match(seen[1][0], /^delete from platform\.stripe_events where id = \$1 and processed_at is null/);
  assert.throws(() => sqlLedger(async () => ({ rows: [] }), { table: 'x; drop table y' }), /bad table/);
});

test('stripeCallsIn lists every call path and counts the unreadable ones (positive control)', () => {
  const src = "a.call('customers.create', [x], k); b.call(\"subscriptions.update\", []); c.call(path, [])";
  assert.deepEqual(stripeCallsIn(src), { calls: ['customers.create', 'subscriptions.update'], unreadable: 1 });
});

test('billingEventOf: monthly amounts from any interval, nothing personal', () => {
  const evt = { id: 'evt', type: 'customer.subscription.updated', created: 1, livemode: true, data: { object: { status: 'active', customer: 'cus_1', items: { data: [
    { quantity: 1, price: { unit_amount: 12000, currency: 'usd', recurring: { interval: 'year', interval_count: 1 } } },
    { quantity: 2, price: { unit_amount: 500, currency: 'usd', recurring: { interval: 'month', interval_count: 1 } } },
  ] } } } };
  const b = billingEventOf(evt, 't1');
  assert.equal(b.mrr_cents, 1000 + 1000);
  assert.equal(b.type, 'subscription.changed');
  assert.ok(!JSON.stringify(b).includes('cus_1'), 'no Stripe customer id');
  assert.equal(billingEventOf({ ...evt, data: { object: { ...evt.data.object, status: 'canceled' } } }, 't1').mrr_cents, 0);
  assert.equal(billingEventOf({ id: 'e', type: 'customer.updated', data: { object: {} } }, 't1'), null);
});
