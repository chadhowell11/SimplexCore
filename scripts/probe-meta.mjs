// Drives the Meta page (D31) in Chromium at 1280 and 390 wide, with page errors and console errors captured: nothing
// set up, connections in every state, posts that didn't go out, Disconnect, and a read that fails. Invented businesses,
// on a fresh database on the dev Postgres (npm run db:dev), with a stand-in for Meta. Fails on any problem.
//   node scripts/probe-meta.mjs [--shots <dir>]
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { fakeMeta } from '../test/helpers/fake-meta.js';

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const ADMIN = process.env.TEST_PG_ADMIN_URL || 'postgres://postgres@localhost:54329/postgres';
const db = new URL(ADMIN); db.pathname = '/sxc_probe_meta';
const admin = new pg.Client({ connectionString: ADMIN });
await admin.connect();
await admin.query('drop database if exists sxc_probe_meta with (force)');
await admin.query('create database sxc_probe_meta');
await admin.end();
const { ENV } = await import('../lib/env.js');
const fb = await fakeMeta({ 1234567890123456: 'probe-secret' });
process.env[ENV.databaseUrl] = db.toString();
process.env[ENV.totpKey] = randomBytes(32).toString('hex');
process.env[ENV.testMetaBase] = fb.url;

const { migrate } = await import('./migrate.js');
const { corePool, closePools } = await import('../lib/db.js');
const { createApp } = await import('../app.js');
const { hashPassword } = await import('../lib/auth/password.js');
const { codeAt, stepOf } = await import('../lib/auth/totp.js');
const { sealSecret } = await import('../lib/auth/totp.js');
const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`${ok ? 'ok    ' : 'FAIL  '}${what}`); };

await migrate({ log: () => {} });
await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3)', ['probe@example.com', 'Probe', await hashPassword('a long probe password')]);
const server = createApp().listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
process.env[ENV.publicOrigin] = base;
const post = (path, body, c) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
const login = await post('/api/auth/login', { email: 'probe@example.com', password: 'a long probe password' });
let cookie = login.headers.get('set-cookie').split(';')[0];
const coded = await post('/api/auth/code', { code: codeAt((await login.json()).secret, stepOf(new Date())) }, cookie);
cookie = (coded.headers.get('set-cookie') || cookie).split(';')[0];
const [name, value] = cookie.split('=');
let playwright;
try { playwright = createRequire(import.meta.url)('playwright'); } catch { playwright = await import('playwright'); }
const browser = await playwright.chromium.launch();

const seal = randomBytes(32);
async function seed() {
  await q('truncate core.meta_connections, core.meta_posts');
  await q(`insert into core.tenants (product_key, tenant_id, name) values ('restful','t1','Harbor Street Kitchen'), ('restful','t2','The Long Name of a Quiet Country Restaurant'), ('tatamiway','d1','Corner Dojo') on conflict do nothing`);
  const add = (product, tenant, state, page, ig, problem) => q(`insert into core.meta_connections (product_key, tenant_id, app_id, fb_user_id, user_token_enc, state, page_id, page_name, page_token_enc, ig_id, ig_username, problem)
    values ($1, $2, '1234567890123456', $2, $3, $4, $5, $6, $3, $7, $8, $9)`, [product, tenant, sealSecret('x', seal), state, page && '111', page, ig && 'ig1', ig, problem]);
  await add('restful', 't1', 'connected', 'Harbor Street Kitchen', 'harborstreetkitchen', null);
  await add('restful', 't2', 'reconnect', 'Quiet Country Restaurant', null, 'Facebook no longer accepts this connection. Connect Facebook again.');
  await add('tatamiway', 'd1', 'choose_page', null, null, null);
  const p = (ref, place, kind, state, detail) => q(`insert into core.meta_posts (product_key, tenant_id, ref, fingerprint, place, kind, state, detail, page_id, app_id, fb_user_id) values ('restful','t1',$1,'x',$2,$3,$4,$5,'111','1234567890123456','t1')`, [ref, place, kind, state, detail]);
  await p('ok-1', 'facebook', 'post', 'posted', null); await p('0f2c9f3e-6f0f-4a53-9b0c-3f0a5b8f2f11', 'instagram', 'reel', 'refused', 'Instagram couldn\'t use this photo or video. Photos must be JPEG, and videos must follow Instagram\'s limits. Nothing was posted.');
  await p('b-2', 'facebook', 'post', 'unknown', 'Meta took too long to answer. It may or may not have been posted. Look at the Page before sending it again as a new post.');
}
const own = { [`${ENV.metaAppId}_RESTFUL`]: '1234567890123456', [`${ENV.metaAppSecret}_RESTFUL`]: 'probe-secret', [`${ENV.metaAppId}_TATAMIWAY`]: '1234567890123456', [`${ENV.metaAppSecret}_TATAMIWAY`]: 'probe-secret', [ENV.metaSealKey]: seal.toString('hex'), [`${ENV.metaPrefix}RESTFUL`]: randomBytes(24).toString('hex') };

