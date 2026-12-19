import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextStatus, probePassed, failureReason, DOWN_AFTER, SLOW_MS } from '../../lib/logic/health.js';

const t0 = new Date('2026-12-19T12:00:00Z');
const later = (m) => new Date(t0.getTime() + m * 60_000);

test('a probe passes only on 2xx without ok:false', () => {
  assert.equal(probePassed({ httpStatus: 200, body: { ok: true } }), true);
  assert.equal(probePassed({ httpStatus: 200, body: null }), true);
  assert.equal(probePassed({ httpStatus: 200, body: { ok: false } }), false);
  assert.equal(probePassed({ httpStatus: 503, body: { ok: true } }), false);
  assert.equal(probePassed({ httpStatus: null, body: null, error: 'unreachable' }), false);
});

test('first check: up, slow or degraded, never down', () => {
  assert.equal(nextStatus(null, { ok: true, latencyMs: 120 }, t0).state, 'up');
  assert.equal(nextStatus(null, { ok: true, latencyMs: SLOW_MS + 1 }, t0).state, 'slow');
  assert.equal(nextStatus(null, { ok: false, latencyMs: null }, t0).state, 'degraded');
});

test('one bad check is degraded; DOWN_AFTER in a row is down; a pass resets', () => {
  let s = nextStatus(null, { ok: true, latencyMs: 100 }, t0);
  for (let i = 1; i < DOWN_AFTER; i++) {
    s = nextStatus(s, { ok: false, latencyMs: null }, later(i));
    assert.equal(s.state, 'degraded', `failure ${i}`);
  }
  s = nextStatus(s, { ok: false, latencyMs: null }, later(DOWN_AFTER));
  assert.equal(s.state, 'down');
  assert.equal(s.consecutive_failures, DOWN_AFTER);
  assert.deepEqual(s.last_ok_at, t0, 'the last good check is kept through the outage');
  s = nextStatus(s, { ok: true, latencyMs: 90 }, later(10));
  assert.equal(s.state, 'up');
  assert.equal(s.consecutive_failures, 0);
});

test('since moves only when the state changes', () => {
  const a = nextStatus(null, { ok: true, latencyMs: 1 }, t0);
  const b = nextStatus(a, { ok: true, latencyMs: 1 }, later(1));
  assert.deepEqual(b.since, t0);
  const c = nextStatus(b, { ok: false, latencyMs: null }, later(2));
  assert.deepEqual(c.since, later(2));
});

test('failure reasons name the party', () => {
  assert.equal(failureReason({ httpStatus: 503 }), 'answered HTTP 503');
  assert.equal(failureReason({ httpStatus: 200, body: { ok: false } }), 'answered ok: false');
  assert.equal(failureReason({ httpStatus: null, error: 'no answer within 10 s' }), 'no answer within 10 s');
});
