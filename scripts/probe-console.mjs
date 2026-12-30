// Drives the whole console (D42) in Chromium: every page as panels and as a list, tenants' logos, domains under their
// tenants, the tenant drawer and the Overview, at 1280 and 390 wide in both themes, with page errors and console errors
// captured. Invented businesses, on a fresh database on the dev Postgres (npm run db:dev). Fails on any problem.
//   node scripts/probe-console.mjs [--shots <dir>]
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import sharp from 'sharp';

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const ADMIN = process.env.TEST_PG_ADMIN_URL || 'postgres://postgres@localhost:54329/postgres';
const db = new URL(ADMIN); db.pathname = '/sxc_probe_console';
const admin = new pg.Client({ connectionString: ADMIN });
await admin.connect();
await admin.query('drop database if exists sxc_probe_console with (force)');
await admin.query('create database sxc_probe_console');
await admin.end();
const { ENV } = await import('../lib/env.js');
process.env[ENV.databaseUrl] = db.toString();
process.env[ENV.totpKey] = randomBytes(32).toString('hex');

const { migrate } = await import('./migrate.js');
const { corePool, closePools } = await import('../lib/db.js');
const { createApp } = await import('../app.js');
const { hashPassword } = await import('../lib/auth/password.js');
const { codeAt, stepOf } = await import('../lib/auth/totp.js');
const { saveScan } = await import('../lib/presence-store.js');
const { logoTile, refreshLogos } = await import('../lib/tenant-logos.js');
const { PROFILES } = await import('../lib/logic/presence/profiles.js');
const { readSiteSignals } = await import('../lib/logic/presence/site.js');
const { corpus, toCoreFacts } = await import('../test/helpers/presence-corpus.js');
const { addDays } = await import('../lib/logic/telemetry/rows.js');
const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`${ok ? 'ok    ' : 'FAIL  '}${what}`); };

await migrate({ log: () => {} });
const op = (await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3) returning id', ['probe@example.com', 'Probe', await hashPassword('a long probe password')]))[0].id;

/* ---- invented tenants, their addresses and their logos ---- */
const T = [['restful', 'harbor', 'Harbor Street Kitchen', 'live', '#1f4e79', 'HARBOR'], ['restful', 'noodle', 'Corner Noodle Bar', 'live', '#b3361b', 'NB'], ['restful', 'long', 'The Very Long Name of a Quiet Country Restaurant and Inn', 'draft', null], ['restful', 'grill', 'Silent Grill', 'suspended', '#ffffff', 'grill'],
  ['tatamiway', 'river', 'Riverside Karate', 'live', '#0b6e4f', 'RK'], ['tatamiway', 'north', 'Northside Judo Club', 'trial', null], ['morphsight', 'gecko', 'Golden Gecko Morphs', 'active', '#8a6d1f', 'GG'], ['morphsight', 'scale', 'Scale & Tail', 'active', null]];
for (const [i, [p, id, name, status]] of T.entries()) await q('insert into core.tenants (product_key, tenant_id, name, slug, status, plan, created_at) values ($1,$2,$3,$2,$4,$5, now() - make_interval(days => $6))', [p, id, name, status, i % 2 ? 'Starter' : 'Pro', i * 9]);
const D = [['restful', 'harborstreet.example', 'harbor', true, 'active'], ['restful', 'www.harborstreet.example', 'harbor', false, 'active'], ['restful', 'harbor.restful.example', 'harbor', false, 'active'], ['restful', 'noodlebar.example', 'noodle', true, 'active'], ['restful', 'a-very-long-address-for-a-quiet-country-restaurant.example', 'long', true, 'pending_dns'],
  ['restful', 'silentgrill.example', 'grill', true, 'active'], ['tatamiway', 'riversidekarate.example', 'river', true, 'active'], ['tatamiway', 'karate-events.example', 'river', false, 'failed'], ['tatamiway', 'northjudo.example', 'north', true, 'active'], ['morphsight', 'goldengecko.example', 'gecko', true, 'active'], ['morphsight', 'left-over.example', null, false, 'pending_tls']];
