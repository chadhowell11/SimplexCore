import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, PASSWORD } from '../helpers/app.js';

let app, a, owner, manager, staff;
const H = 'north.exampleco.test';
before(async () => {
  app = await startApp('admin', { env: { EXC_SUPPORT_EMAIL: 'help@exampleco.test' } });
  a = await app.tenant('north');
  [owner, manager, staff] = [await app.as('north', 'owner'), await app.as('north', 'manager'), await app.as('north', 'staff')];
});
after(() => app?.stop());

test('sign-in: wrong password 401, no session 401, no access 403, service down 503', async () => {
  const login = (password) => app.request(H, 'POST', '/api/auth/login', { body: { email: 'owner@north.test', password } });
  assert.equal((await login('nope')).status, 401);
  assert.equal((await app.request(H, 'GET', '/api/admin/me')).status, 401);
  app.auth.add('stranger@x.test', PASSWORD);
  const cookie = await app.signIn(H, 'stranger@x.test');
  assert.equal((await app.request(H, 'GET', '/api/admin/me', { cookie })).status, 403);
  app.auth.state.down = true;
  const r = await login(PASSWORD);
  app.auth.state.down = false;
  assert.equal(r.status, 503); assert.equal(r.body.code, 'AUTH_UNAVAILABLE');
});
test('cookies are out of reach of scripts, and signing out ends the session', async () => {
  const r = await app.request(H, 'POST', '/api/auth/login', { body: { email: 'staff@north.test', password: PASSWORD } });
  for (const c of r.headers['set-cookie']) assert.match(c, /HttpOnly; SameSite=Lax/);
  assert.equal((await app.request(H, 'GET', '/api/admin/me', { cookie: r.cookie })).status, 200);
  await app.request(H, 'POST', '/api/auth/logout', { cookie: r.cookie });
  const access = r.cookie.split('; ')[0];
  assert.equal((await app.request(H, 'GET', '/api/admin/me', { cookie: access })).status, 401);
});
test('a change from another site, or not as JSON, is refused', async () => {
  const cookie = await app.signIn(H, 'owner@north.test');
  assert.equal((await app.request(H, 'POST', '/api/admin/updates', { cookie, body: { title: 'x', body: '', published: false }, headers: { origin: 'https://evil.test' } })).status, 403);
  assert.equal((await app.request(H, 'POST', '/api/admin/updates', { cookie, body: 'title=x', headers: { 'content-type': 'text/plain' } })).status, 415);
});
test('choosing a password: the link works once, and a short password spends nothing', async () => {
  const u = app.auth.add('new@x.test');
  app.auth.links.set('tok', u);
  const go = (password) => app.request(H, 'POST', '/api/auth/set-password', { body: { token: 'tok', password } });
  assert.equal((await go('short')).status, 400);
  assert.ok(app.auth.links.has('tok'));
  assert.equal((await go(PASSWORD)).status, 200);
  const again = await go(PASSWORD);
  assert.equal(again.status, 400); assert.equal(again.body.code, 'LINK_USED');
});
test('forgot password says the same thing to everyone, and emails only people here', async () => {
  const f = (email) => app.request(H, 'POST', '/api/auth/forgot', { body: { email } });
  const [known, unknown] = [await f('staff@north.test'), await f('nobody@x.test')];
  assert.deepEqual([known.status, known.text], [unknown.status, unknown.text]);
  const sent = (await app.sql("select to_address, data::text as d from platform.email_outbox where template = 'password_reset'")).rows;
  assert.deepEqual(sent.map((r) => r.to_address), ['staff@north.test']);
  assert.doesNotMatch(sent[0].d || '', /token|http/, 'no link is stored');
});

