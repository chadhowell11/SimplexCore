// The Meta service end to end (D31) against a stand-in for Meta: two platforms with an app each, connecting, choosing
// a Page, posting everywhere, what happens when Meta says no or says nothing, and everything we promise to forget.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { freshDb } from './_db.js';
import { fakeMeta, signRequest } from '../helpers/fake-meta.js';

process.env.SXC_DATABASE_URL = await freshDb('sxc_test_meta');
process.env.SXC_TOTP_KEY = randomBytes(32).toString('hex');
process.env.SXC_META_SEAL_KEY = randomBytes(32).toString('hex');
process.env.SXC_PUBLIC_ORIGIN = 'https://core.example.com';
const KEY = randomBytes(24).toString('hex'), KEY2 = randomBytes(24).toString('hex');
Object.assign(process.env, { SXC_META_KEY_RESTFUL: KEY, SXC_META_KEY_TATAMIWAY: KEY2, SXC_META_KEY_OWNHEALTH: KEY,
  SXC_META_APP_ID_RESTFUL: 'app-r', SXC_META_APP_SECRET_RESTFUL: 'secret-r', SXC_META_APP_ID_TATAMIWAY: 'app-t', SXC_META_APP_SECRET_TATAMIWAY: 'secret-t' });
const fb = await fakeMeta({ 'app-r': 'secret-r', 'app-t': 'secret-t' });
process.env.SXC_TEST_META_BASE = fb.url;
const { migrate } = await import('../../scripts/migrate.js');
const { corePool, closePools } = await import('../../lib/db.js');
const { createApp } = await import('../../app.js');
const { metaTick, pruneMeta } = await import('../../lib/meta-store.js');
const { hashPassword } = await import('../../lib/auth/password.js');
const { codeAt, stepOf } = await import('../../lib/auth/totp.js');