for (const [p, host, t, prim, state] of D) await q(`insert into core.domains (product_key, host, tenant_id, is_primary, state, verified_at, last_check_at, last_check_error, first_seen_at) values ($1,$2,$3,$4,$5, case when $5 = 'active' then now() - interval '20 days' end, now() - interval '1 hour', case when $5 = 'failed' then 'the certificate has expired' end, now() - interval '20 days')`, [p, host, t, prim, state]);
const logo = (color, word) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="${word.length > 3 ? 120 : 400}"><text x="200" y="${word.length > 3 ? 90 : 270}" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="${word.length > 3 ? 88 : 220}" fill="${color}">${word}</text></svg>`)).png().toBuffer();
const art = Object.fromEntries(await Promise.all(T.filter((t) => t[4]).map(async ([, id, , , c, w]) => [D.find((d) => d[2] === id && d[3])[1], await logoTile(await logo(c, w))])));
await refreshLogos({ find: async ({ host }) => (art[host] ? { state: 'ok', png: art[host], why: null } : { state: 'none', png: null, why: 'the home page names no logo or icon' }), marks: async () => new Set() });
for (const p of ['restful', 'tatamiway', 'morphsight', 'ownhealth']) {
  await q(`insert into core.product_status (product_key, state, since, last_checked_at, last_latency_ms) values ($1, 'up', now() - interval '3 days', now(), 84) on conflict (product_key) do update set state = 'up'`, [p]);
  await q(`insert into core.health_checks (product_key, checked_at, ok, http_status, latency_ms) select $1, now() - make_interval(mins => g), g <> 17, 200, 90 from generate_series(1, 70) g`, [p]);
  for (const c of p === 'ownhealth' ? ['activity'] : p === 'morphsight' ? ['directory'] : ['directory', 'activity']) await q(`insert into core.collector_runs (product_key, collector, state, last_ok_at, last_attempt_at) values ($1,$2,'ok',now(),now()) on conflict (product_key, collector) do update set state = 'ok', last_ok_at = now()`, [p, c]);
  if (p !== 'morphsight') await q(`insert into core.activity_daily (product_key, day, users_total, active_1d, active_7d, active_30d, new_30d, taken_at) select $1, current_date - g, 200 - g, 12, 60 + (g * 7) % 23, 120, 14, now() from generate_series(0, 29) g`, [p]);
}
const last = addDays(new Date().toISOString().slice(0, 10), -1);
for (let i = 40; i >= 0; i--) for (const t of ['harbor', 'noodle']) {
  await q(`insert into core.telemetry_daily select * from jsonb_populate_recordset(null::core.telemetry_daily, $1::jsonb)`, [JSON.stringify([{ product_key: 'restful', tenant_id: t, surface: 'site', day: addDays(last, -i), event: 'visit', page: 'home', action: '', item: '', source: 'google', device: 'phone', role: '', n: 8 + ((i * 5) % 9), units: 0 }])]);
  await q('insert into core.telemetry_days values ($1,$2,$3,$4,$5)', ['restful', t, addDays(last, -i), '{}', new Date()]);
}
const R = PROFILES.restaurant; const pick = corpus().find(({ facts }) => facts.website.state === 'read' && facts.google.state === 'read');
const scan = (name) => saveScan({ profile: R, facts: toCoreFacts(pick.facts, readSiteSignals(pick.page.html, pick.page.url, R, pick.page.headers)), name, website: `https://${name.toLowerCase().replace(/\W+/g, '')}.example`, placeId: null, industry: { source: 'operator', why: null, confidence: null } }, { operatorId: op });
await scan('Harbor Street Kitchen'); await scan('Harbor Street Kitchen'); const linked = await scan('Harbor Street Kitchen'); await scan('Prospect Pizza');
await q('insert into core.company_links (product_key, tenant_id, company_id, linked_by) values ($1,$2,$3,$4)', ['restful', 'harbor', linked.scan.company_id, op]);
await q(`insert into core.audit_log (operator_id, action, target, detail) select $1, 'product.update', 'restful', '{"from":{"enabled":true},"to":{"enabled":false}}'::jsonb from generate_series(1, 20)`, [op]);

