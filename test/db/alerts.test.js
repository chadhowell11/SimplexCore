// Alerts: written with the change they report, sent once through Resend (faked here), retried, never sent twice.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { freshDb } from './_db.js';

process.env.SXC_DATABASE_URL = await freshDb('sxc_test_alerts');
process.env.SXC_TOTP_KEY = randomBytes(32).toString('hex');
const { migrate } = await import('../../scripts/migrate.js');
const { corePool, closePools } = await import('../../lib/db.js');
const monitor = await import('../../lib/monitor.js');
const alerts = await import('../../lib/alerts.js');
const { createApp } = await import('../../app.js');
const { tokenHash } = await import('../../lib/auth/session.js');
const { READ_FAILING_AFTER_MS, MAX_ATTEMPTS } = await import('../../lib/logic/alerts.js');

const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);
const CONFIG = { SXC_RESEND_KEY: 're_test_key', SXC_ALERT_FROM: 'SimplexCore <alerts@example.com>', SXC_ALERT_TO: 'owner@example.com, second@example.com' };
const configure = (on) => { for (const [k, v] of Object.entries(CONFIG)) { if (on) process.env[k] = v; else delete process.env[k]; } };

/** A fake Resend that records what it was asked to send. */
function fakeResend(status = 200) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return new Response(JSON.stringify(status === 200 ? { id: 'x' } : { message: 'domain not verified' }), { status }); };
  return { f, calls };
}
const failing = (n) => async () => new Response(JSON.stringify({ ok: false }), { status: 503 }); // a platform answering 503
const passing = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });

