// Telemetry's rules (D27): what the collector keeps, and what a report says when there is little, nothing or a gap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanRow, parseBatch, parseClose, addDays, isDay } from '../../lib/logic/telemetry/rows.js';
import { siteReport, startHere, itemsReport, adminReport, rateMoved } from '../../lib/logic/telemetry/report.js';
import { NAMES } from '../../lib/logic/telemetry/names.js';
import { attentionItems } from '../../lib/logic/attention.js';
import { PILLAR_KEYS } from '../../lib/logic/presence/score.js';

const today = '2026-12-22';
const now = new Date('2026-12-22T12:00:00Z');
const site = (o) => ({ tenant: 't1', surface: 'site', day: today, event: 'visit', source: 'google', device: 'phone', n: 1, ...o });

test('rows: dimensions that could describe one visit are dropped, whatever the platform sends', () => {
  const v = cleanRow(site({ event: 'item_view', page: 'dish', item: 'abc', role: 'owner' }), today).row;
  assert.deepEqual([v.source, v.device, v.role, v.item], ['', '', '', 'abc']);
  assert.equal(cleanRow(site({ event: 'page_view', page: 'menu' }), today).row.source, '');
  assert.equal(cleanRow(site({ event: 'action', action: 'order_placed' }), today).row.source, '', 'an outcome never says where it came from');
  assert.equal(cleanRow(site({ event: 'action', action: 'order_placed', source: 'uncounted' }), today).row.source, 'uncounted');
  assert.equal(cleanRow(site({ source: 'myspace' }), today).row.source, 'unknown');
  assert.equal(cleanRow(site({ email: 'pat@example.com' }), today).row.email, undefined, 'a field that is not in the format is not kept');
});

test('rows: what is refused, and never repeated back', () => {
  const why = (o) => cleanRow(site(o), today).why;
  assert.equal(why({}), undefined, 'control');
  const secret = '/order/tok_SECRET';
  for (const o of [{ page: secret }, { event: 'action', action: secret }, { event: 'item_view', item: secret }, { surface: 'admin', event: 'page_view', page: 'menus', role: 'pat@example.com' }]) {
    assert.ok(why(o)); assert.ok(!/SECRET|pat@/.test(why(o)));
  }
  for (const n of [0, -1, 1.5, '3', null, 2_000_000]) assert.ok(why({ n }), String(n));
  assert.ok(why({ day: '2026-12-18' })); assert.equal(why({ day: '2026-12-19' }), undefined);
  assert.equal(why({ day: '2026-12-23' }), undefined); assert.ok(why({ day: '2026-12-24' }));
  assert.ok(why({ surface: 'admin' }), 'an admin has no visits');
  assert.equal(isDay('2026-02-30'), false);
});

test('a batch: bad rows are named and the rest kept; the same row twice is one row', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const b = parseBatch({ v: 1, batch: id, rows: [site({ n: 2 }), site({ n: 3 }), site({ day: 'x' })] }, today);
  assert.equal(b.rows.length, 1); assert.equal(b.rows[0].n, 5);
  assert.deepEqual(b.refused.map((r) => r.index), [2]);
  assert.ok(parseBatch({ v: 1, batch: 'x', rows: [site({})] }, today).error);
  assert.ok(parseBatch({ v: 1, batch: id, rows: Array(2001).fill(site({})) }, today).error);
  assert.ok(parseClose({ v: 1, tenants: [{ tenant: 't1', totals: { order_placed: -1 } }] }, '2026-12-21', today).error);
  assert.ok(parseClose({ v: 1, tenants: [{ tenant: 't1' }] }, '2026-12-23', today).error, 'a day that is not over');
  assert.equal(parseClose({ v: 1, tenants: [{ tenant: 't1', items: [{ id: 'a', name: 'Soup', orderable: false }] }] }, '2026-12-21', today).tenants[0].items[0].orderable, false);
});

