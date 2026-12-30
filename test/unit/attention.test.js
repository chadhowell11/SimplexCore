import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attentionItems, STALE_AFTER_MS, DOMAIN_PENDING_WARN_MS } from '../../lib/logic/attention.js';

const now = new Date('2026-12-19T12:00:00Z');
const ago = (ms) => new Date(now.getTime() - ms).toISOString();
const products = [
  { key: 'a', name: 'Alpha', enabled: true, data_scope: 'directory' },
  { key: 'b', name: 'Beta', enabled: true, data_scope: 'health_only' },
  { key: 'c', name: 'Gamma', enabled: false, data_scope: 'directory' },
];
const okRuns = [{ product_key: 'a', collector: 'directory', state: 'ok', last_ok_at: ago(1000) }, { product_key: 'a', collector: 'activity', state: 'ok', last_ok_at: ago(1000) }];

test('a healthy portfolio needs nothing (control)', () => {
  const items = attentionItems({ products, status: [{ product_key: 'a', state: 'up', since: ago(1) }, { product_key: 'b', state: 'up', since: ago(1) }], runs: okRuns, domains: [] }, now);
  assert.deepEqual(items, []);
});

test('down is critical and sorts first; degraded is a warning; disabled products are ignored', () => {
  const items = attentionItems({ products, runs: okRuns, domains: [], status: [
    { product_key: 'b', state: 'degraded', since: ago(60_000), last_error: 'answered HTTP 503' },
    { product_key: 'a', state: 'down', since: ago(60_000), last_error: 'unreachable' },
    { product_key: 'c', state: 'down', since: ago(60_000) },
  ] }, now);
  assert.deepEqual(items.map((i) => [i.level, i.product_key]), [['critical', 'a'], ['warning', 'b']]);
});

test('not connected is a note; a fresh failed read is a note; a stale one is a warning', () => {
  const base = { products, status: [], domains: [] };
  assert.ok(attentionItems({ ...base, runs: [] }, now).some((i) => i.kind === 'collector' && i.level === 'note' && /Not connected/.test(i.text)));
  const fresh = attentionItems({ ...base, runs: [{ product_key: 'a', collector: 'directory', state: 'failed', last_ok_at: ago(60_000), last_error: 'x' }, okRuns[1]] }, now);
  assert.equal(fresh.find((i) => i.kind === 'collector').level, 'note');
  const stale = attentionItems({ ...base, runs: [{ product_key: 'a', collector: 'directory', state: 'failed', last_ok_at: ago(STALE_AFTER_MS + 1), last_error: 'x' }, okRuns[1]] }, now);
  assert.equal(stale.find((i) => i.kind === 'collector').level, 'warning');
});

test('domains: failed warns; pending is not a failure until it has waited a week; removed domains are ignored', () => {
  const base = { products, status: [], runs: okRuns };
  const items = attentionItems({ ...base, domains: [
    { product_key: 'a', host: 'x.com', state: 'failed', first_seen_at: ago(1) },
    { product_key: 'a', host: 'new.com', state: 'pending_dns', first_seen_at: ago(1000) },
    { product_key: 'a', host: 'old.com', state: 'pending_dns', first_seen_at: ago(DOMAIN_PENDING_WARN_MS + 1) },
    { product_key: 'a', host: 'gone.com', state: 'failed', first_seen_at: ago(1), gone_at: ago(1) },
  ] }, now);
  assert.deepEqual(items.map((i) => i.text.split(' ')[0]).sort(), ['old.com', 'x.com']);
});

test('an activity-only platform (D21) is asked only about activity, never tenants and domains', () => {
  const ps = [{ key: 'o', name: 'Omega', enabled: true, data_scope: 'activity_only' }];
  const none = attentionItems({ products: ps, status: [], runs: [], domains: [] }, now);
  assert.deepEqual(none.map((i) => i.text), ['Not connected yet: can\'t read activity (owner step: setup/o.sql)']);
  const ok = attentionItems({ products: ps, status: [], runs: [{ product_key: 'o', collector: 'activity', state: 'ok', last_ok_at: ago(1000) }], domains: [] }, now);
  assert.deepEqual(ok, [], 'a good activity read needs nothing; no "tenants and domains" item');
  const hOnly = attentionItems({ products: [{ ...ps[0], data_scope: 'health_only' }], status: [], runs: [], domains: [] }, now);
  assert.deepEqual(hOnly, [], 'control: a health-only platform is asked about nothing');
});

test('Google: only a connection that has to be made again is raised, and never for a platform that is off (D55)', () => {
  const g = (product_key, state) => ({ product_key, tenant_id: 't', tenant_name: 'Harbor', state });
  const base = { products, status: [{ product_key: 'a', state: 'up', since: ago(1) }, { product_key: 'b', state: 'up', since: ago(1) }], runs: okRuns, domains: [] };
  const items = attentionItems({ ...base, google: [g('a', 'connected'), g('a', 'choose_location'), g('a', 'reconnect'), g('c', 'reconnect')] }, now);
  assert.deepEqual(items.map((i) => [i.kind, i.level, i.product_key]), [['google', 'warning', 'a']]);
});
