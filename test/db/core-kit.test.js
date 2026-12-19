// The Core Kit's SQL against a real Postgres: the webhook ledger, the outbox (lease, retries, expiry, the marketing
// guard, two drainers at once), the audit trigger and the health row. Each SQL file runs twice (idempotent).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { freshDb, runSql, pg } from './_db.js';
import { ROOT } from '../helpers/files.js';
import { sqlLedger } from '../../packages/stripe/index.js';
import { createOutbox, enqueue, createMailer } from '../../packages/email/index.js';
import { createAudit, sqlInsert } from '../../packages/audit/index.js';
import { createHealth, HEALTH_WRITE_SQL } from '../../packages/ops/index.js';

const FILES = ['packages/stripe/sql/stripe-events.sql', 'packages/email/sql/outbox.sql', 'packages/audit/sql/audit.sql', 'packages/ops/sql/health.sql'].map((f) => join(ROOT, f));
let pool;
const query = (sql, params) => pool.query(sql, params);
const T1 = '11111111-1111-4111-8111-111111111111';

before(async () => {
  const url = await freshDb('sxc_test_core_kit');
  await runSql(url, FILES);
  await runSql(url, FILES);
  pool = new pg.Pool({ connectionString: url, max: 4 });
});
after(async () => { await pool.end(); });

test('stripe ledger: claimed once, a repeat is false, a failed handler frees the claim, a recorded event is kept', async () => {
  const l = sqlLedger(query);
  const evt = { id: 'evt_db_1', type: 'invoice.paid' };
  assert.equal(await l.claim(evt, 'test', T1), true);
  assert.equal(await l.claim(evt, 'test', T1), false);
  await l.finish(evt.id, 'handler blew up');
  assert.equal(await l.claim(evt, 'test', T1), true, 'Stripe retry gets a real second attempt');
  await l.finish(evt.id);
  await l.finish(evt.id, 'late error'); // a processed event is never deleted
  assert.equal((await query('select processed_at is not null as done from platform.stripe_events where id = $1', [evt.id])).rows[0].done, true);
  await l.record({ id: 'evt_db_2', type: 'balance.available' }, 'live', null, 'not handled');
  assert.equal((await query("select error from platform.stripe_events where id = 'evt_db_2'", [])).rows[0].error, 'not handled');
  await assert.rejects(query("insert into platform.stripe_events (id, mode, type) values ('x', 'prod', 't')", []), /check/);
});

const content = (to) => ({ subject: `Hi ${to}`, text: 'Hello', html: '<p>Hello</p>' });
const sends = [];
const fakeSend = async (m) => { sends.push(m); if (m.to.startsWith('down')) { const { EmailError } = await import('../../packages/email/index.js'); throw new EmailError('PROVIDER_UNAVAILABLE', '503'); } return { status: 'sent', id: `msg_${sends.length}` }; };
const build = async (row) => (row.template === 'reminder' && row.data.cancelled ? { skip: 'the request was cancelled' } : { to: row.to_address, content: content(row.to_address), from: 'P <p@send.test>', headers: row.data.headers || null });

test('outbox: sent with the row id as the key; skipped; expired; a retry is scheduled; a dedupe key queues once', async () => {
  await query('delete from platform.email_outbox', []);
  const a = await enqueue(query, { tenantId: T1, to: 'Guest@Example.test', template: 'order', data: { order: 1 } });
  await enqueue(query, { tenantId: T1, to: 'g2@example.test', template: 'reminder', data: { cancelled: true } });
  await enqueue(query, { tenantId: T1, to: 'g3@example.test', template: 'signin', expiresAt: new Date(Date.now() - 1000) });
  await enqueue(query, { tenantId: T1, to: 'down@example.test', template: 'order' });
  assert.ok(await enqueue(query, { tenantId: T1, to: 'g5@example.test', template: 'order', dedupeKey: 'rem:1' }));
  assert.equal(await enqueue(query, { tenantId: T1, to: 'g5@example.test', template: 'order', dedupeKey: 'rem:1' }), null);
  const ob = createOutbox({ query, send: fakeSend, build, log: () => {} });
  const c = await ob.drainOnce();
  assert.deepEqual({ ...c }, { claimed: 5, sent: 2, logged: 0, suppressed: 0, skipped: 1, expired: 1, failed: 0, retry: 1, waiting: 0 });
  const sentA = sends.find((m) => m.to === 'guest@example.test');
  assert.equal(sentA.idempotencyKey, a, 'the row id is the provider key');
  const rows = Object.fromEntries((await query('select to_address, status, attempts, send_after > now() + interval \'30 seconds\' as later from platform.email_outbox', [])).rows.map((r) => [r.to_address, r]));
  assert.equal(rows['guest@example.test'].status, 'sent');
  assert.equal(rows['g2@example.test'].status, 'skipped');
  assert.equal(rows['g3@example.test'].status, 'expired');
  assert.deepEqual([rows['down@example.test'].status, rows['down@example.test'].attempts, rows['down@example.test'].later], ['pending', 1, true]);
  assert.equal((await ob.drainOnce()).claimed, 0, 'nothing due: the retry waits its minute');
});

