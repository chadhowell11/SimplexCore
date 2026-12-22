import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createTelemetry, sourceOf, deviceOf, isBot, localDay, MAX_BODY } from '../index.js';

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1';
const names = { pages: ['home', 'menu', 'dish'], taps: ['call_tap'], outcomes: ['order_placed'], adminPages: ['menus'], adminActions: ['menu_saved'], roles: ['owner', 'manager'] };
const tenant = { id: 't1', timeZone: 'America/Chicago', hosts: ['www.bistro.example', 'bistro.restful.example'] };
const KEY = 'k'.repeat(40);

function make(o = {}) {
  const sent = []; const logs = []; let status = 202; let at = new Date('2026-12-22T18:00:00Z');
  const t = createTelemetry({ url: 'https://core.example', product: 'restful', key: KEY, names, timers: false, itemAllowed: (_t, i) => i === 'dish-1',
    now: () => at, log: (m) => logs.push(m),
    fetchImpl: async (url, init) => { if (status === 0) throw new TypeError('fetch failed'); sent.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : null }); return new Response('{}', { status }); }, ...o });
  return { t, sent, logs, set: (s) => { status = s; }, later: (ms) => { at = new Date(at.getTime() + ms); } };
}
const ev = (t, body, headers = {}, more = {}) => t.accept({ body: JSON.stringify({ v: 1, ...body }), headers: { 'user-agent': PHONE, ...headers }, address: '203.0.113.9', tenant, ...more });
const rowsOf = (sent) => sent.flatMap((s) => s.body.rows);

test('sources: a tag wins, own hosts are not a visit, and look-alike hosts are other sites', () => {
  const s = (referrer, tag) => sourceOf({ referrer, tag, ownHosts: tenant.hosts });
  assert.equal(s('www.google.com'), 'google');
  assert.equal(s('google.co.uk'), 'google');
  assert.equal(s('notgoogle.com'), 'other_site');
  assert.equal(s('google.com.evil.example'), 'other_site');
  assert.equal(s('mail.google.com'), 'email');
  assert.equal(s('duckduckgo.com'), 'other_search');
  assert.equal(s('search.yahoo.com'), 'other_search');
  assert.equal(s('l.facebook.com'), 'facebook');
  assert.equal(s('l.instagram.com'), 'instagram');
  assert.equal(s(''), 'direct');
  assert.equal(s('', 'qr'), 'qr');
  assert.equal(s('www.google.com', 'newsletter'), 'email', 'the tag wins');
  assert.equal(s('', 'someone@example.com'), 'direct', 'a tag that is not a known word is never passed on');
  assert.equal(s('BISTRO.example'), null, 'their own site, with or without www');
});

test('devices, bots and the tenant\'s own day', () => {
  assert.equal(deviceOf(PHONE), 'phone');
  assert.equal(deviceOf('Mozilla/5.0 (iPad; CPU OS 19_0 like Mac OS X)'), 'tablet');
  assert.equal(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'computer');
  assert.equal(isBot(PHONE), false);
  for (const b of ['Googlebot/2.1', 'facebookexternalhit/1.1', 'Slackbot-LinkExpanding 1.0', '']) assert.equal(isBot(b), true, b);
  assert.equal(localDay(new Date('2026-12-23T03:00:00Z'), 'America/Chicago'), '2026-12-22');
  assert.equal(localDay(new Date('2026-12-23T03:00:00Z'), 'Asia/Tokyo'), '2026-12-23');
});

test('a visit is a real navigation from outside; reloads, Back and moving around the site are not', async () => {
  const { t, sent } = make();
  await ev(t, { e: 'page_view', p: 'home', r: 'www.google.com', s: '', n: true });
  await ev(t, { e: 'page_view', p: 'home', r: 'www.google.com', s: '', n: false });
  await ev(t, { e: 'page_view', p: 'menu', r: 'bistro.example', s: '', n: true });
  await t.flush();
  const rows = rowsOf(sent);
  assert.deepEqual(rows.filter((r) => r.event === 'visit'), [{ tenant: 't1', surface: 'site', day: '2026-12-22', event: 'visit', page: 'home', source: 'google', device: 'phone', n: 1 }]);
  assert.equal(rows.filter((r) => r.event === 'page_view').reduce((a, r) => a + r.n, 0), 3);
  assert.equal(sent[0].headers.authorization, `Bearer ${KEY}`);
});

