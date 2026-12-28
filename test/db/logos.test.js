// Tenants' logos and the one-tenant view (D42), against a real database: who is looked up, what is kept, who may read it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { freshDb } from './_db.js';

process.env.SXC_DATABASE_URL = await freshDb('sxc_test_logos');
process.env.SXC_TOTP_KEY = randomBytes(32).toString('hex');
const { migrate } = await import('../../scripts/migrate.js');
const { corePool, closePools } = await import('../../lib/db.js');
const { refreshLogos } = await import('../../lib/tenant-logos.js');
const { createApp } = await import('../../app.js');
const { hashPassword } = await import('../../lib/auth/password.js');
const { codeAt, stepOf } = await import('../../lib/auth/totp.js');
const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);
let server, base, cookie;
const get = (path, c = cookie) => fetch(`${base}${path}`, { headers: c ? { cookie: c } : {} });

before(async () => {
  await migrate({ log: () => {} });
  await q(`insert into core.tenants (product_key, tenant_id, name, created_at) values ('restful','t1','Harbor', now()), ('restful','t2','No address', now()), ('restful','t3','Waiting', now()), ('tatamiway','t1','Dojo', now())`);
  await q(`insert into core.domains (product_key, host, tenant_id, is_primary, state) values ('restful','old.harbor.example','t1',false,'active'), ('restful','harbor.example','t1',true,'active'), ('restful','waiting.example','t3',true,'pending_dns'), ('tatamiway','dojo.example','t1',true,'active')`);
  await q('insert into core.operators (email, name, password_hash) values ($1,$2,$3)', ['op@example.com', 'Op', await hashPassword('a long test password')]);
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, c) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
  const login = await post('/api/auth/login', { email: 'op@example.com', password: 'a long test password' });
  cookie = login.headers.get('set-cookie').split(';')[0];
  const coded = await post('/api/auth/code', { code: codeAt((await login.json()).secret, stepOf(new Date())) }, cookie);
  cookie = (coded.headers.get('set-cookie') || cookie).split(';')[0];
});
after(async () => { server?.close(); await closePools(); });

