import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHealth, HttpError, toResponse, fromStoreError, errorHandler, securityHeaders, redactUrl } from '../index.js';

function res() {
  return { headers: {}, code: null, body: null, type_: null, headersSent: false,
    set(k, v) { this.headers[k] = v; return this; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; },
    type(t) { this.type_ = t; return this; }, send(b) { this.body = b; return this; }, end() {} };
}

test('health: every check must pass; a failure or a timeout names the check only, and is a 503', async () => {
  const logs = [];
  const h = createHealth({ checks: { read: async () => {}, write: async () => { throw new Error('password authentication failed for user x'); }, registry: () => true }, log: (m) => logs.push(m), cacheMs: 0 });
  const r = res(); await h.handler({}, r);
  assert.equal(r.code, 503);
  assert.deepEqual(r.body.checks, { read: 'ok', write: 'failed', registry: 'ok' });
  assert.ok(!JSON.stringify(r.body).includes('password'), 'the database error text stays in the log');
  assert.match(logs[0], /password authentication/);
  assert.equal(r.headers['Cache-Control'], 'no-store');
  const slow = createHealth({ checks: { read: () => new Promise(() => {}) }, timeoutMs: 20, log: () => {} });
  assert.deepEqual((await slow.probe()).checks, { read: 'failed' });
  const off = createHealth({ checks: { registry: () => false }, log: () => {} });
  assert.equal((await off.probe()).ok, false, 'false is a failure');
  const good = createHealth({ checks: { read: () => 1 } });
  const g = res(); await good.handler({}, g);
  assert.equal(g.code, 200);
});

test('health: checks that arrive together share one probe, and a result is reused briefly', async () => {
  let n = 0; let t = 0;
  const h = createHealth({ checks: { read: async () => { n++; await new Promise((r) => setTimeout(r, 5)); } }, cacheMs: 1000, now: () => t });
  await Promise.all([h.check(), h.check(), h.check()]);
  assert.equal(n, 1);
  await h.check(); assert.equal(n, 1, 'cached');
  t = 2000; await h.check(); assert.equal(n, 2);
});

test('errors name the right party', () => {
  assert.deepEqual(toResponse(new HttpError(503, 'STORE_UNAVAILABLE')), { status: 503, body: { code: 'STORE_UNAVAILABLE', message: 'Nothing was saved. Try again in a moment.' } });
  assert.equal(fromStoreError({ code: 'ECONNREFUSED' }, 'write').status, 503, 'a datastore outage on a write is 503, never 400');
  assert.equal(fromStoreError({ code: 'ECONNREFUSED' }, 'read').code, 'STORE_READ_UNAVAILABLE');
  assert.equal(fromStoreError({ code: '42501' }, 'write').status, 403);
  assert.equal(fromStoreError({ code: '23505' }, 'write').status, 409);
  const v = fromStoreError({ code: '23514', message: 'violates check constraint "orders_total_check"' }, 'write', { log: () => {} });
  assert.equal(v.status, 400);
  assert.ok(!v.body.message.includes('orders_total_check'), 'constraint names stay in the log');
  assert.deepEqual(toResponse({ type: 'entity.too.large', limit: 262144 }).status, 413);
  assert.equal(toResponse({ status: 404, code: 'NOT_FOUND', expose: true }).status, 404, 'a Core Kit 404 (features, tenancy)');
  assert.equal(toResponse({ status: 503, code: 'STRIPE_OFF', name: 'StripeUnavailable', message: 'off' }).body.code, 'STRIPE_OFF');
  assert.deepEqual(toResponse(new Error('secret detail')), { status: 500, body: { code: 'INTERNAL', message: 'Something went wrong on our side.' } });
});

test('errorHandler: JSON for the API, a page otherwise; a 5xx carries a request id the log has too', () => {
  const logs = [], captured = [];
  const h = errorHandler({ log: (...a) => logs.push(a.join(' ')), capture: (e, c) => captured.push(c) });
  const api = res();
  h(new Error('boom'), { method: 'GET', originalUrl: '/api/x?token=abc', path: '/api/x' }, api, () => {});
  assert.equal(api.code, 500);
  const ref = api.headers['X-Request-Id'];
  assert.match(ref, /^[0-9a-f]{8}$/);
  assert.ok(logs[0].includes(ref) && logs[0].includes('token=<token>'));
  assert.equal(captured[0].requestId, ref);
  const page = res();
  h(new HttpError(404, 'NOT_FOUND'), { method: 'GET', originalUrl: '/x', path: '/x' }, page, () => {});
  assert.equal(page.code, 404); assert.equal(page.type_, 'html'); assert.equal(page.headers['X-Request-Id'], undefined);
  const xss = res();
  h(new HttpError(400, 'X', '<script>'), { method: 'GET', originalUrl: '/x', path: '/x' }, xss, () => {});
  assert.ok(!xss.body.includes('<script>'));
});

test('securityHeaders: HSTS in production only; a stricter CSP can be given', () => {
  const r = res(); securityHeaders()({}, r, () => {});
  assert.equal(r.headers['X-Frame-Options'], 'DENY');
  assert.equal(r.headers['Strict-Transport-Security'], undefined);
  const p = res(); securityHeaders({ production: true, csp: "default-src 'self'" })({}, p, () => {});
  assert.equal(p.headers['Strict-Transport-Security'], 'max-age=15552000');
  assert.equal(p.headers['Content-Security-Policy'], "default-src 'self'");
  assert.equal(redactUrl('/visit/0123456789abcdef0123456789?x=1'), '/visit/<token>?x=1');
});