test('privacy: a token, an address or an email planted anywhere reaches no count and no log', async () => {
  const { t, sent, logs } = make();
  const SECRET = 'tok_SECRET_9f8e7d';
  for (const body of [
    { e: 'page_view', p: `/order/${SECRET}`, n: true }, { e: 'page_view', p: SECRET, n: true },
    { e: 'page_view', p: 'home', r: `https://x.example/order/${SECRET}`, s: SECRET, n: true },
    { e: 'item_view', p: 'dish', i: SECRET }, { e: 'action', p: 'home', a: SECRET }, { e: SECRET, p: 'home' },
  ]) await ev(t, body, { referer: `https://bistro.example/order/${SECRET}`, cookie: SECRET, 'x-forwarded-for': '203.0.113.9' });
  await t.accept({ body: `{"v":1,"p":"${SECRET}`, headers: { 'user-agent': PHONE }, address: '203.0.113.9', tenant });
  t.outcome(tenant, 'order_placed');
  await t.flush();
  const everything = JSON.stringify([sent, logs]);
  assert.match(everything, /order_placed/, 'control: something was sent');
  assert.ok(!everything.includes('SECRET') && !everything.includes('203.0.113.9') && !everything.includes('iPhone'));
});

test('not counted: Global Privacy Control, bots, staff, a tenant that is not live, and too many from one address', async () => {
  const { t, sent } = make({ perMinute: 3 });
  const v = { e: 'page_view', p: 'home', n: true };
  await ev(t, v, { 'sec-gpc': '1' });
  await ev(t, v, { 'user-agent': 'Googlebot/2.1' });
  await ev(t, v, {}, { staff: true });
  await ev(t, v, {}, { tenant: null });
  assert.equal(t.stats().counting, 0);
  for (let i = 0; i < 10; i++) await ev(t, v);
  await t.flush();
  assert.equal(rowsOf(sent).find((r) => r.event === 'visit').n, 3);
});

test('an order from an uncounted browser is still an order, marked so it stays out of the rate', async () => {
  const { t, sent, logs } = make();
  t.outcome(tenant, 'order_placed', { headers: { 'user-agent': PHONE } });
  t.outcome(tenant, 'order_placed', { headers: { 'user-agent': PHONE, 'sec-gpc': '1' } });
  t.itemsOrdered(tenant, [{ id: 'dish-1', quantity: 2 }, { id: 'dish-1', quantity: 1 }, { id: 'dish-2', quantity: 1 }]);
  t.outcome(tenant, 'made_up');
  await t.flush();
  const rows = rowsOf(sent);
  assert.deepEqual(rows.filter((r) => r.event === 'action').map((r) => [r.source, r.n]), [[undefined, 1], ['uncounted', 1]]);
  assert.deepEqual(rows.filter((r) => r.event === 'item_ordered').map((r) => [r.item, r.n, r.units]), [['dish-1', 1, 3], ['dish-2', 1, 1]]);
  assert.match(logs[0], /made_up/, 'a name missing from the list is said, and never throws into an order');
});

test('admin use: page, action and role from fixed lists, nothing else', async () => {
  const { t, sent } = make();
  t.adminPage(tenant, 'manager', 'menus'); t.adminPage(tenant, 'pat@example.com', 'menus'); t.adminPage(tenant, 'owner', 'not-a-page');
  t.adminAction(tenant, 'owner', 'menu_saved');
  await t.flush();
  assert.deepEqual(rowsOf(sent), [
    { tenant: 't1', surface: 'admin', day: '2026-12-22', event: 'page_view', page: 'menus', role: 'manager', n: 1 },
    { tenant: 't1', surface: 'admin', day: '2026-12-22', event: 'action', action: 'menu_saved', role: 'owner', n: 1 }]);
});

