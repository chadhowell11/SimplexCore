// Drives bringing in a Restful baseline, the rescan schedule (D37) and the scans platforms ask for (D38) in Chromium at 1280 and 390 wide, with page errors
// and console errors captured, against fresh databases on the dev Postgres (npm run db:dev) with invented restaurants.
//   node scripts/probe-presence-import.mjs [--shots <dir>]
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const ADMIN = process.env.TEST_PG_ADMIN_URL || 'postgres://postgres@localhost:54329/postgres';
const db = new URL(ADMIN); db.pathname = '/sxc_probe_import';
const admin = new pg.Client({ connectionString: ADMIN });
await admin.connect();
await admin.query('drop database if exists sxc_probe_import with (force)');
await admin.query('create database sxc_probe_import');
await admin.end();
process.env.SXC_DATABASE_URL = db.toString();
process.env.SXC_TOTP_KEY = randomBytes(32).toString('hex');

const { migrate } = await import('./migrate.js');
const { corePool, closePools } = await import('../lib/db.js');
const { createApp } = await import('../app.js');
const { hashPassword } = await import('../lib/auth/password.js');
const { codeAt, stepOf } = await import('../lib/auth/totp.js');
const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);

await migrate({ log: () => {} });
await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3) returning id', ['probe@example.com', 'Probe', await hashPassword('a long probe password')]);


const { platformDb } = await import('../test/db/_db.js');
const { restfulRow } = await import('../test/helpers/restful-row.js');
const { ownerUrl, readerUrl } = await platformDb('restful');
const { row } = restfulRow();
const rest = new pg.Client({ connectionString: ownerUrl });
await rest.connect();
for (const [id, slug, name] of [['00000000-0000-0000-0000-000000000011', 'harbor', 'Harbor Street Kitchen'], ['00000000-0000-0000-0000-000000000012', 'copper', 'The Copper Pot']]) {
  await rest.query('insert into platform.tenants (id, slug, name) values ($1,$2,$3)', [id, slug, name]);
  await rest.query(`insert into platform.presence_scans (tenant_id, is_baseline, created_at, name, website, rubric_version, score, checked_points, checks, facts)
    values ($1, true, '2026-12-13T23:30:00Z', $2, $3, 3, $4, $5, $6, $7)`, [id, name, `https://${slug}.example/`, row.score, row.checked_points, JSON.stringify(row.checks), JSON.stringify(row.facts)]);
}

const server = createApp().listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

let playwright;
try { playwright = createRequire(import.meta.url)('playwright'); } catch { playwright = await import('playwright'); }
const browser = await playwright.chromium.launch();
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`${ok ? 'ok    ' : 'FAIL  '}${what}`); };

// Sign in once through the API (password, then the authenticator code) and reuse the cookie.
const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'probe@example.com', password: 'a long probe password' }) });
let cookie = login.headers.get('set-cookie').split(';')[0];
const secret = (await login.json()).secret;
const coded = await fetch(`${base}/api/auth/code`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ code: codeAt(secret, stepOf(new Date())) }) });
cookie = (coded.headers.get('set-cookie') || cookie).split(';')[0];
const [name, value] = cookie.split('=');


for (const [width, height, label, tenant] of [[1280, 900, 'desktop', 'Harbor Street Kitchen'], [390, 844, 'phone', 'The Copper Pot']]) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addCookies([{ name, value, url: base }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const shot = async (n) => { if (shots) await page.screenshot({ path: join(shots, `${n}-${label}.png`), fullPage: true }); };
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  delete process.env.SXC_READER_RESTFUL;
  await page.goto(`${base}/presence`);
  await page.waitForSelector('#scans-title');
  check(await page.locator('#imports, #importSetup, #requests').count() === 0 && !errors.length, `${label} (control): with no Restful address the page is as before ${errors.join(' | ')}`);

  process.env.SXC_READER_RESTFUL = readerUrl;
  await page.reload();
  const mine = page.locator('#imports li', { hasText: tenant });
  await mine.waitFor();
  check(new RegExp(`${row.score}`).test(await mine.textContent()), `${label}: the baseline and its score are offered`);
  check(await fits(), `${label}: the list fits`);
  await shot('list');
  await mine.locator('button').click();
  await page.waitForSelector('.score-num');
  check((await page.textContent('.score-num')) === String(row.score), `${label}: the scan opens with the same score`);
  check(/Dec 13, 2026.*in Restful/.test(await page.textContent('.score-head')) && /Baseline/.test(await page.textContent('.score-head')), `${label}: it keeps its date and is the baseline`);
  check(await page.inputValue('#rescanEvery') === 'monthly', `${label}: monthly until someone picks`);
  await page.selectOption('#rescanEvery', 'off');
  await page.waitForFunction(() => /Not scanned again/.test(document.body.textContent));
  await page.selectOption('#rescanEvery', 'weekly');
  await page.waitForFunction(() => /Next rescan|rescan is due/.test(document.body.textContent));
  await page.reload();
  await page.waitForSelector('#rescanEvery');
  check(await page.inputValue('#rescanEvery') === 'weekly', `${label}: the schedule is kept`);
  check(await fits(), `${label}: the scan page fits`);
  await shot('scan');
  await page.click('text=Clear baseline');
  check(/Clear the baseline\?/.test(await page.textContent('dialog[open]')), `${label}: clearing a baseline asks first`);
  await page.keyboard.press('Escape');
  // Scans a platform asked for (D38): none, no panel; one waiting and one failed, and trying the failed one again.
  await q(`insert into core.presence_requests (product_key, ref, kind, name, state, attempts, last_error, finished_at) values
    ('restful', $1, 'demo_request', 'Waiting Cafe', 'waiting', 0, null, null), ('restful', $2, 'demo_request', 'Failed Cafe', 'failed', 3, 'Google is down', now())`, [`w-${label}`, `f-${label}`]);
  await page.goto(`${base}/presence`);
  await page.waitForSelector('#requests');
  check(/Waiting to be scanned/.test(await page.textContent('#requests')) && /Couldn't be scanned: Google is down/.test(await page.textContent('#requests')), `${label}: what is waiting and what failed, with why`);
  check(await fits(), `${label}: the requests fit`);
  await shot('requests');
  await page.locator('#requests button').click();
  await page.waitForFunction(() => { const r = document.querySelector('#requests'); return r && !r.querySelector('button') && document.readyState === 'complete'; });
  check((await q("select state from core.presence_requests where ref = $1", [`f-${label}`]))[0].state === 'waiting', `${label}: Try again puts it back in line`);
  await q('delete from core.presence_requests');
  await page.goto(`${base}/presence`);
  await page.waitForSelector('#scans-title');
  check(await page.locator('#imports li', { hasText: tenant }).count() === 0, `${label}: once here it is no longer offered`);
  check(errors.length === 0, `${label}: no page or console errors ${errors.join(' | ')}`);
  await ctx.close();
}
await browser.close(); server.close(); await rest.end(); await closePools();
console.log(failures.length ? `${failures.length} FAILED` : 'all passed');
process.exit(failures.length ? 1 : 0);