const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);
let server, base, cookie;
const T = '/meta/v1/restful/t1';
const call = async (method, path, body, key = KEY) => {
  const r = await fetch(`${base}${path}`, { method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const visit = (path) => fetch(`${base}${path}`, { redirect: 'manual' });
const RETURN = { t1: 'https://harbor.example/admin/social?tab=setup', t2: 'https://noodle.example/admin' };
const PATHS = { t1: T, t2: '/meta/v1/restful/t2' };
/** Through Meta's screen and back: the address the browser ends on. */
async function approve(path, back, key = KEY, query = 'code=good-code') {
  const s = await call('POST', `${path}/connect`, { return_url: back }, key);
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const state = new URL(s.body.url).searchParams.get('state');
  const r = await visit(`/meta/callback?${query}&state=${state}`);
  return { url: new URL(r.headers.get('location')), state, dialog: new URL(s.body.url) };
}
async function connect(t = 't1', page = '111') {
  const { url } = await approve(PATHS[t], RETURN[t]);
  assert.equal((await call('POST', `${PATHS[t]}/connect/confirm`, { code: url.searchParams.get('meta_code') })).status, 200);
  if (page) assert.equal((await call('PUT', `${PATHS[t]}/page`, { page_id: page })).body.state, 'connected');
}
let n = 0;
const post = (o = {}, t = 't1') => call('POST', `${PATHS[t]}/posts`, { ref: `p${++n}`, place: 'facebook', message: 'Oysters are in', ...o });
const PHOTO = { url: 'https://img.example.com/a.jpg', alt: 'Oysters on ice' };
const down = { how: 'hang' };

before(async () => {
  await migrate({ log: () => {} });
  await q(`insert into core.tenants (product_key, tenant_id, name) values ('restful','t1','Harbor Kitchen'), ('restful','t2','Noodle Bar'), ('tatamiway','d1','Quiet Dojo')`);
  await q(`update core.tenants set slug = 'quiet-dojo' where product_key = 'tatamiway' and tenant_id = 'd1'`);
  await q(`insert into core.domains (product_key, host, tenant_id, state) values ('restful','harbor.example','t1','active'), ('restful','soon.example','t1','pending_dns'), ('restful','noodle.example','t2','active'), ('tatamiway','dojo.example','d1','active')`);
  server = createApp({ meta: { waitMs: 60, pollMs: 20 } }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3)', ['op@example.com', 'Op', await hashPassword('a long test password')]);
  const go = (path, body, c) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
  const login = await go('/api/auth/login', { email: 'op@example.com', password: 'a long test password' });
  cookie = login.headers.get('set-cookie').split(';')[0];
  const coded = await go('/api/auth/code', { code: codeAt((await login.json()).secret, stepOf(new Date())) }, cookie);
  cookie = (coded.headers.get('set-cookie') || cookie).split(';')[0];
});
beforeEach(async () => {
  await q('truncate core.meta_connects, core.meta_connections, core.meta_posts, core.meta_deletions');
  Object.assign(fb, { fail: [], posts: [], photos: [], containers: [], edits: [], deleted: [], revoked: [], calls: [], status: 'FINISHED', fbUserId: '10001', scheduledOut: false });
  delete process.env.SXC_META;
});
after(async () => { server?.close(); await fb.close(); await closePools(); });

test('the key: off without one, refused with the wrong one, never for OwnHealth, and only for its own platform', async () => {
  assert.equal((await call('GET', `${T}/connection`, undefined, null)).status, 401);
  assert.equal((await call('GET', `${T}/connection`, undefined, KEY2)).status, 401);
  assert.equal((await call('GET', '/meta/v1/morphsight/x/connection')).body.code, 'META_NOT_FOR_PLATFORM');
  assert.equal((await call('GET', '/meta/v1/ownhealth/x/connection')).body.code, 'META_NOT_FOR_PLATFORM', 'even with a key set by mistake');
  assert.deepEqual((await call('GET', `${T}/connection`)).body, { state: 'none', page: null, instagram: null, problem: null, connected_at: null }, 'control');
  assert.equal((await call('GET', '/meta/v1/nothing')).status, 404);
});

test('connecting: Meta\'s screen, back to the tenant, confirmed by the platform, a Page chosen; no token ever leaves', async () => {
  const { url, state, dialog } = await approve(T, RETURN.t1);
  assert.equal(dialog.searchParams.get('client_id'), 'app-r'); assert.equal(dialog.searchParams.get('redirect_uri'), 'https://core.example.com/meta/callback');
  assert.match(dialog.searchParams.get('scope'), /pages_manage_posts.*instagram_content_publish/);
  assert.equal(url.host, 'harbor.example'); assert.equal(url.searchParams.get('tab'), 'setup'); assert.equal(url.searchParams.get('meta'), 'confirm');
  assert.equal((await visit(`/meta/callback?code=good-code&state=${state}`)).status, 400, 'the state works once');
  assert.equal((await call('GET', `${T}/connection`)).body.state, 'none', 'nothing counts until the platform confirms');
  const code = url.searchParams.get('meta_code');
  assert.equal((await call('POST', '/meta/v1/restful/t2/connect/confirm', { code })).status, 409, 'another tenant can\'t take it');
  assert.equal((await call('POST', `${T}/connect/confirm`, { code })).body.state, 'choose_page');
  assert.equal((await call('POST', `${T}/connect/confirm`, { code })).status, 409, 'the code works once');
  assert.equal((await post()).body.code, 'CHOOSE_PAGE');
  const pages = (await call('GET', `${T}/pages`)).body.pages;
  assert.deepEqual(pages.map((p) => [p.id, p.instagram && p.instagram.username]), [['111', 'harborkitchen'], ['222', null]], 'across result pages, without the one they can\'t post to');
  assert.equal((await call('PUT', `${T}/page`, { page_id: '333' })).status, 400);
  const c = (await call('PUT', `${T}/page`, { page_id: '111' })).body;
  assert.deepEqual([c.state, c.page.name, c.instagram.username], ['connected', 'Harbor Kitchen', 'harborkitchen']);
  const admin = await (await fetch(`${base}/api/meta`, { headers: { cookie } })).json();
  assert.equal(admin.connections[0].tenant_name, 'Harbor Kitchen');
  for (const [what, text] of [['the platform', JSON.stringify([pages, c])], ['the console', JSON.stringify(admin)], ['the database', JSON.stringify([await q('select * from core.meta_connections'), await q('select * from core.meta_connects')])]]) {
    assert.doesNotMatch(text, /page-token|long-10001|secret-r/, `${what} never has a token`);
  }
  assert.ok(fb.calls.every((x) => x.version === 'v27.0'));
});

test('a return address must be one of the tenant\'s own live domains', async () => {
  for (const u of ['https://evil.example/', 'https://noodle.example/', 'https://soon.example/', 'http://harbor.example/', 'https://harbor.example:444/', 'https://harbor.example@evil.example/', 'nonsense', null]) {
    assert.equal((await call('POST', `${T}/connect`, { return_url: u })).body.code, 'RETURN_URL', String(u));
  }
});

test('a return address can be the tenant\'s own address on its platform, and nobody else\'s', async () => {
  const [{ host }] = await q(`select substring(base_url from '^https?://(?:www\\.)?([^/:]+)') as host from core.products where key = 'tatamiway'`);
  const key = process.env.SXC_META_KEY_TATAMIWAY;
  const at = (u) => call('POST', '/meta/v1/tatamiway/d1/connect', { return_url: u }, key);
  assert.equal((await at(`https://quiet-dojo.${host}/admin-social`)).status, 200);
  for (const u of [`https://${host}/`, `https://other.${host}/`, `https://a.quiet-dojo.${host}/`, `https://quiet-dojo.${host}.evil.example/`, `http://quiet-dojo.${host}/`]) assert.equal((await at(u)).body.code, 'RETURN_URL', u);
  await q(`update core.tenants set gone_at = now() where product_key = 'tatamiway' and tenant_id = 'd1'`);
  try { assert.notEqual((await at(`https://quiet-dojo.${host}/admin-social`)).status, 200, 'a tenant that is gone'); }
  finally { await q(`update core.tenants set gone_at = null where product_key = 'tatamiway' and tenant_id = 'd1'`); }
});

test('cancelled, refused by Meta, expired: the browser goes back with fixed words, and nothing is kept', async () => {
  assert.equal((await approve(T, RETURN.t1, KEY, 'error=access_denied&error_description=<b>x')).url.href, `${RETURN.t1}&meta=cancelled`);
  assert.equal((await approve(T, RETURN.t1, KEY, 'code=wrong')).url.searchParams.get('meta'), 'failed');
  const s = await call('POST', `${T}/connect`, { return_url: RETURN.t1 });
  await q('update core.meta_connects set expires_at = now() - interval \'1 second\'');
  assert.equal((await visit(`/meta/callback?code=good-code&state=${new URL(s.body.url).searchParams.get('state')}`)).status, 400);
  assert.equal((await q('select 1 from core.meta_connections')).length, 0);
});

test('Facebook: words, a link, photos, a video, a story, a draft and a time each reach Meta as they should', async () => {
  await connect();
  let r = await post();
  assert.deepEqual([r.status, r.body.repeat, r.body.post.state, r.body.post.permalink], [200, false, 'posted', 'https://www.facebook.com/111_1']);
  await post({ link: 'https://harbor.example/menu' }); assert.equal(fb.posts.at(-1).link, 'https://harbor.example/menu');
  await post({ photos: [PHOTO, PHOTO] });
  assert.deepEqual(JSON.parse(fb.posts.at(-1).attached_media), [{ media_fbid: 'photo1' }, { media_fbid: 'photo2' }]); assert.ok(fb.photos.every((p) => p.published === 'false' && p.alt_text_custom === PHOTO.alt));
  await post({ kind: 'video', video: 'https://img.example.com/a.mp4' }); assert.deepEqual([fb.posts.at(-1).what, fb.posts.at(-1).description], ['videos', 'Oysters are in']);
  await post({ kind: 'story', message: undefined, photos: [PHOTO] }); assert.equal(fb.posts.at(-1).what, 'photo_stories');
  assert.equal((await post({ when: 'draft' })).body.post.state, 'draft'); assert.equal(fb.posts.at(-1).unpublished_content_type, 'DRAFT');
  const at = new Date(Date.now() + 3_600_000);
  r = await post({ when: 'schedule', scheduled_for: at.toISOString(), photos: [PHOTO] });
  assert.equal(r.body.post.state, 'scheduled'); assert.equal(fb.posts.at(-1).scheduled_publish_time, String(Math.floor(at / 1000))); assert.equal(fb.photos.at(-1).temporary, 'true');
  const rows = JSON.stringify(await q('select * from core.meta_posts'));
  assert.doesNotMatch(rows, /Oysters|img\.example/, 'the words and pictures are not kept');
  assert.equal((await post({ message: '' })).status, 400);
});

test('a scheduled post becomes posted only when Meta says it went out', async () => {
  await connect();
  const ref = (await post({ when: 'schedule', scheduled_for: new Date(Date.now() + 3_600_000).toISOString() })).body.post.ref;
  const state = async () => (await call('GET', `${T}/posts/${ref}`)).body.post.state;
  await q('update core.meta_posts set scheduled_for = now() - interval \'5 minutes\', next_check_at = now()'); await metaTick();
  assert.equal(await state(), 'scheduled'); fb.scheduledOut = true;
  assert.equal(await state(), 'posted');
});

test('Instagram: a photo, a carousel, a reel and a story; one still being prepared is finished in the background', async () => {
  await connect();
  let r = await post({ place: 'instagram', photos: [PHOTO] });
  assert.deepEqual([r.status, r.body.post.state, r.body.post.permalink], [200, 'posted', 'https://www.instagram.com/p/m1/']); assert.deepEqual([fb.containers[0].caption, fb.containers[0].alt_text], ['Oysters are in', PHOTO.alt]);
  await post({ place: 'instagram', photos: [PHOTO, PHOTO] }); assert.equal(fb.containers.at(-1).children, 'c2,c3'); assert.equal(fb.posts.length, 2);
  await post({ place: 'instagram', kind: 'story', message: undefined, photos: [PHOTO] }); assert.equal(fb.containers.at(-1).media_type, 'STORIES');
  fb.status = 'IN_PROGRESS';
  r = await post({ place: 'instagram', kind: 'reel', video: 'https://img.example.com/a.mp4' });
  assert.deepEqual([r.status, r.body.post.state], [202, 'processing']); assert.equal(fb.posts.length, 3);
  fb.containers.at(-1).status = 'FINISHED'; await q('update core.meta_posts set next_check_at = now() where next_check_at is not null');
  await Promise.all([metaTick(), metaTick(), call('GET', `${T}/posts/${r.body.post.ref}`)]);
  assert.equal(fb.posts.length, 4, 'published once, whoever got there first');
  assert.equal((await call('GET', `${T}/posts/${r.body.post.ref}`)).body.post.state, 'posted');
  fb.status = 'ERROR'; r = await post({ place: 'instagram', photos: [PHOTO] }); assert.equal(r.body.post.state, 'refused'); assert.match(r.body.post.detail, /JPEG/);
  await call('PUT', `${T}/page`, { page_id: '222' });
  assert.equal((await post({ place: 'instagram', photos: [PHOTO] })).body.code, 'NO_INSTAGRAM');
});

test('the same ref never posts twice, even asked for at the same moment; a different post under it is refused', async () => {
  await connect();
  const same = { ref: 'r1' };
  const all = await Promise.all([1, 2, 3, 4].map(() => post(same)));
  assert.equal(fb.posts.length, 1); assert.equal(all.filter((r) => !r.body.repeat).length, 1);
  assert.equal((await post(same)).body.repeat, true);
  assert.equal((await post({ ...same, message: 'Something else' })).body.code, 'REF_USED'); assert.equal(fb.posts.length, 1);
});

test('when Meta fails: nothing went out may be sent again; no clear answer never is', async () => {
  await connect();
  fb.fail = [{ on: /photos$/, ...down }];
  let r = await post({ ref: 'a', photos: [PHOTO] });
  assert.deepEqual([r.body.post.state, r.body.post.can_send_again], ['not_sent', true]);
  assert.equal((await post({ ref: 'a', photos: [PHOTO] })).body.post.state, 'posted'); assert.equal(fb.posts.length, 1);
  fb.fail = [{ on: /feed$/, error: { code: 368, message: 'Looks like spam' } }];
  r = await post({ ref: 'b' }); assert.equal(r.body.post.state, 'refused'); assert.match(r.body.post.detail, /spam/);
  for (const [ref, f] of [['c', { how: 'after' }], ['d', { how: 'garbage' }], ['e', { error: { code: 2 }, status: 500 }]]) {
    fb.fail = [{ on: /feed$/, ...f }]; r = await post({ ref });
    assert.deepEqual([r.body.post.state, r.body.post.can_send_again], ['unknown', false], ref);
    const had = fb.posts.length; r = await post({ ref }); assert.deepEqual([r.body.repeat, r.body.post.state, fb.posts.length], [true, 'unknown', had]);
  }
  // Instagram can say afterwards that it did go out.
  fb.fail = [{ on: /media_publish$/, how: 'after' }];
  r = await post({ ref: 'f', place: 'instagram', photos: [PHOTO] }); assert.equal(r.body.post.state, 'unknown');
  assert.equal((await call('GET', `${T}/posts/f`)).body.post.state, 'posted');
  // A restart in the middle.
  await post({ ref: 'g' }); await q(`update core.meta_posts set state = 'sending', updated_at = now() - interval '6 minutes' where ref = 'g'`); await metaTick();
  assert.equal((await call('GET', `${T}/posts/g`)).body.post.state, 'unknown');
  const seen = (await (await fetch(`${base}/api/meta`, { headers: { cookie } })).json()).posts.map((p) => p.ref);
  assert.deepEqual(seen.sort(), ['b', 'c', 'd', 'e', 'g']);
});

test('a dead connection says reconnect, on the post, the connection and the overview; connecting again keeps the Page', async () => {
  await connect();
  fb.fail = [{ on: /feed$/, error: { code: 190, message: 'Session has expired' } }];
  assert.equal((await post({ ref: 'x' })).body.post.state, 'reconnect'); assert.equal((await call('GET', `${T}/connection`)).body.state, 'reconnect');
  assert.equal((await post()).body.code, 'RECONNECT');
  const items = (await (await fetch(`${base}/api/overview`, { headers: { cookie } })).json()).attention;
  assert.ok(items.some((i) => i.kind === 'meta' && /Harbor Kitchen/.test(i.text)));
  await connect('t1', null);
  assert.deepEqual([(await call('GET', `${T}/connection`)).body.state, (await call('GET', `${T}/connection`)).body.page.id], ['connected', '111']);
  assert.equal((await post({ ref: 'x' })).body.post.state, 'posted');
  fb.fail = [{ on: /^\/111$/, error: { code: 190 } }];
  assert.equal((await call('POST', `${T}/connection/check`)).body.state, 'reconnect');
  await connect('t1', null); fb.fail = [{ on: /^\/111$/, ...down }];
  assert.equal((await call('POST', `${T}/connection/check`)).body.state, 'connected', 'Meta being down is not a dead connection');
});

test('editing and deleting a Facebook post; Instagram is said to be out of reach', async () => {
  await connect();
  const ref = (await post()).body.post.ref;
  assert.equal((await call('PATCH', `${T}/posts/${ref}`, { message: 'Oysters are gone' })).status, 200); assert.equal(fb.edits[0].message, 'Oysters are gone');
  fb.fail = [{ on: /^\/111_1$/, error: { code: 100, message: 'Too late' } }];
  assert.equal((await call('PATCH', `${T}/posts/${ref}`, { message: 'x' })).status, 422);
  assert.equal((await call('DELETE', `${T}/posts/${ref}`)).body.post.state, 'deleted'); assert.deepEqual(fb.deleted, ['111_1']);
  assert.equal((await call('DELETE', `${T}/posts/${ref}`)).body.post.state, 'deleted'); assert.equal((await call('PATCH', `${T}/posts/${ref}`, { message: 'x' })).status, 409);
  const ig = (await post({ place: 'instagram', photos: [PHOTO] })).body.post.ref;
  assert.match((await call('DELETE', `${T}/posts/${ig}`)).body.message, /Instagram app/); assert.equal((await call('GET', `${T}/posts/nope`)).status, 404);
});

test('disconnect: tokens go at once; Meta\'s permission is kept only while another tenant relies on the same person', async () => {
  await connect('t1'); await connect('t2', '222'); await post();
  assert.deepEqual((await call('DELETE', `${T}/connection`)).body, { disconnected: true, removed_on_meta: false }); assert.deepEqual(fb.revoked, []);
  assert.equal((await post({}, 't2')).body.post.state, 'posted', 'the other tenant is untouched');
  assert.deepEqual((await call('DELETE', `${PATHS.t2}/connection`)).body, { disconnected: true, removed_on_meta: true }); assert.deepEqual(fb.revoked, ['10001']);
  assert.equal((await q('select 1 from core.meta_connections')).length, 0);
  await pruneMeta(); assert.equal((await q('select 1 from core.meta_posts')).length, 2, 'control: kept for now');
  await q('update core.meta_posts set left_at = now() - interval \'86 days\''); await pruneMeta(); assert.equal((await q('select 1 from core.meta_posts')).length, 0);
});

test('Meta\'s deauthorize and deletion calls: signed, and only for the app that signed them', async () => {
  await connect('t1'); await post(); await connect('t2', '222');
  const D = '/meta/v1/tatamiway/d1'; const back = await approve(D, 'https://dojo.example/admin', KEY2); assert.equal(back.dialog.searchParams.get('client_id'), 'app-t');
  await call('POST', `${D}/connect/confirm`, { code: back.url.searchParams.get('meta_code') }, KEY2);
  const send = async (path, signed) => { const r = await fetch(`${base}/meta/${path}`, { method: 'POST', body: new URLSearchParams({ signed_request: signed }) }); return { status: r.status, body: await r.json() }; };
  assert.equal((await send('deauthorize', signRequest('wrong', { user_id: '10001' }))).status, 400); assert.equal((await q('select 1 from core.meta_connections')).length, 3, 'control');
  assert.equal((await send('deauthorize', signRequest('secret-t', { user_id: '10001' }))).status, 200);
  assert.deepEqual((await q('select product_key from core.meta_connections')).map((r) => r.product_key), ['restful', 'restful'], 'only the app that was removed');
  const del = await send('data-deletion', signRequest('secret-r', { user_id: '10001' }));
  assert.equal(del.status, 200); assert.equal(del.body.url, `https://core.example.com/meta/deletion/${del.body.confirmation_code}`);
  assert.equal((await q('select 1 from core.meta_connections')).length, 0); assert.equal((await q('select 1 from core.meta_posts')).length, 0, 'the history goes now');
  const page = await visit(`/meta/deletion/${del.body.confirmation_code}`); assert.equal(page.status, 200); assert.match(await page.text(), /was completed/); assert.equal((await visit('/meta/deletion/aaaaaaaaaaaaaaaaaaaa')).status, 404);
  assert.doesNotMatch(JSON.stringify(await q('select * from core.meta_deletions')), /10001/, 'the record doesn\'t say who');
});

test('housekeeping: an unconfirmed connect is forgotten, a tenant long gone is disconnected, an old check is made again', async () => {
  await approve(T, RETURN.t1); await q('update core.meta_connects set expires_at = now() - interval \'1 minute\''); await pruneMeta();
  assert.equal((await q('select 1 from core.meta_connects')).length, 0); assert.deepEqual(fb.revoked, ['10001']);
  await connect('t2', '222'); await q(`update core.tenants set gone_at = now() - interval '29 days' where tenant_id = 't2'`); await pruneMeta(); assert.equal((await q('select 1 from core.meta_connections')).length, 1, 'control');
  await q(`update core.tenants set gone_at = now() - interval '31 days' where tenant_id = 't2'`); await pruneMeta(); assert.equal((await q('select 1 from core.meta_connections')).length, 0);
  await q(`update core.tenants set gone_at = null where tenant_id = 't2'`);
  await connect(); await q('update core.meta_connections set checked_at = now() - interval \'8 days\''); fb.fail = [{ on: /^\/111$/, error: { code: 190 } }]; await pruneMeta();
  assert.equal((await call('GET', `${T}/connection`)).body.state, 'reconnect');
});

test('switches: off refuses posts but still disconnects; not configured and moved to another app are their own states', async () => {
  await connect(); process.env.SXC_META = 'off';
  assert.equal((await post()).body.code, 'META_OFF'); assert.equal((await call('GET', `${T}/connection`)).body.state, 'connected');
  assert.equal((await call('DELETE', `${T}/connection`)).body.disconnected, true); delete process.env.SXC_META;
  await connect(); process.env.SXC_META_APP_ID_RESTFUL = 'app-new';
  try { assert.equal((await call('GET', `${T}/connection`)).body.state, 'reconnect'); assert.equal((await post()).body.code, 'RECONNECT'); } finally { process.env.SXC_META_APP_ID_RESTFUL = 'app-r'; }
  const secret = process.env.SXC_META_APP_SECRET_RESTFUL; delete process.env.SXC_META_APP_SECRET_RESTFUL;
  try { const r = await call('POST', `${T}/connect`, { return_url: RETURN.t1 }); assert.deepEqual([r.status, r.body.code], [503, 'META_NOT_CONFIGURED']); } finally { process.env.SXC_META_APP_SECRET_RESTFUL = secret; }
});

test('the console: operators only, and Disconnect is recorded', async () => {
  assert.equal((await fetch(`${base}/api/meta`)).status, 401);
  await connect();
  const go = () => fetch(`${base}/api/meta/disconnect`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', origin: 'https://core.example.com' }, body: JSON.stringify({ product: 'restful', tenant: 't1' }) });
  assert.equal((await go()).status, 200); assert.equal((await go()).status, 404);
  const [a] = await q(`select target, detail from core.audit_log where action = 'meta.disconnect'`); assert.deepEqual([a.target, a.detail.from], ['restful/t1', 'Harbor Kitchen']);
});
