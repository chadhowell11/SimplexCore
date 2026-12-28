import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import pg from 'pg';
import { readFileSync } from 'node:fs';
import { startApp } from '../helpers/app.js';

let app, admin, a;
const WH = 'whsec_test_only';
before(async () => {
  app = await startApp('console', { env: { EXC_RENDER_HOST: 'exampleco.onrender.com', EXC_STRIPE_TEST_SECRET_KEY: 'sk_test_x', EXC_STRIPE_TEST_WEBHOOK_SECRET: WH } });
  a = await app.tenant('north'); admin = await app.asAdmin();
});
after(() => app?.stop());

test('health says whether the database can be read and written', async () => {
  const r = await app.request('anything.test', 'GET', '/healthz');
  assert.equal(r.status, 200, r.text);
});
test('a new tenant works at once, its owner is invited, and a taken or reserved name is refused', async () => {
  const t = { name: 'East', slug: 'east', timezone: 'America/New_York', owner_name: 'Ed', owner_email: 'ed@x.test' };
  assert.equal((await admin('POST', '/api/console/tenants', { ...t, slug: 'console' })).status, 400);
  assert.equal((await admin('POST', '/api/console/tenants', { ...t, slug: 'north' })).status, 409);
  const r = await admin('POST', '/api/console/tenants', t);
  assert.equal(r.status, 201); assert.equal(r.body.emailed, true);
  const page = await app.request(app.hostOf('east'), 'GET', '/');
  assert.equal(page.status, 200); assert.match(page.headers['x-robots-tag'] || '', /noindex/, 'not listed until live');
  assert.equal((await app.sql("select role from public.memberships where email = 'ed@x.test'")).rows[0].role, 'owner');
});
test('a renamed address redirects, and nobody else can take the old one', async () => {
  assert.equal((await admin('PATCH', `/api/console/tenants/${a}`, { slug: 'upper' })).status, 200);
  const old = await app.request(app.hostOf('north'), 'GET', '/');
  assert.ok([301, 302, 307, 308].includes(old.status)); assert.match(old.headers.location, /^https:\/\/upper\.exampleco\.test\//);
  assert.equal((await admin('POST', '/api/console/tenants', { name: 'N', slug: 'north', timezone: 'UTC', owner_name: 'O', owner_email: 'o@x.test' })).status, 409);
  assert.equal((await admin('PATCH', `/api/console/tenants/${a}`, { slug: 'north' })).status, 200);
});
test('switches: an unknown one is refused, a change is audited', async () => {
  assert.equal((await admin('PATCH', `/api/console/tenants/${a}/features`, { set: { nope: true } })).status, 400);
  assert.equal((await admin('PATCH', `/api/console/tenants/${a}/features`, { set: { updates: false } })).status, 200);
  const e = (await admin('GET', '/api/console/activity')).body.entries.find((x) => x.action === 'features.set');
  assert.deepEqual(e.diff, { from: { updates: true }, to: { updates: false } }); assert.equal(e.who, 'boss@exampleco.test');
});
test('a domain is offered its DNS records, and is taken once', async () => {
  const owner = await app.as('north', 'owner');
  assert.equal((await owner('POST', '/api/admin/domains', { host: 'x.exampleco.test' })).status, 400, 'ours is not theirs');
  assert.equal((await owner('POST', '/api/admin/domains', { host: 'www.north-example.com' })).status, 201);
  const d = (await owner('GET', '/api/admin/domains')).body.domains[0];
  assert.equal(d.status, 'pending_dns'); assert.ok(d.records.length >= 1); assert.equal(d.verify_token, undefined);
  assert.equal((await owner('POST', '/api/admin/domains', { host: 'www.north-example.com' })).status, 409);
  assert.equal((await owner('POST', `/api/admin/domains/${d.id}/primary`)).status, 409, 'not before it is connected');
});
test('system names what is missing and never shows a value', async () => {
  const r = await admin('GET', '/api/console/system');
  assert.equal(r.body.parts.find((p) => p.name === 'Email').on, false);
  assert.equal(r.body.parts.find((p) => p.name === 'Stripe, test mode').on, true);
  assert.doesNotMatch(r.text, /sk_test_x|whsec_/);
});
test('a Stripe event is taken once, and only when Stripe signed it', async () => {
  const body = JSON.stringify({ id: 'evt_1', object: 'event', type: 'product.created', livemode: false, api_version: '2026-12-16.endive', created: 1, data: { object: { id: 'prod_1', object: 'product', metadata: { tenant_id: a } } } });
  const t = Math.floor(Date.now() / 1000), sig = (secret) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
  const send = (secret) => app.request('hooks.test', 'POST', '/webhooks/stripe/test', { body, headers: { 'stripe-signature': sig(secret) } });
  assert.equal((await send('whsec_wrong')).status, 400);
  assert.equal((await send(WH)).status, 200); assert.equal((await send(WH)).status, 200);
  assert.equal((await app.sql("select count(*)::int as n from platform.stripe_events where id = 'evt_1'")).rows[0].n, 1);
});
test('an archived tenant is off the web and its people cannot get in', async () => {
  assert.equal((await admin('PATCH', `/api/console/tenants/${a}`, { status: 'archived' })).status, 200);
  assert.notEqual((await app.request(app.hostOf('north'), 'GET', '/')).status, 200);
  assert.notEqual((await app.request(app.hostOf('north'), 'POST', '/api/auth/login', { body: { email: 'owner@north.test', password: 'a long test password' } })).status, 200);
  assert.equal((await admin('PATCH', `/api/console/tenants/${a}`, { status: 'live' })).status, 200);
});
test('SimplexCore can read its three views and nothing else', async () => {
  await app.sql('create schema if not exists auth'); await app.sql('create table if not exists auth.users (id uuid, last_sign_in_at timestamptz, created_at timestamptz, deleted_at timestamptz)');
  await app.sql(readFileSync(new URL('../../setup/simplexcore.sql', import.meta.url), 'utf8'));
  await app.sql("alter role simplexcore_reader with password 'reader-test-only'");
  const u = new URL(process.env.EXC_DATABASE_URL); u.username = 'simplexcore_reader'; u.password = 'reader-test-only';
  const c = new pg.Client({ connectionString: u.toString() });
  await c.connect();
  try {
    assert.ok((await c.query('select * from simplexcore.tenants')).rows.length >= 2);
    assert.deepEqual((await c.query('select state from simplexcore.domains')).rows, [{ state: 'pending_dns' }]);
    assert.equal((await c.query('select users_total from simplexcore.activity')).rows.length, 1);
    await assert.rejects(c.query('select * from public.memberships'), /permission denied/);
    await assert.rejects(c.query('select * from platform.tenants'), /permission denied/);
  } finally { await c.end(); }
});