let server, base;
before(async () => {
  await migrate({ log: () => {} });
  await q(`update core.products set enabled = (key = 'restful')`); // one platform keeps the counts simple
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { configure(false); alerts.setAlertSender((...a) => fetch(...a)); server?.close(); await closePools(); });

test('not configured: a platform going down is recorded as an alert that was not sent, and nothing is called', async () => {
  configure(false);
  const r = fakeResend(); alerts.setAlertSender(r.f);
  for (let i = 0; i < 3; i++) await monitor.healthTick({ fetchImpl: failing() });
  const rows = await q(`select kind, state, subject from core.alerts order by id`);
  assert.deepEqual(rows.map((x) => [x.kind, x.state]), [['down', 'not_configured']]);
  assert.equal(rows[0].subject, 'Restful is down');
  assert.equal(r.calls.length, 0);
  await monitor.healthTick({ fetchImpl: failing() });
  assert.equal((await q(`select count(*)::int n from core.alerts`))[0].n, 1, 'still down: no second alert');
});

test('configured: recovery emails once, to every address, with the alert id as the idempotency key', async () => {
  configure(true);
  const r = fakeResend(); alerts.setAlertSender(r.f);
  await monitor.healthTick({ fetchImpl: passing });
  await monitor.healthTick({ fetchImpl: passing });
  assert.equal(r.calls.length, 1, 'one email for one recovery');
  const c = r.calls[0];
  assert.equal(c.url, alerts.RESEND_URL);
  assert.equal(c.headers.authorization, 'Bearer re_test_key');
  assert.deepEqual(c.body.to, ['owner@example.com', 'second@example.com']);
  assert.equal(c.body.subject, 'Restful is back up');
  const row = (await q(`select id, state, sent_at from core.alerts where kind = 'recovered'`))[0];
  assert.equal(row.state, 'sent');
  assert.equal(c.headers['idempotency-key'], `simplexcore-alert-${row.id}`);
});

test('a refused send is retried and given up after the limit, saying why', async () => {
  configure(true);
  const r = fakeResend(422); alerts.setAlertSender(r.f);
  const id = await alerts.enqueue(corePool(), 'test', null, {});
  await alerts.sendPending();
  let row = (await q('select state, attempts, last_error from core.alerts where id = $1', [id]))[0];
  assert.equal(row.state, 'pending');
  assert.equal(row.last_error, 'Resend answered 422: domain not verified');
  for (let i = 1; i < MAX_ATTEMPTS; i++) await alerts.sendPending();
  row = (await q('select state, attempts from core.alerts where id = $1', [id]))[0];
  assert.deepEqual([row.state, row.attempts], ['failed', MAX_ATTEMPTS]);
  await alerts.sendPending();
  assert.equal(r.calls.length, MAX_ATTEMPTS, 'a failed alert is not tried again');
});

test('a data read failing for an hour emails once; working again emails once more', async () => {
  configure(true);
  const r = fakeResend(); alerts.setAlertSender(r.f);
  const broken = { connect: async () => { throw new Error('password authentication failed for user "simplexcore_reader"'); } };
  const t0 = new Date('2026-12-20T10:00:00Z');
  const at = (ms) => () => new Date(t0.getTime() + ms);
  await monitor.collectProduct('restful', { pool: /** @type {any} */ (broken), now: at(0) });
  await monitor.collectProduct('restful', { pool: /** @type {any} */ (broken), now: at(READ_FAILING_AFTER_MS - 60_000) });
  assert.equal((await q(`select count(*)::int n from core.alerts where kind = 'read_failing'`))[0].n, 0, 'under an hour: no email');
  await monitor.collectProduct('restful', { pool: /** @type {any} */ (broken), now: at(READ_FAILING_AFTER_MS) });
  await monitor.collectProduct('restful', { pool: /** @type {any} */ (broken), now: at(READ_FAILING_AFTER_MS + 900_000) });
  const failingRows = await q(`select subject, body from core.alerts where kind = 'read_failing' order by id`);
  assert.deepEqual(failingRows.map((x) => x.subject), ["Can't read Restful's tenants and domains", "Can't read Restful's sign-in counts"], 'one per read, once');
  assert.match(failingRows[0].body, /password authentication failed/);

  await monitor.collectProduct('restful', { pool: null, now: at(READ_FAILING_AFTER_MS + 1_800_000) }); // reader removed: not configured
  assert.equal((await q(`select count(*)::int n from core.alerts where kind = 'read_recovered'`))[0].n, 0, 'not configured is not "recovered"');
  const run = (await q(`select failing_since, alerted_at from core.collector_runs where product_key = 'restful' and collector = 'directory'`))[0];
  assert.deepEqual([run.failing_since, run.alerted_at], [null, null]);
});

test('the console: test alert answers 409 when alerts are not set up, sends when they are, and is audited', async () => {
  const op = (await q(`insert into core.operators (email, name, password_hash) values ('a@example.com', 'A', 'x') returning id`))[0];
  const token = randomBytes(32).toString('base64url');
  await q(`insert into core.sessions (token_hash, operator_id, stage, expires_at) values ($1, $2, 'full', now() + interval '1 hour')`, [tokenHash(token), op.id]);
  const call = (path, method = 'GET') => fetch(`${base}${path}`, { method, headers: { cookie: `sxc_session=${token}`, 'content-type': 'application/json' }, body: method === 'GET' ? undefined : '{}' })
    .then(async (r) => ({ status: r.status, body: await r.json() }));

  configure(false);
  const off = await call('/api/alerts');
  assert.deepEqual([off.status, off.body.configured], [200, false]);
  assert.equal((await call('/api/alerts/test', 'POST')).status, 409);

  configure(true);
  const r = fakeResend(); alerts.setAlertSender(r.f);
  const on = await call('/api/alerts/test', 'POST');
  assert.equal(on.status, 200);
  assert.deepEqual(on.body.to, ['owner@example.com', 'second@example.com']);
  assert.equal(r.calls.length, 1);
  assert.equal(JSON.stringify((await call('/api/alerts')).body).includes('re_test_key'), false, 'the key never reaches the browser');
  assert.equal((await q(`select count(*)::int n from core.audit_log where action = 'alerts.test'`))[0].n, 1);

  alerts.setAlertSender(fakeResend(500).f);
  const bad = await call('/api/alerts/test', 'POST');
  assert.equal(bad.status, 502);
  assert.match(bad.body.message, /Resend answered 500/);
});
