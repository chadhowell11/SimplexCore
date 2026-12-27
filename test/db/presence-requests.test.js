// Scans a platform asks for (D38): the key comes first, asking twice is one request, a sign-up is linked and becomes the
// baseline once, a failure is tried again and then says why, and a rescan follows a tenant to its live address.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { freshDb } from './_db.js';

process.env.SXC_DATABASE_URL = await freshDb('sxc_test_requests');
process.env.SXC_TOTP_KEY = randomBytes(32).toString('hex');
process.env.SXC_FEED_KEY_RESTFUL = 'r'.repeat(40);
process.env.SXC_FEED_KEY_OWNHEALTH = 'o'.repeat(40);
process.env.SXC_GOOGLE_KEY = 'test-google-key';

const { migrate } = await import('../../scripts/migrate.js');
const { corePool, closePools } = await import('../../lib/db.js');
const { createApp } = await import('../../app.js');
const { PROFILES } = await import('../../lib/logic/presence/profiles.js');
const { HttpError } = await import('../../lib/errors.js');
const store = await import('../../lib/presence-store.js');
const reqs = await import('../../lib/presence-requests.js');
const rescans = await import('../../lib/presence-rescans.js');
const monitor = await import('../../lib/monitor.js');

const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);
let server, base, opId;
before(async () => {
  await migrate({ log: () => {} });
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  opId = (await q(`insert into core.operators (email, name, password_hash) values ('p@example.com', 'P', 'x') returning id`))[0].id;
});
after(async () => { server?.close(); await closePools(); });

