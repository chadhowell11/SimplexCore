// SimplexCore's own database: migrations, the monitor (health and collectors) and the API with sign-in.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { freshDb, platformDb, pg } from './_db.js';

const coreUrl = await freshDb('sxc_test_core');
process.env.SXC_DATABASE_URL = coreUrl;
process.env.SXC_TOTP_KEY = randomBytes(32).toString('hex');
const { migrate } = await import('../../scripts/migrate.js');
const { corePool, closePools } = await import('../../lib/db.js');
const monitor = await import('../../lib/monitor.js');
const { createApp } = await import('../../app.js');
const { hashPassword } = await import('../../lib/auth/password.js');
const { codeAt, stepOf } = await import('../../lib/auth/totp.js');

const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);
let server, base;

before(async () => {
  await migrate({ log: () => {} });
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server?.close(); await closePools(); });

test('migrations are idempotent and seed the four platforms', async () => {
  assert.deepEqual(await migrate({ log: () => {} }), []);
  assert.deepEqual((await q('select key from core.products order by sort')).map((r) => r.key), ['restful', 'tatamiway', 'morphsight', 'ownhealth']);
});

test('/healthz reads and writes', async () => {
  const r = await fetch(`${base}/healthz`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, db: 'ok', write: 'ok' });
});

test('health tick: passes, failures, then down after three in a row', async () => {
  let answer = { status: 200, body: { ok: true } };
  const fetchImpl = async () => new Response(JSON.stringify(answer.body), { status: answer.status });
  await monitor.healthTick({ fetchImpl });
  assert.equal((await q(`select state from core.product_status where product_key = 'restful'`))[0].state, 'up');
  answer = { status: 503, body: { ok: false } };
  await monitor.healthTick({ fetchImpl });
  const s1 = (await q(`select * from core.product_status where product_key = 'restful'`))[0];
  assert.equal(s1.state, 'degraded');
  assert.equal(s1.last_error, 'answered HTTP 503');
  await monitor.healthTick({ fetchImpl });
  await monitor.healthTick({ fetchImpl });
  assert.equal((await q(`select state from core.product_status where product_key = 'restful'`))[0].state, 'down');
  assert.equal((await q(`select count(*)::int as n from core.health_checks where product_key = 'restful'`))[0].n, 4);
  const err = await monitor.healthTick({ fetchImpl: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); } });
  assert.equal(err, 4);
  assert.match((await q(`select last_error from core.product_status where product_key = 'tatamiway'`))[0].last_error, /unreachable \(ENOTFOUND\)/);
});

test('collector: a health-only platform is never read, even when handed a pool', async () => {
  let touched = false;
  const spy = { connect: async () => { touched = true; throw new Error('must not connect'); }, query: async () => { touched = true; throw new Error('must not query'); } };
  const out = await monitor.collectProduct('ownhealth', { pool: /** @type {any} */ (spy) });
  assert.deepEqual(out, { directory: 'not_read', activity: 'not_read' });
  assert.equal(touched, false);
  assert.equal((await q("select count(*)::int n from core.collector_runs where product_key = 'ownhealth'"))[0].n, 0);
});

test('collector: not configured is its own state', async () => {
  const r = await monitor.collectProduct('tatamiway', { pool: null });
  assert.deepEqual(r, { directory: 'not_configured', activity: 'not_configured' });
  assert.equal((await q(`select state from core.collector_runs where product_key = 'tatamiway' and collector = 'directory'`))[0].state, 'not_configured');
});