for (const [width, height, label] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addCookies([{ name, value, url: base }]);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (x) => errors.push(`pageerror: ${x.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const text = () => page.textContent('main');
  const open = async () => { await page.goto(`${base}/meta`); await page.waitForSelector('#setup-title'); };
  const shot = async (n) => { if (shots) await page.screenshot({ path: join(shots, `meta-${n}-${label}.png`), fullPage: true }); };
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  for (const k of Object.keys(own)) delete process.env[k];
  await q('truncate core.meta_connections, core.meta_posts'); await open();
  let t = await text();
  check(/No tenant has connected Facebook yet/.test(t) && /Not set up/.test(t) && t.includes(`${ENV.metaAppId}_RESTFUL`), `${label}: with nothing set, it says what is missing by name`);
  check(!/OwnHealth/.test(t), `${label}: OwnHealth isn't offered`); check(await fits(), `${label}: the empty page fits`); await shot('empty');

  Object.assign(process.env, own); await seed(); await open(); t = await text();
  check(/Connected/.test(t) && /Reconnect needed/.test(t) && /Page not chosen/.test(t), `${label}: each state has its own words`);
  check(/Couldn't tell/.test(t) && /Refused by Meta/.test(t) && !/ok-1/.test(t), `${label}: only posts that need a look are listed`);
  check(t.includes(`${base}/meta/callback`) && /Ready/.test(t), `${label}: the addresses for Meta are there, and a platform with everything set is Ready`);
  check(await fits(), `${label}: the full page fits`); await shot('full');
  if (shots && label === 'desktop') { await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); await shot('light'); }
  await page.click('button[aria-label="Disconnect Harbor Street Kitchen"]'); await page.waitForSelector('dialog'); await page.click('dialog >> text=Cancel');
  check((await q('select 1 from core.meta_connections')).length === 3, `${label}: Cancel changes nothing`);
  await page.click('button[aria-label="Disconnect Harbor Street Kitchen"]'); await page.waitForSelector('dialog'); await page.click('dialog >> button.primary');
  await page.waitForSelector('button[aria-label="Disconnect Harbor Street Kitchen"]', { state: 'detached' });
  check((await q('select 1 from core.meta_connections')).length === 2 && fb.revoked.includes('t1'), `${label}: Disconnect removes it here and at Meta`);
  check(errors.length === 0, `${label}: no errors ${errors.join(' | ')}`);
  await page.route('**/api/meta', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'STORE_UNAVAILABLE', message: "SimplexCore couldn't read its database." }) }));
  await page.goto(`${base}/meta`); await page.waitForSelector('.notice.bad');
  check(!/No tenant has connected/.test(await text()), `${label}: a failed read is not "nobody connected"`);
  await ctx.close();
}
await browser.close(); server.close(); await fb.close(); await closePools();
console.log(failures.length ? `\n${failures.length} failed` : '\nall checks passed');
process.exit(failures.length ? 1 : 0);