const ask = (body, { product = 'restful', key = 'r'.repeat(40), raw = null } = {}) => fetch(`${base}/feed/v1/presence/${product}/requests`, { method: 'POST',
  headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: raw ?? JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
const feed = (tenant) => fetch(`${base}/feed/v1/presence/restful/${tenant}`, { headers: { authorization: `Bearer ${'r'.repeat(40)}` } }).then(async (r) => ({ status: r.status, body: await r.json() }));
const row = async (ref) => (await q('select * from core.presence_requests where ref = $1', [ref]))[0];

/** @type {any[]} */ const asked = [];
/** Stands in for the gathering: what a scan of this input would find, with enough read to score. */
const collect = async (input) => {
  asked.push(input);
  const url = input.website ? `https://${String(input.website).replace(/^https?:\/\//, '').replace(/\/$/, '')}/` : null;
  return { profile: PROFILES.restaurant, industry: { key: 'restaurant', source: 'operator', confidence: null, why: 'Chosen by the operator.' }, name: null, website: url, placeId: input.placeId || null,
    facts: { website: { state: 'absent', why: 'The Google listing has no website.', url }, google: { state: 'read', place: { id: 'ChIJ_x_1234567', address: '1 Quay St', rating: 4.5, reviews: 90 } }, speed: { state: 'none' },
      search: { state: 'read', queries: [{ q: 'seafood near me', rank: 4 }, { q: 'dinner springfield', rank: null }], ahead: [{ id: 'ChIJ_secret_1', name: 'The Copper Pot' }, { id: 'ChIJ_gone_12' }] }, design: { state: 'none' } } };
};
// A few ms ahead: Postgres stamps next_try_at in microseconds and a Date is cut to milliseconds, so a request asked for in
// the same millisecond would read as not due yet. The server just takes it on its next pass.
const soon = () => new Date(Date.now() + 5);
const run = (o = {}) => reqs.runRequests({ collect, log: () => {}, now: soon, ...o });
const demo = (n, extra = {}) => ({ ref: `demo:${n}`, kind: 'demo_request', name: `Cafe ${n}`, city: 'Springfield', website: `cafe${n}.example`, ...extra });

test('the key is checked before the body; OwnHealth is refused even with a key', async () => {
  assert.equal((await ask(null, { key: null, raw: '{broken' })).status, 401);
  assert.equal((await ask(demo(0), { key: 'x'.repeat(40) })).body.code, 'FEED_KEY');
  assert.equal((await ask(demo(0), { product: 'tatamiway' })).body.code, 'FEED_OFF');
  assert.equal((await ask(demo(0), { product: 'ownhealth', key: 'o'.repeat(40) })).body.code, 'FEED_OFF');
  assert.equal((await ask({ ...demo(0), email: 'pat@example.com' })).body.code, 'VALIDATION');
  assert.equal((await q('select count(*)::int n from core.presence_requests'))[0].n, 0);
});

test('a demo request is kept, answered at once, scanned later as a draft; asking twice is one request', async () => {
  const a = await ask(demo(1));
  assert.deepEqual([a.status, a.body], [202, { state: 'waiting', repeat: false }]);
  assert.deepEqual((await ask(demo(1))).body, { state: 'waiting', repeat: true });
  assert.deepEqual(await run(), { done: 1, failed: 0 });
  const r = await row('demo:1');
  assert.equal(r.state, 'done');
  const { scan, links } = await store.getScan(String(r.scan_id));
  assert.deepEqual([scan.source, scan.status, scan.is_baseline, scan.company_name, scan.created_by, links.length], ['request', 'draft', false, 'Cafe 1', null, 0]);
  assert.match(scan.industry_why, /Restful/);
  assert.deepEqual([asked[0].query, asked[0].industry], ['Cafe 1 Springfield', 'restaurant']);
  const again = await ask(demo(1));
  assert.deepEqual([again.status, again.body.state], [200, 'done']);
  assert.deepEqual(await run(), { done: 0, failed: 0 }, 'not scanned twice');
});

test('a sign-up is linked and its scan is the baseline; the feed says nothing until it is approved', async () => {
  const up = { ref: 'signup:t1', kind: 'sign_up', name: 'Harbor Street Kitchen', website: 'harbor.example', tenant_id: 't1' };
  await ask(up); await run();
  assert.equal(asked.at(-1).query, null, 'by the site it named, never by a name search');
  const id = String((await row('signup:t1')).scan_id);
  const s = await store.getScan(id);
  assert.deepEqual([s.scan.is_baseline, s.scan.status, s.links.map((l) => l.tenant_id)], [true, 'draft', ['t1']]);
  let f = (await feed('t1')).body;
  assert.deepEqual([f.latest, f.scan_every], [null, 'monthly']); assert.match(f.next_scan, /^\d{4}-\d\d-01T/);

  await store.decideScan(id, 'approve', { operatorId: opId });
  f = (await feed('t1')).body;
  assert.equal(f.latest.score, s.scan.score); assert.ok(f.latest.band && f.latest.version && f.latest.checked_points >= 40);
  assert.equal(f.latest.address, '1 Quay St');
  assert.deepEqual(f.latest.search, { queries: [{ q: 'seafood near me', rank: 4 }, { q: 'dinner springfield', rank: null }], ahead: [{ name: 'The Copper Pot' }] });
  assert.ok(!JSON.stringify(f).includes('ChIJ'), 'no listing ids');
  assert.ok(f.latest.checks.every((c) => c.why));
  assert.deepEqual(f.trend.map((p) => [p.id, p.baseline]), [[id, true]]);

  // A second scan asked for the same tenant is another scan, never another baseline.
  await ask({ ...up, ref: 'signup:t1b' }); await run();
  assert.equal((await store.getScan(String((await row('signup:t1b')).scan_id))).scan.is_baseline, false);
  assert.equal((await store.getScan(id)).scan.is_baseline, true);
});

test('a failure waits 5 minutes, then an hour, then stays failed with why until someone tries it again', async () => {
  await ask(demo(2));
  const t0 = new Date(Date.now() + 1000); const at = (min) => () => new Date(t0.getTime() + min * 60_000);
  const down = async () => { throw new Error('Google is down'); };
  assert.deepEqual(await run({ collect: down, now: at(0) }), { done: 0, failed: 1 });
  assert.deepEqual(await run({ now: at(4) }), { done: 0, failed: 0 }, 'not yet');
  assert.equal((await run({ collect: down, now: at(6) })).failed, 1);
  assert.deepEqual(await run({ now: at(60) }), { done: 0, failed: 0 });
  assert.equal((await run({ collect: down, now: at(70) })).failed, 1);
  let r = await row('demo:2');
  assert.deepEqual([r.state, r.attempts, r.last_error], ['failed', 3, 'Google is down']);
  assert.deepEqual((await reqs.openRequests()).map((x) => [x.name, x.state]), [['Cafe 2', 'failed']]);
  await reqs.retryRequest(String(r.id), { operatorId: opId });
  await assert.rejects(reqs.retryRequest(String(r.id), { operatorId: opId }), /isn't waiting to be tried again/);
  assert.equal((await run({ now: () => new Date(Date.now() + 1000) })).done, 1);
  r = await row('demo:2');
  assert.equal(r.state, 'done');
  assert.deepEqual(await reqs.openRequests(), []);
});

test('a website that isn\'t one: a demo is scanned by name; a sign-up fails at once and isn\'t tried again', async () => {
  const picky = async (input) => { if (input.website) throw new HttpError(400, 'VALIDATION', 'That isn\'t a website address.'); return collect({ ...input, placeId: 'ChIJ_by_name_1' }); };
  await ask(demo(3, { website: 'not a site' }));
  assert.equal((await run({ collect: picky })).done, 1);
  await ask({ ref: 'signup:t2', kind: 'sign_up', name: 'Two', website: 'not a site', tenant_id: 't2' });
  assert.equal((await run({ collect: picky })).failed, 1);
  assert.deepEqual([(await row('signup:t2')).state, (await row('signup:t2')).attempts], ['failed', 1]);
});

test('a scheduled rescan reads the tenant\'s own live address, and stays the same company', async () => {
  const cid = (await store.getScan(String((await row('signup:t1')).scan_id))).scan.company_id;
  const site = async () => (await store.rescansDue(new Date(Date.now() + 70 * 86_400_000))).find((c) => c.id === String(cid)).input.website;
  assert.equal(await site(), 'https://harbor.example/');
  await q(`insert into core.tenants (product_key, tenant_id, slug, name, status, first_seen_at, seen_at) values ('restful','t1','harbor','Harbor','draft',now(),now())`);
  await q(`insert into core.domains (product_key, host, tenant_id, is_primary, state, verified_at, first_seen_at, seen_at) values ('restful','newharbor.example','t1',true,'verified',now(),now(),now())`);
  assert.equal(await site(), 'https://harbor.example/', 'not live yet');
  await q(`update core.tenants set status = 'live' where tenant_id = 't1'`);
  assert.equal(await site(), 'https://newharbor.example');
  const n = (await q('select count(*)::int n from core.companies'))[0].n;
  const r = await rescans.monthlyRescans({ now: new Date(Date.now() + 70 * 86_400_000), collect, log: () => {} });
  assert.ok(r.done >= 1); assert.deepEqual(r.failed, []);
  assert.equal((await q('select count(*)::int n from core.companies'))[0].n, n, 'a new address is not a new company');
  assert.equal((await q('select host from core.companies where id = $1', [cid]))[0].host, 'newharbor.example');
});

test('a platform can ask for so many a day; switched off, requests wait', async () => {
  await q(`insert into core.presence_requests (product_key, ref, kind, name) select 'restful', 'fill:' || i, 'demo_request', 'Fill' from generate_series(1, $1) i`, [reqs.DAILY_LIMIT]);
  assert.deepEqual([(await ask(demo(9))).status, (await ask(demo(1))).status], [429, 200], 'a repeat is still answered');
  let ran = 0; const go = async () => { ran += 1; return { done: 0, failed: 0 }; };
  process.env.SXC_PRESENCE = 'off';
  try { assert.equal(await monitor.requestTick({ run: go }), null); } finally { delete process.env.SXC_PRESENCE; }
  await monitor.requestTick({ run: go });
  assert.equal(ran, 1);
});
