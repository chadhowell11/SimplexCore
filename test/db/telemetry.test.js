// Telemetry end to end (D27): a stand-in platform, running the real @simplexit/telemetry package, counts visits, dishes
// and orders, sends them, retries and closes its days; SimplexCore stores them once and reports them back.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { freshDb } from './_db.js';
import { createTelemetry } from '../../packages/telemetry/index.js';

process.env.SXC_DATABASE_URL = await freshDb('sxc_test_telemetry');
process.env.SXC_TOTP_KEY = randomBytes(32).toString('hex');
const KEY = randomBytes(24).toString('hex'), KEY2 = randomBytes(24).toString('hex');
process.env.SXC_TRAFFIC_KEY_RESTFUL = KEY;
process.env.SXC_TRAFFIC_KEY_TATAMIWAY = KEY2;
process.env.SXC_TRAFFIC_KEY_OWNHEALTH = KEY; // set by mistake: it must still be refused
const { migrate } = await import('../../scripts/migrate.js');
const { corePool, closePools } = await import('../../lib/db.js');
const { createApp } = await import('../../app.js');
const { applyBatch, pruneTelemetry, siteTraffic } = await import('../../lib/telemetry-store.js');
const { addDays } = await import('../../lib/logic/telemetry/rows.js');
const { hashPassword } = await import('../../lib/auth/password.js');
const { codeAt, stepOf } = await import('../../lib/auth/totp.js');