const server = createApp().listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
const post = (path, body, c) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
const login = await post('/api/auth/login', { email: 'probe@example.com', password: 'a long probe password' });
let cookie = login.headers.get('set-cookie').split(';')[0];
const coded = await post('/api/auth/code', { code: codeAt((await login.json()).secret, stepOf(new Date())) }, cookie);
cookie = (coded.headers.get('set-cookie') || cookie).split(';')[0];
const [name, value] = cookie.split('=');

// The pages with a switch, what must be on screen before looking, and the meta answer (its tables need no Meta to be read).
const PAGES = [['overview', '/', '.stats'], ['tenants', '/tenants', '.ident'], ['domains', '/domains', '.ident'], ['presence', '/presence', '.ident'], ['traffic', '/traffic', '.ident'], ['meta', '/meta', '#conn-title'], ['google', '/google', '#conn-title'], ['activity', '/activity', '.ident'], ['products', '/products', '.ident']];
const metaAnswer = (m) => ({ ...m, connections: [{ product_key: 'restful', product_name: 'Restful', tenant_id: 'harbor', tenant_name: 'Harbor Street Kitchen', state: 'connected', page_name: 'Harbor Street', ig_username: 'harborstreet', posted_30d: 9, connected_at: new Date() }, { product_key: 'restful', product_name: 'Restful', tenant_id: 'noodle', tenant_name: 'Corner Noodle Bar', state: 'reconnect', problem: 'The password changed on Facebook.', page_name: 'Noodle', ig_username: null, posted_30d: 0, connected_at: new Date() }],
  posts: [{ product_key: 'restful', product_name: 'Restful', tenant_id: 'noodle', tenant_name: 'Corner Noodle Bar', place: 'facebook', kind: 'post', ref: 'post-41', state: 'reconnect', detail: 'Facebook asked for a new sign-in.', updated_at: new Date() }] });
const googleAnswer = (g) => ({ ...g, connections: metaAnswer({}).connections.map((c) => ({ ...c, title: c.tenant_name, address: '1 Dock Street, Harborview', verified: true, problem: c.problem && 'Google no longer accepts this connection.' })), posts: metaAnswer({}).posts.map((p) => ({ ...p, kind: 'update', detail: 'Google no longer accepts this connection.' })) });
let playwright;
try { playwright = createRequire(import.meta.url)('playwright'); } catch { playwright = await import('playwright'); }
const browser = await playwright.chromium.launch();