// `full` closed days ending yesterday, with the same counts each day.
function world({ full = 60, visits = 10, orders = 1, before = {}, skip = [], closedAt = now, totals = null, uncounted = 0 }) {
  const last = addDays(today, -1); const since = addDays(last, -full);
  const rows = [], closed = [];
  for (let d = since; d <= last; d = addDays(d, 1)) {
    if (skip.includes(d)) continue;
    const old = d < addDays(last, -27); const v = old && before.visits !== undefined ? before.visits : visits; const o = old && before.orders !== undefined ? before.orders : orders;
    if (v) rows.push({ day: d, event: 'visit', source: 'google', device: 'phone', n: v });
    if (o) rows.push({ day: d, event: 'action', action: 'order_placed', n: o });
    if (uncounted) rows.push({ day: d, event: 'action', action: 'order_placed', source: 'uncounted', n: uncounted });
    closed.push({ day: d, closed_at: closedAt, totals: totals || {} });
  }
  return siteReport({ product: 'restful', tenant: 't1', days: 28, rows, closed, since, now });
}

test('states: not started, too little, ok and stale are four different things', () => {
  const none = siteReport({ product: 'restful', tenant: 't1', days: 28, rows: [], closed: [], since: null, now });
  assert.equal(none.state, 'not_started'); assert.equal(none.follow_through.per_100, null);
  assert.equal(world({ full: 10 }).state, 'too_little');
  assert.equal(world({ full: 27 }).state, 'too_little');
  assert.equal(world({ full: 28 }).state, 'ok');
  assert.equal(world({ closedAt: new Date(now.getTime() - 49 * 3600_000) }).state, 'stale');
  assert.equal(world({ visits: 0, orders: 0 }).state, 'ok', 'a quiet tenant that closes its days is a true zero');
  assert.equal(world({ visits: 0, orders: 0 }).visits.n, 0);
});

test('comparison needs two whole periods; a day that never closed is a gap, not a zero', () => {
  assert.equal(world({ before: { visits: 5 } }).visits.change_pct, 100);
  assert.equal(world({ full: 40 }).visits.change_pct, null);
  const gap = world({ skip: ['2026-12-10'] });
  assert.deepEqual(gap.missing, ['2026-12-10']);
  assert.equal(gap.visits.change_pct, null);
  assert.equal(gap.no_compare, 'missing_days');
  assert.equal(world({ full: 40 }).no_compare, 'too_new');
  assert.equal(world({ skip: ['2026-11-05'], visits: 50, orders: 5 }).follow_through.why, 'missing_days', 'a gap in the period before counts too');
  assert.equal(gap.daily.find((d) => d.day === '2026-12-10').visits, null);
  assert.equal(world({ before: { visits: 0 } }).visits.change_pct, null, 'no percentage from nothing');
});

test('follow-through: too few visits gives no rate; too few outcomes gives no verdict; chance is not a change', () => {
  assert.equal(world({ visits: 7 }).follow_through.per_100, null);
  assert.equal(world({ visits: 7 }).follow_through.why, 'few_visits');
  assert.equal(world({ visits: 10 }).follow_through.per_100, 10);
  assert.equal(world({ visits: 10, uncounted: 5 }).follow_through.per_100, 10, 'uncounted orders stay out of the rate');
  assert.equal(world({ visits: 10, uncounted: 5 }).outcomes[0].n, 28 * 6, 'and in the total');
  assert.equal(world({ visits: 10, orders: 1 }).follow_through.why, 'few_outcomes', '28 orders is under 30');
  assert.equal(world({ visits: 50, orders: 2 }).follow_through.verdict, 'same');
  assert.equal(world({ visits: 50, orders: 5, before: { orders: 2 } }).follow_through.verdict, 'up');
  assert.equal(world({ visits: 50, orders: 2, before: { orders: 5 } }).follow_through.verdict, 'down');
  assert.equal(rateMoved(33, 1000, 30, 1000), false);
});

test('counts are checked against the platform\'s own totals, and a difference is shown', () => {
  assert.deepEqual(world({ totals: { order_placed: 1 } }).gaps, []);
  const g = world({ totals: { order_placed: 2 } }).gaps;
  assert.equal(g.length, 28); assert.deepEqual([g[0].counted, g[0].platform, g[0].label], [1, 2, 'Orders']);
});