test('updates: staff write, managers delete, visitors see what is published', async () => {
  const made = await staff('POST', '/api/admin/updates', { title: 'Hello <b>', body: 'line', published: false });
  assert.equal(made.status, 201);
  const home = () => app.request(H, 'GET', '/');
  assert.doesNotMatch((await home()).text, /Hello/);
  assert.equal((await staff('PATCH', `/api/admin/updates/${made.body.id}`, { title: 'Hello <b>', body: 'line', published: true })).status, 200);
  assert.match((await home()).text, /Hello &#60;b&#62;/, 'shown, escaped');
  assert.equal((await staff('POST', '/api/admin/updates', { title: '', body: '', published: false })).body.field, 'title');
  assert.equal((await staff('DELETE', `/api/admin/updates/${made.body.id}`)).status, 403);
  assert.equal((await manager('DELETE', `/api/admin/updates/${made.body.id}`)).status, 200);
  assert.equal((await manager('DELETE', `/api/admin/updates/${made.body.id}`)).status, 404);
});
test('a public page that cannot read says so; it never looks like "nothing yet"', async () => {
  assert.doesNotMatch((await app.request(H, 'GET', '/')).text, /right now/, 'control');
  await app.sql('alter table public.updates rename to updates_away');
  const page = await app.request(H, 'GET', '/'), api = await staff('GET', '/api/admin/updates');
  const write = await staff('POST', '/api/admin/updates', { title: 'x', body: '', published: false });
  await app.sql('alter table public.updates_away rename to updates');
  assert.match(page.text, /can&#39;t show the latest updates right now/);
  assert.ok(api.status >= 500 && write.status >= 500, `${api.status} ${write.status}`);
});
test('people: the last owner stays, and a manager cannot touch owners', async () => {
  const people = (await manager('GET', '/api/admin/people')).body.people;
  const id = (role) => people.find((p) => p.role === role).id;
  assert.equal((await staff('GET', '/api/admin/people')).status, 403);
  assert.equal((await manager('PATCH', `/api/admin/people/${id('owner')}`, { role: 'staff' })).status, 403);
  assert.equal((await manager('PATCH', `/api/admin/people/${id('staff')}`, { role: 'owner' })).status, 403);
  assert.equal((await manager('POST', '/api/admin/people', { email: 'z@x.test', name: 'Z', role: 'owner' })).status, 403);
  for (const r of [await owner('PATCH', `/api/admin/people/${id('owner')}`, { role: 'staff' }), await owner('DELETE', `/api/admin/people/${id('owner')}`)]) { assert.equal(r.status, 409); assert.equal(r.body.code, 'LAST_OWNER'); }
  const added = await manager('POST', '/api/admin/people', { email: 'Kim@x.test', name: 'Kim', role: 'staff' });
  assert.equal(added.status, 201); assert.equal(added.body.emailed, true);
  assert.equal((await manager('POST', '/api/admin/people', { email: 'kim@x.test', name: 'Kim', role: 'staff' })).status, 409);
  assert.equal((await owner('PATCH', `/api/admin/people/${added.body.id}`, { role: 'owner' })).status, 200);
  assert.equal((await owner('PATCH', `/api/admin/people/${id('owner')}`, { role: 'owner' })).status, 200);
  assert.equal((await owner('DELETE', `/api/admin/people/${added.body.id}`)).status, 200);
});
test('settings are checked, saved, shown and audited', async () => {
  const good = { name: 'North Two', timezone: 'America/Chicago', accent: '#ffffff', reply_to: '' };
  assert.equal((await manager('PATCH', '/api/admin/settings', { ...good, timezone: 'Nowhere' })).body.field, 'timezone');
  assert.equal((await manager('PATCH', '/api/admin/settings', good)).status, 200);
  assert.match((await app.request(H, 'GET', '/')).text, /North Two/);
  assert.match((await app.request(H, 'GET', '/brand.css')).text, /#ffffff/);
  const log = (await app.sql("select diff from platform.audit_log where action = 'settings.save'")).rows[0].diff;
  assert.equal(log.to.name, 'North Two'); assert.equal(log.from.name, 'The north');
});
test('Ask: staff may not, a request is kept and emailed, and it carries a path only', async () => {
  const q = { kind: 'request', message: 'Please help', reply_to: 'me@x.test', page: '/admin/people?x=secret' };
  assert.equal((await staff('POST', '/api/admin/ask', q)).status, 403);
  assert.equal((await manager('POST', '/api/admin/ask', q)).status, 201);
  assert.equal((await owner('GET', '/api/admin/ask')).body.requests.length, 1);
  const row = (await app.sql('select page, outbox_id from platform.support_requests')).rows[0];
  assert.equal(row.page, null); assert.ok(row.outbox_id);
});
test('the guide leaves out what this person cannot open', async () => {
  const keys = async (who) => (await who('GET', '/api/admin/guide')).body.articles.map((x) => x.key);
  assert.ok((await keys(owner)).includes('people') && !(await keys(staff)).includes('people'));
});
test('a feature switched off is 404, and its rows are kept', async () => {
  await staff('POST', '/api/admin/updates', { title: 'Kept', body: '', published: true });
  const { tenants } = await import('../../lib/registry.js');
  await app.sql("update platform.tenants set features = '{\"updates\": false}' where id = $1", [a]); await tenants().refresh();
  assert.equal((await staff('GET', '/api/admin/updates')).status, 404);
  assert.doesNotMatch((await app.request(H, 'GET', '/')).text, /Kept/);
  await app.sql("update platform.tenants set features = '{\"updates\": true}' where id = $1", [a]); await tenants().refresh();
  assert.match((await app.request(H, 'GET', '/')).text, /Kept/);
});
test('every page names its home-screen icon and name, and they answer signed out', async () => {
  for (const [path, file] of [['/', 'site'], ['/login', 'staff'], ['/admin', 'staff']]) {
    const page = (await app.request(H, 'GET', path)).text;
    for (const part of ['rel="apple-touch-icon" href="/apple-touch-icon.png"', `rel="manifest" href="/${file}.webmanifest"`, 'name="apple-mobile-web-app-title"']) assert.ok(page.includes(part), `${path}: ${part}`);
  }
  const png = await app.request(H, 'GET', '/apple-touch-icon.png');
  assert.equal(png.status, 200); assert.equal(png.headers['content-type'], 'image/png');
  const m = await app.request(H, 'GET', '/staff.webmanifest');
  assert.equal(m.status, 200); assert.equal(JSON.parse(m.text).start_url, '/admin');
});