async function drive(width, height, label, theme) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  await ctx.addCookies([{ name, value, url: base }]);
  await ctx.addInitScript((t) => localStorage.setItem('sxc-theme', t), theme);
  const page = await ctx.newPage(); const errors = []; const at = `${label} ${theme}`;
  page.on('pageerror', (x) => errors.push(`pageerror: ${x.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.route('**/api/meta', async (r) => { const a = await r.fetch(); await r.fulfill({ json: metaAnswer(await a.json()) }); });
  await page.route('**/api/google', async (r) => { const a = await r.fetch(); await r.fulfill({ json: googleAnswer(await a.json()) }); });
  const shot = async (n) => { if (shots) await page.screenshot({ path: join(shots, `${n}-${label}-${theme}.png`), fullPage: true }); };
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  // Every logo is a picture that loaded or a set of initials; a broken picture is neither.
  const logos = () => page.evaluate(async () => { const all = [...document.querySelectorAll('main .logo')]; for (const i of all) if (i.tagName === 'IMG') { i.loading = 'eager'; await i.decode().catch(() => {}); } return { all: all.length, broken: all.filter((i) => i.tagName === 'IMG' && !i.naturalWidth).length, pictures: all.filter((i) => i.tagName === 'IMG').length }; });

  for (const [key, path, ready] of PAGES) {
    await page.goto(`${base}${path}`); await page.waitForSelector(ready);
    check(await page.locator('.seg').count() === 1, `${at}: ${key} has the List and Panels switch`);
    for (const as of ['list', 'panels']) {
      await page.click(`[data-view-as="${as}"]`);
      const cards = await page.locator('main .grid > .card').count(), rows = await page.locator('main tbody tr').count();
      check(as === 'panels' ? cards > 0 : cards === 0 && rows > 0, `${at}: ${key} as ${as} (${cards} panels, ${rows} rows)`);
      check(await fits(), `${at}: ${key} as ${as} fits the screen`);
      const l = await logos(); check(l.pictures > 0 && l.broken === 0, `${at}: ${key} as ${as} shows logos (${l.pictures} pictures of ${l.all}, ${l.broken} broken)`);
      await shot(`${key}-${as}`);
    }
    await page.reload(); await page.waitForSelector(ready);
    check(await page.getAttribute('[data-view-as="panels"]', 'aria-pressed') === 'true', `${at}: ${key} remembers the choice`);
  }

  // Domains sit under their tenant, and none is lost.
  await page.goto(`${base}/domains`); await page.waitForSelector('.ident'); await page.click('[data-view-as="list"]');
  const harbor = page.locator('tbody', { has: page.locator('text=Harbor Street Kitchen') });
  check(await harbor.locator('.site-link').count() === 3, `${at}: a tenant's three addresses are together`);
  check(await page.locator('main .site-link').count() === D.length, `${at}: every domain is shown once`);
  check(/No tenant/.test(await page.locator('tbody').last().textContent()), `${at}: a domain with no tenant is said so`);
  await page.goto(`${base}/domains?attention=1`); await page.waitForSelector('.ident');
  check(await page.locator('main .site-link').count() === 3, `${at}: Needs attention shows only those`);

  // A tenant opens in a drawer; Esc and Back close it, and its address can be shared.
  await page.goto(`${base}/tenants`); await page.waitForSelector('.card'); await page.click('.card a:text("Harbor Street Kitchen")'); await page.waitForSelector('.drawer-part');
  const d = await page.textContent('.drawer');
  check(/harborstreet\.example/.test(d) && /Open the report/.test(d) && /Not connected\./.test(d), `${at}: the drawer has its domains, score and connection`);
  check(await fits(), `${at}: the drawer fits`);
  if (label === 'phone') check(await page.locator('.drawer-back').isVisible() && !(await page.locator('.drawer-x').isVisible()), `${at}: the drawer has a Back button`);
  if (shots) await page.screenshot({ path: join(shots, `tenant-${label}-${theme}.png`) });
  await page.keyboard.press('Escape'); await page.waitForFunction(() => !location.search.includes('open='));
  check(await page.locator('.drawer').count() === 0 && await page.evaluate(() => document.activeElement.textContent) === 'Harbor Street Kitchen', `${at}: Esc closes it and focus goes back`);
  await page.click('.card a:text("Harbor Street Kitchen")'); await page.waitForSelector('.drawer-part'); await page.goBack();
  await page.waitForFunction(() => !document.querySelector('.drawer'));
  check(page.url() === `${base}/tenants`, `${at}: Back closes the drawer, not the page`);
  await page.goto(`${base}/tenants?open=tatamiway/river`); await page.waitForSelector('.drawer-part');
  check(/Riverside Karate/.test(await page.textContent('.drawer')), `${at}: a tenant's address opens it`);

  // The account area: one button, a list that opens from it, the same on a phone and beside the folded rail.
  const openSide = async () => { if (label === 'phone') { await page.click('.menu-btn'); await page.waitForTimeout(250); } };
  const inView = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); const top = document.elementFromPoint(r.right - 12, r.top + 20); return r.width >= 200 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && !!top && !!top.closest(s); }, sel);
  const focused = () => page.evaluate(() => document.activeElement.textContent.trim());
  await page.goto(`${base}/tenants`); await page.waitForSelector('.card'); await openSide();
  check(await page.locator('.side-foot button:visible').count() === 1 && /Probe/.test(await page.textContent('.acct-btn')), `${at}: the sidebar's foot is one account button with the name`);
  await page.click('.acct-btn');
  check((await page.locator('.acct-item .acct-label').allTextContents()).join() === 'Theme,Change password,Sign-in settings,Sign out', `${at}: the account list`);
  check(await inView('.acct-pop'), `${at}: the account list is whole and on top`);
  if (shots) await page.screenshot({ path: join(shots, `account-${label}-${theme}.png`) });
  check((await focused()).startsWith('Theme'), `${at}: opening it puts the focus on the first entry`);
  await page.keyboard.press('ArrowUp'); check(await focused() === 'Sign out', `${at}: the arrow keys go round`);
  await page.click('.acct-item:has-text("Theme")');
  check(await page.getAttribute('html', 'data-theme') !== theme && (await page.textContent('.acct-value')).toLowerCase() !== theme && await page.locator('.acct-pop').isVisible(), `${at}: Theme switches and says which`);
  await page.click('.acct-item:has-text("Theme")');
  await page.keyboard.press('Escape');
  check(await page.locator('.acct-pop').isHidden() && await page.evaluate(() => document.activeElement.className) === 'acct-btn' && (label !== 'phone' || await page.locator('.side.open').count() === 1), `${at}: Esc closes only the list and focus goes back`);
  await page.click('.acct-btn'); await page.click('.nav-group >> nth=0');
  check(await page.locator('.acct-pop').isHidden(), `${at}: a press elsewhere closes it`);
  await page.goto(`${base}/tenants`); await page.waitForSelector('.card'); await openSide(); await page.click('.acct-btn'); await page.click('.acct-item:has-text("Change password")');
  check(await page.locator('dialog[open]').isVisible() && await page.locator('.acct-pop').isHidden(), `${at}: Change password opens its window and the list closes`);
  await page.keyboard.press('Escape');
  if (label === 'desktop') {
    await page.click('.side-fold'); await page.click('.acct-btn'); check(await inView('.acct-pop'), `${at}: the list opens at full width beside the rail`);
    if (shots) await page.screenshot({ path: join(shots, `account-rail-${theme}.png`) });
    await page.keyboard.press('Escape'); await page.click('.side-fold');
  }

  // Editing a platform asks before it throws away what was typed.
  await page.goto(`${base}/products`); await page.waitForSelector('.card'); await page.click('[aria-label="Edit Restful"]');
  await page.fill('.drawer input[type="url"] >> nth=0', 'https://changed.example/healthz'); await page.keyboard.press('Escape');
  await page.waitForSelector('dialog[open]'); check(/Leave without saving/.test(await page.textContent('dialog')), `${at}: unsaved edits ask first`);
  check(/enabled: yes → no/.test(await page.textContent('main')), `${at}: the change log reads as words`);
  check(errors.length === 0, `${at}: no errors on any page ${errors.join(' | ')}`);

  // A read that fails says so; it is never "no domains".
  await page.route('**/api/domains*', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'STORE_UNAVAILABLE', message: "SimplexCore couldn't read its database." }) }));
  await page.goto(`${base}/domains`); await page.waitForSelector('main .notice.bad');
  check(!/there are no domains/.test(await page.textContent('main')), `${at}: a failed read is not "no domains"`);
  await ctx.close();
}
await Promise.all([[1280, 900, 'desktop'], [390, 844, 'phone']].flatMap((v) => ['dark', 'light'].map((t) => drive(...v, t).catch((e) => check(false, `${v[2]} ${t}: stopped: ${e.message.split('\n')[0]}`)))));
await browser.close(); server.close(); await closePools();
console.log(failures.length ? `\n${failures.length} failed:\n${failures.join('\n')}` : '\nall checks passed');
process.exit(failures.length ? 1 : 0);