const day = 86_400_000;
const marks = async () => new Set(); // the platform's own pictures; never fetched in a test
test('only tenants with a working address are visited, once a day, at their primary address', async () => {
  const seen = [];
  const find = async (t) => { seen.push(t); return { state: 'ok', png: Buffer.from(`logo ${t.host}`), why: null }; };
  const now = new Date();
  assert.equal(await refreshLogos({ now, find, marks }), 2);
  assert.deepEqual(seen.map((t) => t.host).sort(), ['dojo.example', 'harbor.example']);
  assert.deepEqual(seen.find((t) => t.host === 'harbor.example').hosts.sort(), ['harbor.example', 'old.harbor.example']);
  assert.equal(await refreshLogos({ now: new Date(now.getTime() + day / 2), find, marks }), 0, 'not due yet');
  assert.equal(await refreshLogos({ now: new Date(now.getTime() + 1.1 * day), find, marks, limit: 1 }), 1, 'a few at a time');
  await q("update core.domains set is_primary = (host = 'old.harbor.example') where tenant_id = 't1' and product_key = 'restful'");
  seen.length = 0;
  await refreshLogos({ now: new Date(now.getTime() + 1.2 * day), find, marks });
  assert.ok(seen.some((t) => t.host === 'old.harbor.example'), 'a changed address is looked at again');
});
test('a failed look keeps the last good logo; a site that names none clears it', async () => {
  const at = (n) => new Date(Date.now() + n * day);
  const row = async () => (await q("select state, sha, png is not null as has, why from core.tenant_logos where product_key = 'restful' and tenant_id = 't1'"))[0];
  const was = await row();
  await refreshLogos({ now: at(5), find: async () => ({ state: 'failed', png: null, why: 'it took too long' }), marks });
  assert.deepEqual(await row(), { state: 'failed', sha: was.sha, has: true, why: 'it took too long' });
  const again = async (h) => { let n = 0; await refreshLogos({ now: new Date(at(5).getTime() + h * 3600_000), find: async (t) => { n += t.host === 'old.harbor.example' ? 1 : 0; return { state: 'failed', png: null, why: 'it took too long' }; }, marks }); return n; };
  assert.equal(await again(0.5), 0, 'not straight away');
  assert.equal(await again(1.5), 1, 'a failed look is tried again after an hour, not a day');
  await refreshLogos({ now: at(7), find: async () => ({ state: 'none', png: null, why: 'names none' }), marks });
  assert.deepEqual(await row(), { state: 'none', sha: null, has: false, why: 'names none' });
  assert.deepEqual(Object.keys((await (await get('/api/logos')).json()).logos), []);
  await refreshLogos({ now: at(9), find: async (t) => ({ state: 'ok', png: Buffer.from(t.host), why: null }), marks });
});
test('logos are for a signed-in operator, one tenant at a time, cached only by version', async () => {
  assert.equal((await get('/api/logos', null)).status, 401);
  assert.equal((await get('/api/logos/restful/t1', null)).status, 401);
  const { logos } = await (await get('/api/logos')).json();
  const r = await get(`/api/logos/tatamiway/t1?v=${logos.tatamiway.t1}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.match(r.headers.get('cache-control'), /immutable/);
  assert.equal(await r.text(), 'dojo.example', 'the same tenant id on another platform is another tenant');
  assert.doesNotMatch((await get('/api/logos/tatamiway/t1?v=old')).headers.get('cache-control'), /immutable/);
  assert.equal((await get('/api/logos/restful/t2')).status, 404);
});
test('a tenant with no working domain is looked for at the address its platform gives it, and so is one whose domain has no logo', async () => {
  await q(`insert into core.tenants (product_key, tenant_id, slug, name, created_at) values ('morphsight','m1','given','No row in the domain list', now()), ('morphsight','m2','both','Domain without a logo', now()), ('morphsight','m3','Not a host!','Odd slug', now())`);
  await q("insert into core.domains (product_key, host, tenant_id, is_primary, state) values ('morphsight','both.example','m2',true,'active'), ('morphsight','later.example','m1',true,'pending_dns')");
  const own = "product_key = 'morphsight'"; const seen = []; const asked = [];
  const run = async (at, o = {}) => { seen.length = 0; asked.length = 0; await refreshLogos({ now: at, find: async (t) => { seen.push(t); return t.host.endsWith('.net') ? { state: 'ok', png: Buffer.from(t.host), why: null } : { state: 'none', png: null, why: 'names none' }; }, marks: async (u) => { asked.push(u); return new Set(['theirs']); }, ...o }); return q(`select tenant_id, state, host, why, convert_from(png, 'utf8') as png from core.tenant_logos where ${own} order by tenant_id`); };
  const now = new Date();
  const rows = await run(now);
  assert.deepEqual(rows.map((r) => [r.tenant_id, r.state, r.host, r.png]), [['m1', 'ok', 'given.morphsight.net', 'given.morphsight.net'], ['m2', 'ok', 'both.example', 'both.morphsight.net']]);
  assert.deepEqual(seen.map((t) => t.host).sort(), ['both.example', 'both.morphsight.net', 'given.morphsight.net']);
  const m1 = seen.find((t) => t.host === 'given.morphsight.net');
  assert.deepEqual(m1.hosts.sort(), ['given.morphsight.net', 'later.example'], 'the platform\'s address may lead to the tenant\'s own');
  assert.ok(m1.avoid.has('theirs')); assert.equal(m1.id, 'm1');
  assert.deepEqual(asked, ['https://morphsight.net'], 'the platform\'s page is opened once, not once a tenant');
  await run(new Date(now.getTime() + 3600_000)); assert.equal(seen.length, 0, 'still once a day');
  // The platform's own page can't be read: its icon could be mistaken for a tenant's, so its address isn't trusted, and the good picture stays.
  const down = await run(new Date(now.getTime() + 2 * day), { marks: async () => null });
  assert.ok(!seen.some((t) => t.host.endsWith('.net')));
  assert.deepEqual([down[0].state, down[0].png], ['failed', 'given.morphsight.net']); assert.match(down[0].why, /own icon couldn't be read/);
  await q(`delete from core.tenants where ${own}`);
});
test('one tenant: its own domains, and what isn\'t there is null, not zero', async () => {
  const d = await (await get('/api/tenants/restful/t1')).json();
  assert.equal(d.tenant.name, 'Harbor');
  assert.deepEqual(d.domains.map((x) => x.host), ['old.harbor.example', 'harbor.example']);
  assert.equal(d.presence, null); assert.equal(d.meta, null);
  assert.equal(d.traffic.state, 'not_started');
  assert.equal((await get('/api/tenants/restful/none')).status, 404);
  assert.equal((await get('/api/tenants/nope/t1')).status, 404);
  const o = await (await get('/api/overview')).json();
  assert.equal(o.newest_tenants.length, 4);
  assert.equal(o.products.find((p) => p.key === 'restful').counts.tenants.new_30d, 3);
});
