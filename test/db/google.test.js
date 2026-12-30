// Google Business Profile end to end (D55) against a stand-in for Google: connecting, choosing a profile, reviews,
// replies, posts, photos and hours, what happens when Google says no or says nothing, and everything we must forget.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { freshDb } from './_db.js';
import { fakeGoogle } from '../helpers/fake-google.js';

process.env.SXC_DATABASE_URL = await freshDb('sxc_test_google');
const KEY = randomBytes(24).toString('hex'), KEY2 = randomBytes(24).toString('hex');
Object.assign(process.env, { SXC_TOTP_KEY: randomBytes(32).toString('hex'), SXC_GBP_SEAL_KEY: randomBytes(32).toString('hex'), SXC_PUBLIC_ORIGIN: 'https://core.example.com', SXC_GBP_CLIENT_ID: 'client-1', SXC_GBP_CLIENT_SECRET: 'client-secret',
  SXC_GBP_KEY_RESTFUL: KEY, SXC_GBP_KEY_TATAMIWAY: KEY2, SXC_GBP_KEY_OWNHEALTH: KEY });
const g = await fakeGoogle({ id: 'client-1', secret: 'client-secret' });
process.env.SXC_TEST_GBP_BASE = g.url;
const { migrate } = await import('../../scripts/migrate.js');
const { corePool, closePools } = await import('../../lib/db.js');
const { createApp } = await import('../../app.js');
const { googleTick, pruneGoogle } = await import('../../lib/google-store.js');
const { hashPassword } = await import('../../lib/auth/password.js');
const { codeAt, stepOf } = await import('../../lib/auth/totp.js');