test('collector: reads a platform, marks removed tenants gone, keeps the last good read when a read fails', async () => {
  const { readerUrl, ownerUrl } = await platformDb('restful');
  const pool = new pg.Pool({ connectionString: readerUrl, max: 1 });
  try {
    assert.deepEqual(await monitor.collectProduct('restful', { pool }), { directory: 'ok', activity: 'ok' });
    assert.equal((await q(`select count(*)::int as n from core.tenants where product_key = 'restful' and gone_at is null`))[0].n, 2);
    assert.equal((await q(`select users_total from core.activity_daily where product_key = 'restful'`))[0].users_total, 4);

    const o = new pg.Client({ connectionString: ownerUrl }); await o.connect();
    await o.query(`delete from platform.tenants where slug = 'resteasy'`);
    await monitor.collectProduct('restful', { pool });
    const gone = await q(`select slug, gone_at from core.tenants where product_key = 'restful' order by slug`);
    assert.equal(gone.find((t) => t.slug === 'resteasy').gone_at instanceof Date, true, 'removed tenant kept and marked gone');
    assert.equal(gone.find((t) => t.slug === 'carsons').gone_at, null);

    await o.query('drop view simplexcore.tenants'); await o.end();
    const r = await monitor.collectProduct('restful', { pool });
    assert.equal(r.directory, 'failed');
    const run = (await q(`select * from core.collector_runs where product_key = 'restful' and collector = 'directory'`))[0];
    assert.equal(run.last_error, 'the simplexcore views are missing (run the setup script)');
    assert.ok(run.last_ok_at, 'the last good read is remembered');
    assert.equal((await q(`select count(*)::int as n from core.tenants where product_key = 'restful' and gone_at is null`))[0].n, 1, 'a failed read erases nothing');
  } finally { await pool.end(); }
});

