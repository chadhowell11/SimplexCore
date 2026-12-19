import { test } from 'node:test';
import assert from 'node:assert/strict';
import { healthAlert, readAlert, alertEmail, ALERT_KINDS, READ_FAILING_AFTER_MS } from '../../lib/logic/alerts.js';

test('health alerts: only reaching down, and only recovering from down', () => {
  assert.equal(healthAlert('degraded', 'down'), 'down');
  assert.equal(healthAlert(null, 'down'), 'down');
  assert.equal(healthAlert('down', 'down'), null);
  assert.equal(healthAlert('down', 'up'), 'recovered');
  assert.equal(healthAlert('down', 'slow'), 'recovered');
  assert.equal(healthAlert('down', 'degraded'), null);
  assert.equal(healthAlert('up', 'degraded'), null, 'one bad check is a blip');
  assert.equal(healthAlert('degraded', 'up'), null);
});

test('read alerts: failing for an hour, once; recovered only after an alert', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const hourAgo = new Date(now.getTime() - READ_FAILING_AFTER_MS);
  assert.equal(readAlert({ state: 'failed', failing_since: hourAgo, alerted_at: null }, now), 'read_failing');
  assert.equal(readAlert({ state: 'failed', failing_since: new Date(now.getTime() - READ_FAILING_AFTER_MS + 1), alerted_at: null }, now), null);
  assert.equal(readAlert({ state: 'failed', failing_since: hourAgo, alerted_at: now }, now), null);
  assert.equal(readAlert({ state: 'ok', failing_since: null, alerted_at: hourAgo }, now), 'read_recovered');
  assert.equal(readAlert({ state: 'ok', failing_since: null, alerted_at: null }, now), null);
  assert.equal(readAlert({ state: 'not_configured', failing_since: null, alerted_at: hourAgo }, now), null);
});

test('every kind has an email, with no emoji and the console link when there is one', () => {
  for (const k of ALERT_KINDS) {
    const e = alertEmail(k, { product: 'Restful', reason: 'answered HTTP 503', what: 'sign-in counts', consoleUrl: 'https://console.example.com' });
    assert.ok(e.subject && e.body);
    assert.doesNotMatch(e.subject + e.body, /\p{Extended_Pictographic}/u);
    assert.match(e.body, /https:\/\/console\.example\.com/);
  }
  assert.throws(() => alertEmail('nope', {}));
});