const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);
const today = new Date().toISOString().slice(0, 10);
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148 Safari/604.1';
let server, base, cookie;
const send = (path, { key = KEY, body, method = 'POST' } = {}) => fetch(`${base}${path}`, { method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
const api = (path) => fetch(`${base}${path}`, { headers: { cookie } });
const row = (o) => ({ tenant: 't1', surface: 'site', day: today, event: 'visit', page: 'home', source: 'google', device: 'phone', n: 1, ...o });
const batch = (rows, id = randomUUID()) => ({ v: 1, batch: id, rows });
const total = async (tenant, event = 'visit', product = 'restful') => Number((await q('select coalesce(sum(n), 0) as n from core.telemetry_daily where product_key = $1 and tenant_id = $2 and event = $3', [product, tenant, event]))[0].n);

before(async () => {
  await migrate({ log: () => {} });
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3)', ['op@example.com', 'Op', await hashPassword('a long test password')]);
  const post = (path, body, c) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
  const login = await post('/api/auth/login', { email: 'op@example.com', password: 'a long test password' });
  cookie = login.headers.get('set-cookie').split(';')[0];
  const coded = await post('/api/auth/code', { code: codeAt((await login.json()).secret, stepOf(new Date())) }, cookie);
  cookie = (coded.headers.get('set-cookie') || cookie).split(';')[0];
});
after(async () => { server?.close(); await closePools(); });

test('a stand-in platform: visits, a dish, an order, SimplexCore down and back, a closed day, the report', async () => {
  const tenant = { id: 'bistro', timeZone: 'UTC', hosts: ['bistro.example'] };
  let down = false;
  const t = createTelemetry({ url: base, product: 'restful', key: KEY, timers: false, itemAllowed: (_t, i) => i === 'soup', log: () => {},
    names: { pages: ['home', 'menu', 'dish'], taps: ['call_tap'], outcomes: ['order_placed'], adminPages: ['menus'], roles: ['owner'] },
    fetchImpl: (u, i) => (down ? Promise.reject(new TypeError('fetch failed')) : fetch(u, i)) });
  const e = t.handler({ tenantOf: () => tenant, addressOf: () => 'x' });
  const site = createServer((req, res) => e(req, res)).listen(0);
  await new Promise((r) => site.once('listening', r));
  const hit = (body) => fetch(`http://127.0.0.1:${site.address().port}/e`, { method: 'POST', body: JSON.stringify({ v: 1, ...body }), headers: { 'user-agent': PHONE } });
  try {
    await hit({ e: 'page_view', p: 'home', r: 'www.google.com', n: true });
    await hit({ e: 'page_view', p: 'menu', r: 'bistro.example', n: true });
    await hit({ e: 'item_view', p: 'dish', i: 'soup' });
    await hit({ e: 'item_view', p: 'dish', i: 'not-on-the-menu' });
    t.outcome(tenant, 'order_placed'); t.itemsOrdered(tenant, [{ id: 'soup', quantity: 2 }]);
    t.adminPage(tenant, 'owner', 'menus');
    down = true; await t.flush();
    assert.equal(await total('bistro'), 0, 'control: nothing arrived while it was down');
    assert.equal(t.stats().waiting, 1);
    down = false; await t.flush(); await t.flush();
    assert.deepEqual([await total('bistro'), await total('bistro', 'item_view'), await total('bistro', 'item_ordered')], [1, 1, 1]);
    assert.equal((await t.report('bistro', 28)).state, 'too_little', 'counting, no day finished');

    // Yesterday, closed with the platform's own totals; one order more than was counted.
    const y = addDays(today, -1);
    await send('/collect/v1/counts/restful', { body: batch([row({ tenant: 'bistro', day: y, n: 5 }), row({ tenant: 'bistro', day: y, event: 'action', action: 'order_placed', n: 2 })]) });
    await t.closeDay(y, [{ tenant: 'bistro', totals: { order_placed: 3 }, items: [{ id: 'soup', name: 'Soup of the day' }] }, { tenant: 'quiet', totals: {} }]);
    const r = await t.report('bistro', 28);
    assert.equal(r.visits.n, 5, 'only finished days are reported');
    assert.deepEqual(r.gaps.map((g) => [g.counted, g.platform]), [[2, 3]]);
    assert.ok(!JSON.stringify(r).includes('menus'), 'admin use is never in the feed');
    assert.equal((await t.report('quiet', 28)).visits.n, 0);
    assert.equal((await t.report('quiet', 28)).since, y, 'closed with nothing is a true zero');
    assert.equal((await t.report('never-seen', 28)).state, 'not_started');
    await t.closeDay(y, [{ tenant: 'bistro', totals: { order_placed: 2 } }]);
    assert.deepEqual((await t.report('bistro', 28)).gaps, [], 'closing again replaces the totals');
  } finally { site.close(); }
});

test('a batch counts once: sent twice, and six at the same moment', async () => {
  const b = batch([row({ tenant: 'once', n: 4 })]);
  assert.equal((await send('/collect/v1/counts/restful', { body: b })).status, 202);
  const again = await send('/collect/v1/counts/restful', { body: b });
  assert.equal(again.status, 200); assert.equal((await again.json()).repeat, true);
  assert.equal(await total('once'), 4);
  const c = batch([row({ tenant: 'once', n: 1 })]);
  const codes = (await Promise.all(Array.from({ length: 6 }, () => send('/collect/v1/counts/restful', { body: c })))).map((r) => r.status);
  assert.deepEqual(codes.sort(), [200, 200, 200, 200, 200, 202]);
  assert.equal(await total('once'), 5);
});

test('keys: checked before the body, each platform its own, and never OwnHealth', async () => {
  const code = async (path, o) => { const r = await send(path, o); return [r.status, (await r.json()).code]; };
  const body = batch([row({ tenant: 'keys' })]);
  assert.deepEqual(await code('/collect/v1/counts/restful', { key: null, body: '{not json' }), [401, 'TRAFFIC_KEY']);
  assert.deepEqual(await code('/collect/v1/counts/restful', { body: '{not json' }), [400, 'BAD_JSON'], 'control: with the key, the body is read');
  assert.deepEqual(await code('/collect/v1/counts/restful', { key: KEY2, body }), [401, 'TRAFFIC_KEY']);
  assert.deepEqual(await code('/feed/v1/traffic/restful/bistro', { key: KEY2, method: 'GET' }), [401, 'TRAFFIC_KEY']);
  assert.deepEqual(await code('/feed/v1/presence/restful/bistro', { method: 'GET' }), [404, 'FEED_OFF'], 'this key does not turn on the Presence feed');
  assert.deepEqual(await code('/collect/v1/counts/morphsight', { body }), [404, 'TRAFFIC_OFF']);
  assert.deepEqual(await code('/collect/v1/counts/ownhealth', { body }), [404, 'TRAFFIC_OFF']);
  assert.deepEqual(await code(`/collect/v1/days/ownhealth/${addDays(today, -1)}`, { method: 'PUT', body: { v: 1, tenants: [{ tenant: 'x' }] } }), [404, 'TRAFFIC_OFF']);
  assert.equal(Number((await q(`select count(*) as n from core.telemetry_daily where product_key = 'ownhealth' or tenant_id = 'keys'`))[0].n), 0);
  assert.deepEqual(await code('/collect/v1/counts/restful', { body: { v: 1, batch: randomUUID(), rows: [], pad: 'x'.repeat(270_000) } }), [413, 'TOO_LARGE']);
});

test('the switch: off is a 503 that says nothing was saved, and nothing is', async () => {
  process.env.SXC_TELEMETRY = 'off';
  try {
    const r = await send('/collect/v1/counts/restful', { body: batch([row({ tenant: 'off' })]) });
    assert.equal(r.status, 503); assert.match((await r.json()).message, /Nothing was saved/);
  } finally { delete process.env.SXC_TELEMETRY; }
  assert.equal(await total('off'), 0);
});

test('a store failure part-way saves neither the batch id nor its counts, so the retry counts', async () => {
  const id = randomUUID(); const bad = { ...row({ tenant: 'half' }), role: '', action: '', item: '', units: 0, n: 0 }; // n = 0 breaks the table's own check
  await assert.rejects(applyBatch('restful', id, [bad]));
  const ok = await applyBatch('restful', id, [{ ...bad, n: 2 }]);
  assert.equal(ok.repeat, false); assert.equal(await total('half'), 2);
});

test('junk can\'t fill the database: past 2,000 kinds of row, new ones add up together, and orders never do', async () => {
  const views = (from, n) => Array.from({ length: n }, (_, i) => row({ tenant: 'junk', event: 'item_view', page: 'dish', item: `i${from + i}` }));
  await send('/collect/v1/counts/restful', { body: batch(views(0, 1500)) });
  const r = await (await send('/collect/v1/counts/restful', { body: batch([...views(1000, 1500), row({ tenant: 'junk', event: 'action', action: 'order_placed' })]) })).json();
  assert.equal(r.folded, 500);
  const rows = await q(`select item, action, n from core.telemetry_daily where tenant_id = 'junk'`);
  assert.equal(rows.length, 2000 + 2);
  assert.equal(Number(rows.find((x) => x.item === '(other)').n), 500);
  assert.equal(Number(rows.find((x) => x.item === 'i1200').n), 2, 'a row already there keeps counting');
  assert.ok(rows.some((x) => x.action === 'order_placed'));
  assert.equal(await total('junk', 'item_view'), 3000, 'nothing is lost, only its name');
});

test('operators: every website, one tenant, admin use; signed out gets nothing', async () => {
  for (const p of ['/api/traffic', '/api/traffic/admin/restful', '/api/traffic/tenant/restful/bistro', '/api/traffic/results/1']) assert.equal((await fetch(`${base}${p}`)).status, 401, p);
  await send('/collect/v1/counts/restful', { body: batch([row({ tenant: '_platform', n: 9 })]) });
  const all = await (await api('/api/traffic?days=28')).json();
  assert.equal(all.websites.find((w) => w.tenant_id === '_platform').tenant_name, 'Restful\'s own website');
  assert.equal(all.websites.find((w) => w.tenant_id === 'bistro').in_directory, false, 'kept and flagged');
  assert.deepEqual(all.products.map((p) => [p.key_env, p.key_state]), [['SXC_TRAFFIC_KEY_RESTFUL', 'set'], ['SXC_TRAFFIC_KEY_TATAMIWAY', 'set'], ['SXC_TRAFFIC_KEY_MORPHSIGHT', 'not_set']], 'never OwnHealth');
  assert.ok(!JSON.stringify(all).includes(KEY));
  const one = await (await api('/api/traffic/tenant/restful/bistro?days=7')).json();
  assert.equal(one.report.items.list[0]?.name ?? null, null, 'the soup was looked at today, which is not finished');
  assert.equal(one.admin.pages[0].label, 'Menus');
  assert.equal((await (await api('/api/traffic/admin/restful')).json()).pages[0].tenants, 1);
  assert.equal((await api('/api/traffic/admin/ownhealth')).status, 404);
  assert.equal((await api('/api/traffic?days=5')).status, 400);
});

test('Results: only for a linked tenant, "not started" before any counting, and the score is untouched', async () => {
  const c = (await q(`insert into core.companies (name) values ('Bistro') returning id`))[0].id;
  assert.deepEqual((await (await api(`/api/traffic/results/${c}`)).json()).results, [], 'a prospect has no Results');
  const op = (await q('select id from core.operators'))[0].id;
  await q(`insert into core.company_links (product_key, tenant_id, company_id, linked_by) values ('restful', 'untracked', $1, $2)`, [c, op]);
  const { results } = await (await api(`/api/traffic/results/${c}`)).json();
  assert.equal(results[0].results.state, 'not_started'); assert.equal(results[0].start_here, null);
});

test('a platform that went silent is named on the overview; pruning keeps 25 months and 48 hours', async () => {
  const kinds = async () => (await (await api('/api/overview')).json()).attention.filter((a) => a.kind === 'telemetry').map((a) => a.product_key);
  assert.deepEqual(await kinds(), []);
  await q(`update core.telemetry_days set closed_at = now() - interval '3 days'`);
  assert.deepEqual(await kinds(), ['restful']);
  assert.equal((await siteTraffic('restful', 'bistro', 28)).state, 'stale');
  await q(`insert into core.telemetry_daily (product_key, tenant_id, surface, day, event, n) values ('restful','old','site', current_date - interval '26 months','visit',1), ('restful','old','site', current_date - interval '24 months','visit',1)`);
  await q(`update core.telemetry_batches set received_at = now() - interval '49 hours' where batch_id = (select batch_id from core.telemetry_batches limit 1)`);
  const had = (await q('select count(*)::int as n from core.telemetry_batches'))[0].n;
  await pruneTelemetry();
  assert.equal(await total('old'), 1);
  assert.equal((await q('select count(*)::int as n from core.telemetry_batches'))[0].n, had - 1);
});