// ---- sign-in and the API ----
const EMAIL = 'op@example.com', PASSWORD = 'a long test password';
function jar() {
  let cookie = '';
  return async (path, { method = 'GET', body, headers = {} } = {}) => {
    const r = await fetch(`${base}${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null) };
  };
}

test('sign-in needs the password and then an authenticator code; the code works once', async () => {
  await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3)', [EMAIL, 'Op', await hashPassword(PASSWORD)]);
  const call = jar();
  assert.equal((await call('/api/overview')).status, 401);
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: 'wrong password!!' } })).body.code, 'BAD_CREDENTIALS');
  const first = await call('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
  assert.equal(first.body.next, 'enroll');
  assert.match(first.body.qr_data_url, /^data:image\/gif;base64,/);
  assert.equal((await call('/api/overview')).status, 401, 'the password alone does not sign in');
  assert.equal((await call('/api/auth/code', { method: 'POST', body: { code: '000000' } })).body.code, 'BAD_CODE');
  const code = codeAt(first.body.secret, stepOf(new Date()));
  assert.equal((await call('/api/auth/code', { method: 'POST', body: { code } })).status, 200);
  const ov = await call('/api/overview');
  assert.equal(ov.status, 200);
  assert.equal(ov.body.products.length, 4);
  assert.ok(Array.isArray(ov.body.attention));

  const again = jar();
  assert.equal((await again('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } })).body.next, 'code');
  assert.equal((await again('/api/auth/code', { method: 'POST', body: { code } })).body.code, 'BAD_CODE', 'a used code is refused');
  const audit = await q(`select action from core.audit_log order by id`);
  assert.ok(audit.some((a) => a.action === 'operator.mfa_enrolled'));
});

test('writes from another origin are refused; product edits are audited with from and to; unknown product is 404', async () => {
  const call = jar();
  const { body } = await call('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
  assert.equal(body.next, 'code');
  const op = (await q('select totp_secret_enc, totp_last_step from core.operators where email = $1', [EMAIL]))[0];
  const { openSecret } = await import('../../lib/auth/totp.js');
  const secret = openSecret(op.totp_secret_enc, Buffer.from(process.env.SXC_TOTP_KEY, 'hex'));
  const code = codeAt(secret, Number(op.totp_last_step) + 1);
  // The next step's code is inside the drift window only if the clock is near a boundary; use the current step when it is fresh.
  const cur = stepOf(new Date());
  const use = cur > Number(op.totp_last_step) ? codeAt(secret, cur) : code;
  assert.equal((await call('/api/auth/code', { method: 'POST', body: { code: use } })).status, 200);

  assert.equal((await call('/api/products/restful', { method: 'PATCH', body: { enabled: false }, headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call('/api/products/nope', { method: 'PATCH', body: { enabled: false } })).status, 404);
  assert.equal((await call('/api/products/restful', { method: 'PATCH', body: { health_url: 'ftp://x' } })).status, 400);
  const ok = await call('/api/products/restful', { method: 'PATCH', body: { health_url: 'https://restful.menu/healthz?x=1' } });
  assert.equal(ok.status, 200);
  const a = (await q(`select detail from core.audit_log where action = 'product.update' order by id desc limit 1`))[0].detail;
  assert.deepEqual(a, { from: { health_url: 'https://restful.menu/healthz' }, to: { health_url: 'https://restful.menu/healthz?x=1' } });
  const t = await call('/api/tenants?product=restful');
  assert.equal(t.status, 200);
  assert.equal(t.body.tenants.length, 1);
  assert.equal((await call('/api/tenants?product=zzz')).status, 404);
});

test('change password: needs the current one, 12+ characters, signs out other devices and keeps this one', async () => {
  const email = 'pw@example.com', old = 'first password 123', next = 'a phrase I remember';
  await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3)', [email, 'Pw', await hashPassword(old)]);
  const signIn = async () => {
    const call = jar();
    const first = await call('/api/auth/login', { method: 'POST', body: { email, password: old } });
    let secret = first.body.secret;
    if (!secret) {
      const { openSecret } = await import('../../lib/auth/totp.js');
      secret = openSecret((await q('select totp_secret_enc from core.operators where email = $1', [email]))[0].totp_secret_enc, Buffer.from(process.env.SXC_TOTP_KEY, 'hex'));
      // the first device used this step's code; this one moves the step on so the code isn't a replay
      await q('update core.operators set totp_last_step = totp_last_step - 1 where email = $1', [email]);
    }
    assert.equal((await call('/api/auth/code', { method: 'POST', body: { code: codeAt(secret, stepOf(new Date())) } })).status, 200);
    return call;
  };
  const here = await signIn();
  const other = await signIn();
  assert.equal((await other('/api/overview')).status, 200, 'control: the other device is signed in');

  assert.equal((await jar()('/api/auth/password', { method: 'POST', body: { current: old, next } })).status, 401);
  assert.equal((await here('/api/auth/password', { method: 'POST', body: { current: old, next: 'too short' } })).status, 400);
  const wrong = await here('/api/auth/password', { method: 'POST', body: { current: 'not my password', next } });
  assert.equal(wrong.status, 403);
  assert.match(wrong.body.message, /Nothing was changed/);
  assert.equal((await here('/api/auth/password', { method: 'POST', body: { current: old, next } })).status, 200);

  assert.equal((await here('/api/overview')).status, 200, 'this device stays signed in');
  assert.equal((await other('/api/overview')).status, 401, 'other devices are signed out');
  assert.equal((await jar()('/api/auth/login', { method: 'POST', body: { email, password: old } })).status, 401);
  assert.equal((await jar()('/api/auth/login', { method: 'POST', body: { email, password: next } })).status, 200);
  assert.equal((await q(`select count(*)::int n from core.audit_log where action = 'operator.password_changed' and target = $1`, [email]))[0].n, 1);
});

test('the console and the server agree on the shortest password', async () => {
  const { MIN_PASSWORD } = await import('../../lib/auth/password.js');
  const { readFileSync } = await import('node:fs');
  const shell = readFileSync(new URL('../../console/js/shell.js', import.meta.url), 'utf8');
  assert.equal(Number(shell.match(/const MIN_PASSWORD = (\d+)/)[1]), MIN_PASSWORD);
});

test('five wrong passwords lock the email for fifteen minutes', async () => {
  const call = jar();
  for (let i = 0; i < 5; i++) await call('/api/auth/login', { method: 'POST', body: { email: 'lock@example.com', password: 'nope nope nope' } });
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'lock@example.com', password: 'nope nope nope' } })).status, 429);
});

test('without SXC_TOTP_KEY sign-in is switched off (503), never silently single-factor', async () => {
  const key = process.env.SXC_TOTP_KEY;
  delete process.env.SXC_TOTP_KEY;
  try {
    const r = await jar()('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, 'MFA_NOT_CONFIGURED');
  } finally { process.env.SXC_TOTP_KEY = key; }
});