test('items: views and orders side by side, in groups that make sense', () => {
  const rows = [], add = (item, views, orders) => { if (views) rows.push({ event: 'item_view', item, n: views }); if (orders) rows.push({ event: 'item_ordered', item, n: orders, units: orders }); };
  add('a', 100, 1); add('b', 100, 30); add('c', 100, 40); add('d', 100, 50); add('simple', 10, 40); add('new', 3, 0); add('off', 200, 0);
  const g = Object.fromEntries(itemsReport(rows, [{ item: 'off', name: 'Oysters', unorderable_on: '2026-12-20' }], '2026-12-01').map((x) => [x.item, x.group]));
  assert.deepEqual(g, { a: 'looked_at_rarely_ordered', b: null, c: null, d: null, simple: 'ordered_without_a_look', new: 'rarely_seen', off: null });
  const even = []; for (const i of ['a', 'b', 'c', 'd']) even.push({ event: 'item_view', item: i, n: 50 }, { event: 'item_ordered', item: i, n: 10, units: 10 });
  assert.ok(itemsReport(even, [], '2026-12-01').every((x) => x.group === null), 'when every dish does as well, none is singled out');
});

test('Results points at a pillar the score really has, and only with 28 full days behind it', () => {
  assert.equal(startHere(world({ visits: 2, orders: 0 })).pillar, 'found');
  assert.equal(startHere(world({ visits: 50, orders: 0 })).pillar, 'chosen');
  assert.equal(startHere(world({ visits: 50, orders: 2 })), null);
  assert.equal(startHere(world({ full: 10, visits: 2 })), null);
  assert.equal(startHere(world({ visits: 2, closedAt: new Date(0) })), null, 'a silent tracker is not a quiet website');
  for (const p of ['found', 'chosen']) assert.ok(PILLAR_KEYS.includes(p));
});

test('admin use: a page nobody opened shows 0 only when the platform is sending admin counts', () => {
  assert.deepEqual(adminReport('restful', []).pages, []);
  const r = adminReport('restful', [{ event: 'page_view', page: 'menus', action: '', role: 'owner', n: 3, tenants: 2 }, { event: 'page_view', page: 'menus', action: '', role: 'manager', n: 4, tenants: 2 }]);
  assert.deepEqual([r.pages[0].label, r.pages[0].n, r.pages[0].tenants, r.pages[0].roles], ['Menus', 7, 2, { owner: 3, manager: 4 }]);
  assert.equal(r.pages.find((p) => p.key === 'plan').n, 0);
});

test('a silent platform needs attention; one that never started does not; OwnHealth has no names here', () => {
  const p = [{ key: 'a', name: 'Alpha', enabled: true, data_scope: 'health_only' }];
  const items = (telemetry) => attentionItems({ products: p, status: [], runs: [], domains: [], telemetry }, now);
  assert.deepEqual(items([]), []);
  assert.deepEqual(items([{ product_key: 'a', last_closed_at: new Date(now.getTime() - 47 * 3600_000) }]), []);
  assert.equal(items([{ product_key: 'a', last_closed_at: new Date(now.getTime() - 49 * 3600_000) }])[0].kind, 'telemetry');
  assert.ok(!('ownhealth' in NAMES));
});

test('a restaurant site lists exactly what Restful sends (D29): a name nobody counts would read as a true zero', async () => {
  const { siteNames } = await import('../../lib/logic/telemetry/names.js');
  const n = siteNames('restful', 't1');
  assert.deepEqual(Object.keys({ ...n.outcomes, ...n.reported }), ['order_placed', 'request_sent']);
  assert.deepEqual(Object.keys(n.taps), ['call_tap', 'directions_tap']);
  assert.deepEqual(Object.keys(n.pages).sort(), ['dish', 'event', 'events', 'extra', 'home', 'menu', 'photos', 'picks', 'privacy', 'specials', 'visit', 'whats_on']);
});

test('MorphSight: its requests are outcomes with their own words, for a store and for its own site', () => {
  const { tenant: store, platform: own } = NAMES.morphsight;
  assert.deepEqual([store.outcomes, store.items], [{ inquiry_sent: 'Inquiries', order_placed: 'Purchase requests' }, 'Animals']);
  assert.deepEqual([Object.keys(own.outcomes), own.items], [['build_requested', 'message_sent'], null]);
  for (const s of [store, own]) for (const m of [s.outcomes, s.taps, s.pages]) for (const [k, label] of Object.entries(m)) assert.ok(/^[a-z_]+$/.test(k) && label, k);
});