const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);
const T = '/gbp/v1/restful/t1', T2 = '/gbp/v1/restful/t2', D = '/gbp/v1/tatamiway/d1';
const BACK = { [T]: 'https://harbor.example/admin/google?tab=setup', [T2]: 'https://noodle.example/admin', [D]: 'https://dojo.example/admin' };
const keyFor = (path) => (path.startsWith(D) ? KEY2 : KEY);
let server, base, cookie;
const call = async (method, path, body, key = keyFor(path)) => {
  const r = await fetch(`${base}${path}`, { method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const visit = (path) => fetch(`${base}${path}`, { redirect: 'manual' });
const admin = async (path) => (await fetch(`${base}${path}`, { headers: { cookie } })).json();
async function approve(t, query = 'code=good-code') {
  const s = await call('POST', `${t}/connect`, { return_url: BACK[t] }); assert.equal(s.status, 200, JSON.stringify(s.body));
  const dialog = new URL(s.body.url), state = dialog.searchParams.get('state');
  return { dialog, state, url: new URL((await visit(`/gbp/callback?${query}&state=${state}`)).headers.get('location')) };
}
async function connect(t = T, location = '11') {
  const { url } = await approve(t); const r = await call('POST', `${t}/connect/confirm`, { code: url.searchParams.get('google_code') }); assert.equal(r.status, 200, JSON.stringify(r.body));
  return location ? (await call('PUT', `${t}/location`, { location_id: location })).body : r.body;
}
let n = 0;
const post = (o = {}, t = T) => call('POST', `${t}/posts`, { approved: true, ref: `p${++n}`, message: 'Oysters are in', ...o });
const REVIEW = { reviewId: 'r1', starRating: 'FIVE', comment: 'SECRETREVIEW lovely', reviewer: { displayName: 'Pat Guest' }, createTime: '2026-12-01T00:00:00Z', updateTime: '2026-12-01T00:00:00Z' };

before(async () => {
  await migrate({ log: () => {} });
  await q(`insert into core.tenants (product_key, tenant_id, name) values ('restful','t1','Harbor Kitchen'), ('restful','t2','Noodle Bar'), ('tatamiway','d1','Quiet Dojo')`);
  await q(`insert into core.domains (product_key, host, tenant_id, state) values ('restful','harbor.example','t1','active'), ('restful','noodle.example','t2','active'), ('tatamiway','dojo.example','d1','active')`);
  server = createApp().listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
  await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3)', ['op@example.com', 'Op', await hashPassword('a long test password')]);
  const go = (path, body, c) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
  const login = await go('/api/auth/login', { email: 'op@example.com', password: 'a long test password' }); cookie = login.headers.get('set-cookie').split(';')[0];
  const coded = await go('/api/auth/code', { code: codeAt((await login.json()).secret, stepOf(new Date())) }, cookie); cookie = (coded.headers.get('set-cookie') || cookie).split(';')[0];
});
const PROFILES = structuredClone(g.profiles), HOURS = structuredClone(g.hours);
beforeEach(async () => {
  await q('truncate core.google_connects, core.google_connections, core.google_posts');
  Object.assign(g, { fail: [], posts: [], replies: [], calls: [], revoked: [], reviews: [REVIEW], dead: new Set(), expired: new Set(), person: '5001', postState: 'LIVE', granted: 'openid https://www.googleapis.com/auth/business.manage', profiles: structuredClone(PROFILES), hours: structuredClone(HOURS) });
  delete process.env.SXC_GBP;
});
after(async () => { server?.close(); await g.close(); await closePools(); });

test('the key: refused with the wrong one, never for OwnHealth, only for its own platform, before the body is read', async () => {
  assert.equal((await call('GET', `${T}/connection`, undefined, null)).status, 401); assert.equal((await call('GET', `${T}/connection`, undefined, KEY2)).status, 401);
  for (const p of ['morphsight', 'ownhealth']) assert.equal((await call('GET', `/gbp/v1/${p}/x/connection`)).body.code, 'GOOGLE_NOT_FOR_PLATFORM', p);
  const r = await fetch(`${base}${T}/posts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' }); assert.equal(r.status, 401);
  assert.deepEqual((await call('GET', `${T}/connection`)).body, { state: 'none', location: null, problem: null, connected_at: null }, 'control');
});

test('connecting: Google\'s screen, back to the tenant, confirmed by the platform, a profile chosen; no token ever leaves', async () => {
  const { url, state, dialog } = await approve(T);
  assert.deepEqual(['client_id', 'redirect_uri', 'access_type', 'scope'].map((k) => dialog.searchParams.get(k)), ['client-1', 'https://core.example.com/gbp/callback', 'offline', 'openid https://www.googleapis.com/auth/business.manage']);
  assert.deepEqual([url.host, url.searchParams.get('tab'), url.searchParams.get('google')], ['harbor.example', 'setup', 'confirm']);
  assert.equal((await visit(`/gbp/callback?code=good-code&state=${state}`)).status, 400, 'the state works once');
  assert.equal((await call('GET', `${T}/connection`)).body.state, 'none', 'nothing counts until the platform confirms');
  const code = url.searchParams.get('google_code');
  assert.equal((await call('POST', `${T2}/connect/confirm`, { code })).status, 409, 'another tenant can\'t take it'); assert.equal((await call('POST', `${D}/connect/confirm`, { code })).status, 409, 'nor another platform');
  assert.equal((await call('POST', `${T}/connect/confirm`, { code })).body.state, 'choose_location'); assert.equal((await call('POST', `${T}/connect/confirm`, { code })).status, 409, 'the code works once');
  assert.equal((await post()).body.code, 'CHOOSE_LOCATION');
  const locations = (await call('GET', `${T}/locations`)).body.locations;
  assert.deepEqual(locations.map((l) => [l.id, l.address, l.verified]), [['11', '1 Dock St, Harborview, LA', true], ['22', null, false]], 'every account, each profile once');
  assert.equal((await call('PUT', `${T}/location`, { location_id: '99' })).status, 400);
  const c = (await call('PUT', `${T}/location`, { location_id: '11' })).body; assert.deepEqual([c.state, c.location.title], ['connected', 'Harbor Kitchen']);
  const seen = JSON.stringify([locations, c, await admin('/api/google'), await admin('/api/overview'), await admin('/api/tenants/restful/t1'), await q('select * from core.google_connections'), await q('select * from core.google_connects')]);
  assert.match(seen, /Harbor Kitchen/); assert.doesNotMatch(seen, /refresh-\d|access-\d|client-secret/);
});

test('a return address elsewhere, a cancel, an unticked permission and a bad code all end with nothing kept', async () => {
  for (const u of ['https://evil.example/', BACK[T2], 'http://harbor.example/', null]) assert.equal((await call('POST', `${T}/connect`, { return_url: u })).body.code, 'RETURN_URL', String(u));
  assert.equal((await approve(T, 'error=access_denied')).url.searchParams.get('google'), 'cancelled'); assert.equal((await approve(T, 'code=bad')).url.searchParams.get('google'), 'failed');
  g.granted = 'openid'; assert.equal((await approve(T)).url.searchParams.get('google'), 'not_allowed');
  assert.equal((await q('select 1 from core.google_connects where refresh_enc is not null')).length, 0);
});

test('reviews pass through and are never kept; none on an unverified profile is not "no reviews"', async () => {
  await connect();
  const r = (await call('GET', `${T}/reviews`)).body;
  assert.deepEqual([r.reviews[0].id, r.reviews[0].rating, r.reviews[0].reviewer.name, r.total, r.average, r.next_page_token], ['r1', 5, 'Pat Guest', 120, 4.5, 'page-2']);
  await call('GET', `${T}/reviews?page_token=page-2`); assert.equal(g.calls.at(-1).query.pageToken, 'page-2'); assert.equal(g.calls.at(-1).path, '/accounts/a1/locations/11/reviews');
  const tables = (await q(`select table_name from information_schema.tables where table_schema = 'core' and table_name like 'google%'`)).map((t) => t.table_name); assert.equal(tables.length, 3);
  for (const t of tables) assert.doesNotMatch(JSON.stringify(await q(`select * from core.${t}`)), /SECRETREVIEW|Pat Guest/);
  const single = await call('GET', `${T}/reviews/r1`); assert.deepEqual([single.status, single.body.review.id, single.body.review.rating], [200, 'r1', 5]);
  const gone = await call('GET', `${T}/reviews/nope`); assert.deepEqual([gone.status, gone.body.code], [404, 'GOOGLE_GONE'], 'deleted is said, not an outage');
  g.fail = [{ on: /reviews\/r1$/, how: 'hang' }]; assert.equal((await call('GET', `${T}/reviews/r1`)).status, 502, 'an outage is not "deleted"');
  g.reviews = []; assert.deepEqual((await call('GET', `${T}/reviews`)).body, { reviews: [], total: 0, average: null, next_page_token: null });
  g.profiles.a1[0].metadata = {}; assert.equal((await call('GET', `${T}/reviews`)).body.code, 'NOT_VERIFIED');
  g.fail = [{ on: /reviews$/, how: 'hang' }]; assert.equal((await call('GET', `${T}/reviews`)).status, 502, 'a failed read says so');
});

test('a reply, an edit, a post and hours need a person\'s approval; without it Google hears nothing', async () => {
  await connect(); g.calls = [];
  for (const [m, p, b] of [['PUT', 'reviews/r1/reply', { comment: 'Thanks' }], ['POST', 'posts', { ref: 'x', message: 'Hi' }], ['PATCH', 'posts/x', { message: 'Hi' }], ['PUT', 'hours', { special: [] }]]) for (const approved of [undefined, 'true', false]) assert.equal((await call(m, `${T}/${p}`, { ...b, approved })).body.code, 'APPROVAL_NEEDED', p);
  assert.equal(g.calls.length, 0);
  const r = await call('PUT', `${T}/reviews/r1/reply`, { approved: true, comment: 'Thanks, Pat' }); assert.deepEqual([r.status, r.body.reply.comment, r.body.reply.state], [200, 'Thanks, Pat', 'pending']); assert.deepEqual(g.replies, [{ id: 'r1', comment: 'Thanks, Pat' }]);
  assert.equal((await call('PUT', `${T}/reviews/nope/reply`, { approved: true, comment: 'x' })).status, 404); assert.equal((await call('DELETE', `${T}/reviews/r1/reply`)).status, 200);
  g.fail = [{ on: /reply$/, how: 'hang' }]; assert.match((await call('PUT', `${T}/reviews/r1/reply`, { approved: true, comment: 'x' })).body.message, /safe to try again/);
});

test('hours: only what was sent is written, and the answer is what Google has', async () => {
  await connect(); assert.deepEqual((await call('GET', `${T}/hours`)).body.regular, [{ day: 'monday', open: '11:00', close: '22:30', close_day: 'monday' }]);
  const r = await call('PUT', `${T}/hours`, { approved: true, special: [{ date: '2027-01-01', closed: true }] });
  assert.equal(g.calls.at(-1).query.updateMask, 'specialHours'); assert.deepEqual([r.body.regular.length, r.body.special], [1, [{ date: '2027-01-01', closed: true }]]);
  assert.equal((await call('PUT', `${T}/hours`, { approved: true, regular: [] })).status, 400);
});

test('posts and photos reach Google; the words are not kept; the same ref never posts twice', async () => {
  await connect();
  const same = { ref: 'once', photo: 'https://img.example.com/a.jpg' }, all = await Promise.all([1, 2, 3, 4].map(() => post(same)));
  assert.equal(g.posts.length, 1); assert.equal(all.filter((r) => !r.body.repeat).length, 1); assert.equal((await post(same)).body.repeat, true); assert.equal((await post({ ...same, message: 'Else' })).body.code, 'REF_USED');
  const p = (await call('GET', `${T}/posts/once`)).body.post; assert.deepEqual([p.state, p.permalink], ['posted', 'https://local.example/1']);
  assert.equal((await post({ kind: 'photo', message: undefined, photo: 'https://img.example.com/b.jpg', ref: 'ph' })).body.post.state, 'posted'); assert.equal(g.posts[1].what, 'media');
  assert.doesNotMatch(JSON.stringify(await q('select * from core.google_posts')), /Oysters|img\.example/);
  assert.equal((await call('PATCH', `${T}/posts/once`, { approved: true, message: 'Oysters are gone' })).status, 200); assert.equal(g.posts[0].summary, 'Oysters are gone'); assert.equal((await call('PATCH', `${T}/posts/ph`, { approved: true, message: 'x' })).status, 409);
  for (const ref of ['once', 'ph', 'once']) assert.equal((await call('DELETE', `${T}/posts/${ref}`)).body.post.state, 'deleted'); assert.ok(g.posts.every((x) => x.gone));
  assert.equal((await call('GET', `${T}/posts/none`)).status, 404);
});

test('when Google fails: a clear no may be sent again, no clear answer never is', async () => {
  await connect();
  g.fail = [{ on: /localPosts$/, status: 400, error: { message: 'Photo is too small' } }]; let r = await post({ ref: 'a' }); assert.deepEqual([r.body.post.state, r.body.post.can_send_again], ['refused', true]); assert.match(r.body.post.detail, /too small/);
  assert.equal((await post({ ref: 'a' })).body.post.state, 'posted');
  for (const [ref, f] of [['b', { how: 'after' }], ['c', { how: 'garbage' }], ['d', { status: 503, error: {} }]]) {
    g.fail = [{ on: /localPosts$/, ...f }]; r = await post({ ref }); assert.deepEqual([r.body.post.state, r.body.post.can_send_again], ['unknown', false], ref);
    const had = g.posts.length; assert.deepEqual([(await post({ ref })).body.repeat, g.posts.length], [true, had]);
  }
  await q(`update core.google_posts set state = 'sending', updated_at = now() - interval '6 minutes' where ref = 'a'`); await googleTick();
  assert.equal((await call('GET', `${T}/posts/a`)).body.post.state, 'unknown', 'a restart in the middle');
  assert.deepEqual((await admin('/api/google')).posts.map((p) => p.ref).sort(), ['a', 'b', 'c', 'd']);
});
test('sign-in trouble before the post: nothing was posted, and it may be sent again', async () => {
  g.person = '7001'; const { url } = await approve(T); await call('POST', `${T}/connect/confirm`, { code: url.searchParams.get('google_code') });
  await q(`update core.google_connections set state = 'connected', account_id = 'a1', location_id = '11'`); // no call made yet, so no access token is held
  g.fail = [{ on: /token$/, how: 'hang' }]; const r = await post({ ref: 's' }); assert.deepEqual([r.body.post.state, r.body.post.can_send_again, g.posts.length], ['not_sent', true, 0]); assert.equal((await post({ ref: 's' })).body.post.state, 'posted');
});

test('a post Google is still checking becomes posted or taken down only when Google says so', async () => {
  await connect(); g.postState = 'PROCESSING';
  let r = await post({ ref: 'a' }); assert.deepEqual([r.status, r.body.post.state], [202, 'processing']); await post({ ref: 'b' });
  const due = () => q('update core.google_posts set next_check_at = now()');
  await due(); await googleTick(); assert.equal((await q(`select 1 from core.google_posts where state = 'processing'`)).length, 2, 'control');
  g.postState = 'LIVE'; assert.equal((await call('GET', `${T}/posts/a`)).body.post.state, 'posted'); g.postState = 'REJECTED'; await due(); await googleTick();
  r = (await call('GET', `${T}/posts/b`)).body.post; assert.deepEqual([r.state, r.can_send_again], ['rejected', false]);
});

test('an expired hour is renewed quietly; a permission taken away says reconnect; connecting again keeps the profile', async () => {
  await connect(); g.expired.add(`access-${g.tokens}`); assert.equal((await call('GET', `${T}/reviews`)).status, 200, 'renewed');
  g.dead.add(`refresh-5001-${g.issued}`); g.expired.add(`access-${g.tokens}`);
  assert.equal((await post({ ref: 'x' })).body.post.state, 'reconnect'); assert.equal((await call('GET', `${T}/connection`)).body.state, 'reconnect'); assert.equal((await post()).body.code, 'RECONNECT');
  assert.ok((await admin('/api/overview')).attention.some((i) => i.kind === 'google' && /Harbor Kitchen/.test(i.text)));
  const c = await connect(T, null); assert.deepEqual([c.state, c.location.id], ['connected', '11']); assert.equal((await post({ ref: 'x' })).body.post.state, 'posted');
  g.fail = [{ on: /locations\/11$/, how: 'hang' }]; assert.equal((await call('POST', `${T}/connection/check`)).body.state, 'connected', 'Google being down is not a dead connection');
  g.fail = [{ on: /locations\/11$/, status: 403, error: { details: [{ reason: 'SERVICE_DISABLED' }] } }]; assert.equal((await call('POST', `${T}/connection/check`)).body.state, 'connected', 'nor is our own project being unready');
  g.profiles = { a1: [], a2: [] }; assert.equal((await call('POST', `${T}/connection/check`)).body.state, 'reconnect', 'no longer a manager');
});

test('disconnect: our copy goes at once; Google\'s permission stays only while another tenant relies on the same person', async () => {
  await connect(); await connect(D); await post();
  assert.deepEqual((await call('DELETE', `${T}/connection`)).body, { disconnected: true, removed_on_google: false }); assert.deepEqual(g.revoked, []); assert.equal((await post({}, D)).body.post.state, 'posted', 'the other tenant is untouched');
  assert.deepEqual((await call('DELETE', `${D}/connection`)).body, { disconnected: true, removed_on_google: true }); assert.equal(g.revoked.length, 1); assert.equal((await q('select 1 from core.google_connections')).length, 0);
  await connect(); g.person = '5002'; await connect(T, null); assert.equal(g.revoked.length, 2, 'somebody else connecting lets the first person go');
});

test('housekeeping: what Google tells us goes within 30 days; an unconfirmed connect and a tenant long gone are let go', async () => {
  await approve(T); await q(`update core.google_connects set expires_at = now() - interval '1 minute'`); await pruneGoogle(); assert.equal((await q('select 1 from core.google_connects')).length, 0); assert.equal(g.revoked.length, 1);
  await connect(); await post({ ref: 'old' }); await q(`update core.google_connections set seen_at = now() - interval '29 days', checked_at = now()`); await q(`update core.google_posts set updated_at = now() - interval '27 days'`); await pruneGoogle();
  assert.equal((await call('GET', `${T}/connection`)).body.location.title, null); assert.ok((await call('GET', `${T}/posts/old`)).body.post.permalink, 'control');
  await q(`update core.google_connections set checked_at = now() - interval '8 days'`); await q(`update core.google_posts set updated_at = now() - interval '29 days'`); await pruneGoogle();
  assert.equal((await call('GET', `${T}/connection`)).body.location.title, 'Harbor Kitchen', 'read again each week'); assert.equal((await call('GET', `${T}/posts/old`)).body.post.permalink, null); assert.equal((await post({ ref: 'old' })).body.repeat, true, 'and still never posted twice');
  await call('DELETE', `${T}/connection`); await q(`update core.google_posts set left_at = now() - interval '29 days'`); await pruneGoogle(); assert.equal((await q('select 1 from core.google_posts')).length, 0);
  await connect(T2); await q(`update core.tenants set gone_at = now() - interval '31 days' where tenant_id = 't2'`); await pruneGoogle(); assert.equal((await q('select 1 from core.google_connections')).length, 0); await q(`update core.tenants set gone_at = null where tenant_id = 't2'`);
});

test('switches: off sends nothing but still disconnects; not configured and a new client are their own states', async () => {
  await connect(); process.env.SXC_GBP = 'off'; g.calls = [];
  assert.equal((await call('GET', `${T}/reviews`)).body.code, 'GOOGLE_OFF'); assert.equal((await call('GET', `${T}/connection`)).body.state, 'connected'); assert.equal((await call('DELETE', `${T}/connection`)).body.disconnected, true); assert.equal(g.calls.length, 0); delete process.env.SXC_GBP;
  await connect(); process.env.SXC_GBP_CLIENT_ID = 'client-2'; try { assert.equal((await call('GET', `${T}/connection`)).body.state, 'reconnect'); assert.equal((await post()).body.code, 'RECONNECT'); } finally { process.env.SXC_GBP_CLIENT_ID = 'client-1'; }
  delete process.env.SXC_GBP_CLIENT_SECRET; try { const r = await call('POST', `${T}/connect`, { return_url: BACK[T] }); assert.deepEqual([r.status, r.body.code], [503, 'GOOGLE_NOT_CONFIGURED']); assert.match(r.body.message, /SXC_GBP_CLIENT_SECRET/); } finally { process.env.SXC_GBP_CLIENT_SECRET = 'client-secret'; }
});

test('the console: operators only, and Disconnect is recorded', async () => {
  assert.equal((await fetch(`${base}/api/google`)).status, 401); await connect();
  const go = () => fetch(`${base}/api/google/disconnect`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', origin: 'https://core.example.com' }, body: JSON.stringify({ product: 'restful', tenant: 't1' }) });
  assert.equal((await go()).status, 200); assert.equal((await go()).status, 404);
  const [a] = await q(`select target, detail from core.audit_log where action = 'google.disconnect'`); assert.deepEqual([a.target, a.detail.from], ['restful/t1', 'Harbor Kitchen']);
});