test('SimplexCore down: the same batch is sent again with the same id, and dropped after 15 minutes', async () => {
  const { t, sent, logs, set, later } = make();
  t.outcome(tenant, 'order_placed');
  set(503); await t.flush();
  const first = sent[0].body.batch;
  set(0); await t.flush();
  t.outcome(tenant, 'order_placed');
  set(202); await t.flush();
  assert.equal(sent[1].body.batch, first, 'same id');
  assert.notEqual(sent[2].body.batch, first, 'what came later is its own batch');
  assert.equal(t.stats().waiting, 0);
  t.outcome(tenant, 'order_placed'); set(503); await t.flush(); later(16 * 60_000); await t.flush();
  assert.deepEqual([t.stats().waiting, t.stats().dropped], [0, 1]);
  assert.match(logs.at(-1), /dropped 1 counts/);
  t.outcome(tenant, 'order_placed'); set(401); await t.flush();
  assert.equal(t.stats().waiting, 0, 'a refusal is not retried for ever');
});

test('counts that arrive while a flush is on its way are not lost', async () => {
  let release; const gate = new Promise((r) => { release = r; }); const got = [];
  const t = createTelemetry({ url: 'https://core.example', product: 'restful', key: KEY, names, timers: false,
    fetchImpl: async (_u, i) => { got.push(JSON.parse(i.body)); if (got.length === 1) await gate; return new Response('{}', { status: 202 }); } });
  t.outcome(tenant, 'order_placed');
  const a = t.flush();
  t.outcome(tenant, 'order_placed');
  const b = t.flush();
  release(); await a; await b;
  assert.equal(got.flatMap((g) => g.rows).reduce((x, r) => x + r.n, 0), 2);
});

test('closing a day says so when it was not saved; no key means everything quietly does nothing', async () => {
  const { t, sent, set } = make();
  await t.closeDay('2026-12-21', [{ tenant: 't1', totals: { order_placed: 0 } }]);
  assert.equal(sent.at(-1).method, 'PUT');
  assert.match(sent.at(-1).url, /\/collect\/v1\/days\/restful\/2026-12-21$/);
  set(503); await assert.rejects(t.closeDay('2026-12-21', []), /not saved/);
  await assert.rejects(t.report('t1', 28), /could not be read/);
  const off = createTelemetry({ url: null, product: 'restful', key: null, names, fetchImpl: () => assert.fail('no call') });
  await ev(off, { e: 'page_view', p: 'home', n: true }); off.outcome(tenant, 'order_placed'); await off.flush(); await off.closeDay('2026-12-21', []); await off.stop();
  assert.equal(off.stats().on, false);
});

test('POST /e answers 204 whatever is sent, and refuses more than 1 kB', async () => {
  const { t, sent } = make();
  const h = t.handler({ tenantOf: () => tenant, addressOf: () => 'a' });
  const s = createServer((req, res) => h(req, res)).listen(0);
  await new Promise((r) => s.once('listening', r));
  const post = (body) => fetch(`http://127.0.0.1:${s.address().port}/e`, { method: 'POST', body, headers: { 'user-agent': PHONE } }).then((r) => r.status);
  try {
    assert.equal(await post(JSON.stringify({ v: 1, e: 'page_view', p: 'home', n: true })), 204);
    assert.equal(await post('not json'), 204);
    assert.equal(await post(''), 204);
    assert.equal(await post(JSON.stringify({ v: 1, e: 'page_view', p: 'home', n: true, pad: 'x'.repeat(MAX_BODY) })), 204);
  } finally { s.close(); }
  await t.flush();
  assert.equal(rowsOf(sent).find((r) => r.event === 'visit').n, 1);
});
