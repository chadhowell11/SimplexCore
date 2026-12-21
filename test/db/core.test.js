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
  await q(`insert into core.products (key, name, base_url, health_url, kind, data_scope, enabled, sort)
           values ('hp', 'Health Only', 'https://hp.example', 'https://hp.example/healthz', 'single_domain', 'health_only', false, 99)`);
  let touched = false;
  const spy = { connect: async () => { touched = true; throw new Error('must not connect'); }, query: async () => { touched = true; throw new Error('must not query'); } };
  try {
    const out = await monitor.collectProduct('hp', { pool: /** @type {any} */ (spy) });
    assert.deepEqual(out, { directory: 'not_read', activity: 'not_read' });
    assert.equal(touched, false);
    assert.equal((await q("select count(*)::int n from core.collector_runs where product_key = 'hp'"))[0].n, 0);
  } finally { await q(`delete from core.products where key = 'hp'`); }
});

test('collector: OwnHealth is activity-only (D21): only the counts view is ever queried', async () => {
  assert.equal((await q(`select data_scope from core.products where key = 'ownhealth'`))[0].data_scope, 'activity_only');
  assert.deepEqual(await monitor.collectProduct('ownhealth', { pool: null }), { directory: 'not_read', activity: 'not_configured' });
  const asked = [];
  const client = { query: async (sql) => { asked.push(sql); return { rows: /simplexcore\.activity/.test(sql) ? [{ users_total: 5, active_1d: 1, active_7d: 2, active_30d: 3, new_30d: 2 }] : [] }; }, release() {} };
  const spy = { connect: async () => client, query: async () => { throw new Error('no direct query on a platform pool'); } };
  const out = await monitor.collectProduct('ownhealth', { pool: /** @type {any} */ (spy) });
  assert.deepEqual(out, { directory: 'not_read', activity: 'ok' });
  const reads = asked.filter((s) => /^select/i.test(s));
  assert.deepEqual(reads, ['select * from simplexcore.activity'], 'one read, of the counts view');
  assert.equal((await q(`select users_total from core.activity_daily where product_key = 'ownhealth'`))[0].users_total, 5);
  const runs = (await q(`select collector, state from core.collector_runs where product_key = 'ownhealth' order by collector`));
  assert.deepEqual(runs.map((r) => [r.collector, r.state]), [['activity', 'ok']], 'no directory run is recorded');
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
// A browser's cookie jar: the session cookie and, once remembered, the device cookie (sxc_device).
function jar(start = {}) {
  const cookies = { ...start };
  const call = async (path, { method = 'GET', body, headers = {} } = {}) => {
    const cookie = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    const r = await fetch(`${base}${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const set of r.headers.getSetCookie()) {
      const [pair, ...attrs] = set.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i).trim(), value = pair.slice(i + 1).trim();
      if (!value || attrs.some((a) => a.trim() === 'Max-Age=0')) delete cookies[name]; else cookies[name] = value;
    }
    return { status: r.status, body: await r.json().catch(() => null), setCookies: r.headers.getSetCookie() };
  };
  call.cookies = cookies;
  return call;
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

// ---- D19: remembered devices, longer sessions, codes off ----
async function freshCode(email) {
  const { openSecret } = await import('../../lib/auth/totp.js');
  const op = (await q('select totp_secret_enc, totp_last_step from core.operators where email = $1', [email]))[0];
  const secret = openSecret(op.totp_secret_enc, Buffer.from(process.env.SXC_TOTP_KEY, 'hex'));
  // let the current step's code count again for this test (the real clock may not have moved on)
  await q('update core.operators set totp_last_step = $2 where email = $1', [email, stepOf(new Date()) - 2]);
  return codeAt(secret, stepOf(new Date()));
}
async function enrolled(email, password) {
  await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3)', [email, 'R', await hashPassword(password)]);
  const call = jar();
  const first = await call('/api/auth/login', { method: 'POST', body: { email, password } });
  assert.equal((await call('/api/auth/code', { method: 'POST', body: { code: codeAt(first.body.secret, stepOf(new Date())) } })).status, 200);
  return call;
}
const ageOf = (setCookies, name) => Number(setCookies.find((c) => c.startsWith(`${name}=`))?.match(/Max-Age=(\d+)/)?.[1]);

test('remember this device: the code is skipped there for 30 days, the session is long, and only there', async () => {
  const email = 'remember@example.com', password = 'remember me please';
  await enrolled(email, password);

  // Without remember: a 12-hour session and no device cookie (control).
  const plain = jar();
  assert.equal((await plain('/api/auth/login', { method: 'POST', body: { email, password } })).body.next, 'code');
  const c0 = await plain('/api/auth/code', { method: 'POST', body: { code: await freshCode(email) } });
  assert.equal(ageOf(c0.setCookies, 'sxc_session'), 12 * 3600);
  assert.equal(plain.cookies.sxc_device, undefined);

  // With remember: a 30-day session and a 30-day device cookie.
  const phone = jar();
  assert.equal((await phone('/api/auth/login', { method: 'POST', body: { email, password, remember: true } })).body.next, 'code');
  const c1 = await phone('/api/auth/code', { method: 'POST', body: { code: await freshCode(email), remember: true } });
  assert.equal(c1.status, 200);
  assert.equal(ageOf(c1.setCookies, 'sxc_session'), 30 * 24 * 3600);
  assert.equal(ageOf(c1.setCookies, 'sxc_device'), 30 * 24 * 3600);
  assert.match(c1.setCookies.find((c) => c.startsWith('sxc_device=')), /HttpOnly; SameSite=Strict/);
  const row = (await q('select idle_secs from core.sessions s join core.operators o on o.id = s.operator_id where o.email = $1 and s.idle_secs is not null', [email]));
  assert.equal(row.length, 1);
  assert.equal(row[0].idle_secs, 7 * 24 * 3600);

  // Next sign-in on that device: password only. The device cookie alone does nothing.
  const later = jar({ sxc_device: phone.cookies.sxc_device });
  assert.equal((await later('/api/overview')).status, 401, 'the device cookie is not a session');
  assert.equal((await later('/api/auth/login', { method: 'POST', body: { email, password: 'the wrong one!!' } })).status, 401, 'the password is still needed');
  const skip = await later('/api/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(skip.body.next, 'done');
  assert.equal(ageOf(skip.setCookies, 'sxc_session'), 30 * 24 * 3600);
  assert.equal((await later('/api/overview')).status, 200);

  // Another browser still needs the code; so does another operator on the remembered browser.
  assert.equal((await jar()('/api/auth/login', { method: 'POST', body: { email, password } })).body.next, 'code');
  const other = 'remember2@example.com';
  await enrolled(other, password);
  assert.equal((await jar({ sxc_device: phone.cookies.sxc_device })('/api/auth/login', { method: 'POST', body: { email: other, password } })).body.next, 'code');

  // An expired remembered device asks for the code again.
  await q(`update core.trusted_devices set expires_at = now() - interval '1 second' where operator_id = (select id from core.operators where email = $1)`, [email]);
  assert.equal((await jar({ sxc_device: phone.cookies.sxc_device })('/api/auth/login', { method: 'POST', body: { email, password } })).body.next, 'code');
  const a = await q(`select detail from core.audit_log where action = 'operator.sign_in' and detail ? 'without_code' order by id desc limit 1`);
  assert.deepEqual(a[0].detail, { without_code: 'remembered_device', long: true });
});

test('a long session still ends after 7 days unused; a standard one after 2 hours', async () => {
  const email = 'idle@example.com', password = 'idle idle idle idle';
  await enrolled(email, password);
  const long = jar();
  await long('/api/auth/login', { method: 'POST', body: { email, password, remember: true } });
  await long('/api/auth/code', { method: 'POST', body: { code: await freshCode(email), remember: true } });
  const opId = (await q('select id from core.operators where email = $1', [email]))[0].id;
  await q(`update core.sessions set last_seen_at = now() - interval '3 hours' where operator_id = $1`, [opId]);
  assert.equal((await long('/api/overview')).status, 200, 'three hours idle is fine on a remembered device');
  await q(`update core.sessions set last_seen_at = now() - interval '8 days' where operator_id = $1 and idle_secs is not null`, [opId]);
  assert.equal((await long('/api/overview')).status, 401, 'eight days idle is not');

  const short = jar();
  await short('/api/auth/login', { method: 'POST', body: { email, password } });
  await short('/api/auth/code', { method: 'POST', body: { code: await freshCode(email) } });
  await q(`update core.sessions set last_seen_at = now() - interval '3 hours' where operator_id = $1 and idle_secs is null and stage = 'full'`, [opId]);
  assert.equal((await short('/api/overview')).status, 401, 'control: a standard session ends after 2 hours idle');
});

test('codes off needs the password and a current code; then the password alone signs in; back on needs the password', async () => {
  const email = 'codes@example.com', password = 'codes off for me pls';
  const call = await enrolled(email, password);
  assert.deepEqual((await call('/api/auth/security')).body, { codes: 'on', codes_off_at: null, remembered_devices: 0, this_device_remembered: false });
  assert.equal((await jar()('/api/auth/codes', { method: 'POST', body: { on: false, password, code: '123456' } })).status, 401);
  assert.equal((await call('/api/auth/codes', { method: 'POST', body: { password } })).status, 400);
  const badPw = await call('/api/auth/codes', { method: 'POST', body: { on: false, password: 'nope nope nope', code: await freshCode(email) } });
  assert.equal(badPw.status, 403);
  assert.match(badPw.body.message, /Nothing was changed/);
  const badCode = await call('/api/auth/codes', { method: 'POST', body: { on: false, password, code: '000000' } });
  assert.equal(badCode.status, 403);
  assert.equal(badCode.body.code, 'BAD_CODE');
  assert.equal((await jar()('/api/auth/login', { method: 'POST', body: { email, password } })).body.next, 'code', 'still on after the refusals');

  assert.equal((await call('/api/auth/codes', { method: 'POST', body: { on: false, password, code: await freshCode(email) } })).status, 200);
  assert.equal((await call('/api/auth/security')).body.codes, 'off');
  const fresh = jar();
  const r = await fresh('/api/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(r.body.next, 'done');
  assert.equal(ageOf(r.setCookies, 'sxc_session'), 12 * 3600, 'codes off without remember is a standard session');
  assert.equal((await fresh('/api/overview')).status, 200);
  assert.equal((await jar()('/api/auth/login', { method: 'POST', body: { email, password: 'wrong wrong wrong' } })).status, 401, 'the password still counts');

  assert.equal((await call('/api/auth/codes', { method: 'POST', body: { on: true, password: 'wrong wrong wrong' } })).status, 403);
  assert.equal((await call('/api/auth/codes', { method: 'POST', body: { on: true, password } })).status, 200);
  assert.equal((await jar()('/api/auth/login', { method: 'POST', body: { email, password } })).body.next, 'code');
  const changes = await q(`select detail from core.audit_log where action = 'operator.codes_changed' and target = $1 order by id`, [email]);
  assert.deepEqual(changes.map((c) => c.detail), [{ from: 'on', to: 'off' }, { from: 'off', to: 'on' }]);
});

test('forgetting devices, a password change and turning codes back on each forget remembered devices', async () => {
  const email = 'forget@example.com', password = 'forget me not please';
  await enrolled(email, password);
  const remembered = async () => {
    const c = jar();
    await c('/api/auth/login', { method: 'POST', body: { email, password, remember: true } });
    assert.equal((await c('/api/auth/code', { method: 'POST', body: { code: await freshCode(email), remember: true } })).status, 200);
    return c;
  };
  const skips = async (c) => (await jar({ sxc_device: c.cookies.sxc_device })('/api/auth/login', { method: 'POST', body: { email, password } })).body.next === 'done';

  const a = await remembered(), b = await remembered();
  assert.equal((await a('/api/auth/security')).body.remembered_devices, 2);
  assert.equal((await a('/api/auth/security')).body.this_device_remembered, true);
  assert.ok(await skips(b), 'control: b is remembered');
  const f = await a('/api/auth/devices/forget', { method: 'POST', body: {} });
  assert.equal(f.body.forgotten, 2);
  assert.equal(a.cookies.sxc_device, undefined, 'the device cookie is cleared');
  assert.equal((await a('/api/overview')).status, 200, 'signed-in sessions stay signed in');
  assert.ok(!await skips(b));

  // Password change: this device stays remembered, the other is forgotten.
  const here = await remembered(), there = await remembered();
  assert.equal((await here('/api/auth/password', { method: 'POST', body: { current: password, next: password + '!' } })).status, 200);
  const pw2 = password + '!';
  const skips2 = async (c) => (await jar({ sxc_device: c.cookies.sxc_device })('/api/auth/login', { method: 'POST', body: { email, password: pw2 } })).body.next === 'done';
  assert.ok(await skips2(here));
  assert.ok(!await skips2(there));
});

test('the sign-in settings and the login page name the routes the server has', async () => {
  const { readFileSync } = await import('node:fs');
  const shell = readFileSync(new URL('../../console/js/shell.js', import.meta.url), 'utf8');
  for (const path of ['/api/auth/security', '/api/auth/codes', '/api/auth/devices/forget']) assert.ok(shell.includes(path), path);
  const login = readFileSync(new URL('../../console/js/pages/login.js', import.meta.url), 'utf8');
  assert.match(login, /r\.next === 'done'/);
});
