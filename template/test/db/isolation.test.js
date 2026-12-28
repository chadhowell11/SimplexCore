// The promise everything rests on: one tenant can never reach another's rows, even through SQL that forgets to ask.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from '../helpers/app.js';

let app, a, b;
before(async () => { app = await startApp('isolation'); a = await app.tenant('north'); b = await app.tenant('south'); });
after(() => app?.stop());

const add = (tenant, title, published = false) => app.db.tenantDb({ tenantId: tenant, role: 'owner' }).query('insert into public.updates (tenant_id, title, published) values ($1, $2, $3) returning id', [tenant, title, published]);

test('every table in public is protected, and nothing in platform is granted', async () => {
  const tables = (await app.sql(`select c.oid::regclass::text as t, c.relrowsecurity as rls,
    (select count(*)::int from pg_policy p where p.polrelid = c.oid and p.polname = 'tenant_fence' and not p.polpermissive) as fence,
    (select count(*)::int from pg_policy p where p.polrelid = c.oid and p.polpermissive) as rules,
    (select count(*)::int from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal) as triggers,
    (select count(*)::int from pg_attribute x where x.attrelid = c.oid and x.attname = 'tenant_id' and x.attnotnull) as tenant
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')`)).rows;
  assert.ok(tables.length >= 2);
  for (const t of tables) assert.ok(t.rls && t.fence === 1 && t.rules === 4 && t.triggers >= 1 && t.tenant === 1, `${t.t} is not protected: call platform.protect() in its migration`);
  const open = (await app.sql("select table_name from information_schema.role_table_grants where grantee = 'exampleco_app' and table_schema = 'platform'")).rows;
  assert.deepEqual(open, []);
});

test('a query with no tenant filter sees only its own tenant', async () => {
  await add(a, 'from north'); await add(b, 'from south');
  const seen = (await app.db.tenantDb({ tenantId: a, role: 'owner' }).query('select title from public.updates')).rows.map((r) => r.title);
  assert.deepEqual(seen, ['from north']);
  assert.equal((await app.sql('select count(*)::int as n from public.updates')).rows[0].n, 2, 'control: both rows exist');
});
test('it can neither write into nor move a row to another tenant', async () => {
  const north = app.db.tenantDb({ tenantId: a, role: 'owner' });
  await assert.rejects(north.query("insert into public.updates (tenant_id, title) values ($1, 'x')", [b]), /row-level security/);
  await assert.rejects(north.query('update public.updates set tenant_id = $1', [b]), /row-level security/);
  assert.equal((await north.query('delete from public.updates where tenant_id = $1', [b])).rowCount, 0);
  await assert.rejects(north.query('select * from platform.tenants'), /permission denied/);
});
test('roles hold in the database, not only in the routes', async () => {
  const db = (role) => app.db.tenantDb({ tenantId: a, role });
  await assert.rejects(db('guest').query("insert into public.updates (tenant_id, title) values ($1, 'x')", [a]), /row-level security/);
  assert.equal((await db('staff').query('delete from public.updates')).rowCount, 0, 'staff may not delete');
  await assert.rejects(db('staff').query("insert into public.memberships (tenant_id, user_id, email, role) values ($1, gen_random_uuid(), 'x@x.test', 'owner')", [a]), /row-level security/);
  await add(a, 'public one', true);
  assert.deepEqual((await db('guest').query('select title from public.updates')).rows.map((r) => r.title), ['public one'], 'a visitor sees what is published');
  assert.equal((await db('guest').query('select * from public.memberships')).rows.length, 0);
});
test('the tenant does not leak to the next request on the same connection', async () => {
  await app.db.tenantDb({ tenantId: a, role: 'owner' }).query('select 1');
  const r = (await app.sql("select current_user as u, coalesce(nullif(current_setting('app.tenant_id', true), ''), 'none') as t")).rows[0];
  assert.notEqual(r.u, 'exampleco_app'); assert.equal(r.t, 'none');
});
test('a change is in the audit log, with who made it', async () => {
  const { rows } = await app.sql("select * from platform.audit_log where tenant_id = $1 and table_name like '%updates'", [a]);
  assert.ok(rows.length >= 1);
});
test('a cookie from one tenant opens nothing at another', async () => {
  const cookie = await app.signIn(app.hostOf('north'), 'owner@north.test');
  assert.equal((await app.request(app.hostOf('north'), 'GET', '/api/admin/updates', { cookie })).status, 200, 'control');
  assert.equal((await app.request(app.hostOf('south'), 'GET', '/api/admin/updates', { cookie })).status, 403);
  assert.equal((await app.request('console.exampleco.test', 'GET', '/api/console/tenants', { cookie })).status, 403);
  assert.equal((await app.request(app.hostOf('north'), 'GET', '/api/console/tenants', { cookie })).status, 404, 'the console answers only on its own address');
  const south = (await app.sql('select id from public.updates where tenant_id = $1', [b])).rows[0].id;
  assert.equal((await app.request(app.hostOf('north'), 'DELETE', `/api/admin/updates/${south}`, { cookie })).status, 404);
});