test('outbox: not configured waits without spending attempts; give up after a day; marketing without unsubscribe never goes', async () => {
  await query('delete from platform.email_outbox', []);
  await enqueue(query, { tenantId: T1, to: 'a@example.test', template: 'order' });
  const notConfigured = createMailer({ config: () => ({ apiKey: null }), production: true, log: () => {} });
  const ob = createOutbox({ query, send: notConfigured, build, log: () => {} });
  const c = await ob.drainOnce();
  assert.equal(c.waiting, 1);
  assert.deepEqual((await query('select status, attempts from platform.email_outbox', [])).rows[0], { status: 'pending', attempts: 0 });
  await query("update platform.email_outbox set send_after = now(), created_at = now() - interval '25 hours'", []);
  assert.equal((await ob.drainOnce()).failed, 1, 'never a day-late flood');
  assert.match((await query('select last_error from platform.email_outbox', [])).rows[0].last_error, /gave up after 24 hours/);

  await query('delete from platform.email_outbox', []);
  await enqueue(query, { tenantId: T1, to: 'm1@example.test', template: 'promo', category: 'marketing' });
  await enqueue(query, { tenantId: T1, to: 'm2@example.test', template: 'promo', category: 'marketing', data: { headers: { 'List-Unsubscribe': '<https://u.test/u/1>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } });
  const withLink = async (row) => ({ ...(await build(row)), content: { ...content(row.to_address), html: row.to_address === 'm2@example.test' ? '<a href="https://u.test/u/1">Unsubscribe</a>' : '<p>no link</p>' } });
  sends.length = 0;
  const r = await createOutbox({ query, send: fakeSend, build: withLink, log: () => {} }).drainOnce();
  assert.equal(r.sent, 1); assert.equal(r.failed, 1);
  assert.deepEqual(sends.map((m) => m.to), ['m2@example.test']);
});

test('outbox: two drainers at once never take the same row', async () => {
  await query('delete from platform.email_outbox', []);
  for (let i = 0; i < 30; i++) await enqueue(query, { tenantId: T1, to: `p${i}@example.test`, template: 'order' });
  sends.length = 0;
  const slowSend = async (m) => { await new Promise((r) => setTimeout(r, 2)); return fakeSend(m); };
  const one = createOutbox({ query, send: slowSend, build, batch: 20, log: () => {} });
  const two = createOutbox({ query, send: slowSend, build, batch: 20, log: () => {} });
  const [a, b] = await Promise.all([one.drainOnce(), two.drainOnce()]);
  assert.equal(a.claimed + b.claimed, 30);
  assert.equal(new Set(sends.map((m) => m.to)).size, sends.length, 'no address sent twice');
  assert.equal(sends.length, 30);
});

test('audit trigger: {from, to} of what changed, secrets hidden, an updated_at-only change not logged; a broken log never blocks the write', async () => {
  await query(`create table if not exists public.kit_items (id uuid primary key default gen_random_uuid(), tenant_id uuid not null, name text, api_key text, updated_at timestamptz default now())`, []);
  await query("select platform.attach_audit('public.kit_items')", []);
  await query("select platform.attach_audit('public.kit_items')", []); // idempotent
  await query('delete from platform.audit_log', []);
  const id = (await query("insert into public.kit_items (tenant_id, name, api_key) values ($1, 'Soup', 'sk_1') returning id", [T1])).rows[0].id;
  await query("update public.kit_items set name = 'Stew', api_key = 'sk_2' where id = $1", [id]);
  await query('update public.kit_items set updated_at = now() + interval \'1 minute\' where id = $1', [id]);
  await query('delete from public.kit_items where id = $1', [id]);
  const log = (await query('select tenant_id, table_name, row_id, action, diff from platform.audit_log order by id', [])).rows;
  assert.deepEqual(log.map((r) => r.action), ['insert', 'update', 'delete']);
  assert.equal(log[0].tenant_id, T1);
  assert.equal(log[0].table_name, 'public.kit_items');
  assert.equal(log[0].row_id, id);
  assert.equal(log[0].diff.to.api_key, '[hidden]');
  assert.deepEqual(log[1].diff, { from: { name: 'Soup', api_key: '[hidden]' }, to: { name: 'Stew', api_key: '[hidden]' } });
  assert.equal(log[2].diff.from.name, 'Stew');
  await query('alter table platform.audit_log rename to audit_log_away', []);
  try {
    await query("insert into public.kit_items (tenant_id, name) values ($1, 'Still saved')", [T1]);
    assert.equal((await query("select count(*)::int as n from public.kit_items where name = 'Still saved'", [])).rows[0].n, 1);
    const logs = [];
    const audit = createAudit({ insert: sqlInsert(query), log: (m) => logs.push(m) });
    assert.equal(await audit({ tenantId: T1, table: 'tenants', action: 'features.set', diff: {} }), false);
    assert.match(logs[0], /was not recorded/);
  } finally { await query('alter table platform.audit_log_away rename to audit_log', []); }
  const audit = createAudit({ insert: sqlInsert(query) });
  assert.equal(await audit({ tenantId: T1, userId: null, table: 'platform_admins', rowId: 'login-1', action: 'insert', diff: { to: { user_id: 'login-1' } } }), true, 'a text row id fits (TatamiWay)');
});

test('health: the write probe upserts one row however often it runs', async () => {
  const h = createHealth({ checks: { read: () => query('select 1', []), write: () => query(HEALTH_WRITE_SQL, []) }, cacheMs: 0 });
  for (let i = 0; i < 3; i++) assert.equal((await h.probe()).ok, true);
  assert.equal((await query('select count(*)::int as n from platform.health_checks', [])).rows[0].n, 1);
});
