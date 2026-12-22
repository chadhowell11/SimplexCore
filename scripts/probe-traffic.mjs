// Drives telemetry (D27) in Chromium: first a stand-in platform's public page running the real browser.js and package
// (arrive, reload, Back, move around, open a dish, block with Global Privacy Control), then the console's Traffic page
// and Results beside a Presence scan at 1280 and 390 wide, with page errors and console errors captured. Invented
// businesses, on a fresh database on the dev Postgres (npm run db:dev). Fails on any problem.
//   node scripts/probe-traffic.mjs [--shots <dir>]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const ADMIN = process.env.TEST_PG_ADMIN_URL || 'postgres://postgres@localhost:54329/postgres';
const db = new URL(ADMIN); db.pathname = '/sxc_probe_traffic';
const admin = new pg.Client({ connectionString: ADMIN });
await admin.connect();
await admin.query('drop database if exists sxc_probe_traffic with (force)');
await admin.query('create database sxc_probe_traffic');
await admin.end();
const { ENV } = await import('../lib/env.js');
const KEY = randomBytes(24).toString('hex');
process.env[ENV.databaseUrl] = db.toString();
process.env[ENV.totpKey] = randomBytes(32).toString('hex');
process.env[`${ENV.trafficPrefix}RESTFUL`] = KEY;

const { migrate } = await import('./migrate.js');
const { corePool, closePools } = await import('../lib/db.js');
const { createApp } = await import('../app.js');
const { hashPassword } = await import('../lib/auth/password.js');
const { codeAt, stepOf } = await import('../lib/auth/totp.js');
const { saveScan } = await import('../lib/presence-store.js');
const { PROFILES } = await import('../lib/logic/presence/profiles.js');
const { readSiteSignals } = await import('../lib/logic/presence/site.js');
const { corpus, toCoreFacts } = await import('../test/helpers/presence-corpus.js');
const { addDays } = await import('../lib/logic/telemetry/rows.js');
const { createTelemetry } = await import('../packages/telemetry/index.js');
const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`${ok ? 'ok    ' : 'FAIL  '}${what}`); };

await migrate({ log: () => {} });
const op = (await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3) returning id', ['probe@example.com', 'Probe', await hashPassword('a long probe password')]))[0].id;
const server = createApp().listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
let playwright;
try { playwright = createRequire(import.meta.url)('playwright'); } catch { playwright = await import('playwright'); }
const browser = await playwright.chromium.launch();
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36';

/* ---- a stand-in platform's public pages, in a real browser ---- */
const visitor = { id: 'live-bistro', timeZone: 'UTC', hosts: ['127.0.0.1'] };
const tele = createTelemetry({ url: base, product: 'restful', key: KEY, timers: false, itemAllowed: (_t, i) => i === 'soup', names: { pages: ['home', 'menu'], outcomes: ['order_placed'], taps: ['call_tap'] } });
const e = tele.handler({ tenantOf: () => visitor });
const lib = readFileSync(new URL('../packages/telemetry/browser.js', import.meta.url));
const html = (page, more) => `<!doctype html><title>${page}</title><link rel="icon" href="data:,"><script src="/js/telemetry.js" type="module" data-page="${page}"></script>${more}`;
const site = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/e') return e(req, res);
  if (path === '/js/telemetry.js') { res.setHeader('content-type', 'text/javascript'); return res.end(lib); }
  res.setHeader('content-type', 'text/html');
  return res.end(path === '/menu' ? html('menu', '<button id="dish">Soup</button><script type="module">import { itemView } from "/js/telemetry.js"; document.getElementById("dish").onclick = () => itemView("soup");</script>') : html('home', '<a href="/menu">Menu</a>'));
}).listen(0);
await new Promise((r) => site.once('listening', r));
const home = `http://127.0.0.1:${site.address().port}`;
const counts = async () => { await new Promise((r) => setTimeout(r, 300)); await tele.flush(); return Object.fromEntries((await q(`select event, sum(n)::int as n from core.telemetry_daily where tenant_id = 'live-bistro' group by 1`)).map((r) => [r.event, r.n])); };
{
  const ctx = await browser.newContext({ userAgent: UA }); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (x) => errors.push(x.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${home}/?utm_source=newsletter`); await page.waitForTimeout(200);
  let c = await counts();
  check(c.visit === 1 && c.page_view === 1, `arriving is one visit (${JSON.stringify(c)})`);
  await page.reload(); await page.waitForTimeout(200);
  await page.click('a'); await page.waitForURL('**/menu'); await page.waitForTimeout(200);
  await page.goBack(); await page.waitForTimeout(200);
  c = await counts();
  check(c.visit === 1, `a reload, the next page and Back add no visits (${JSON.stringify(c)})`);
  check(c.page_view >= 3, 'control: those pages were opened and counted');
  // A "Powered by" link: the campaign is what's counted; the tenant in its utm_source goes nowhere.
  await page.goto('about:blank'); await page.goto(`${home}/?utm_source=planted-tenant&utm_campaign=powered_by`);
  c = await counts();
  const [pb] = await q(`select coalesce(sum(n), 0)::int as n from core.telemetry_daily where event = 'visit' and source = 'powered_by'`);
  check(c.visit === 2 && pb.n === 1, `a "Powered by" link counts as one (${JSON.stringify(c)}, ${pb.n})`);
  await page.goto(`${home}/menu`); await page.click('#dish');
  c = await counts();
  check(c.item_view === 1, 'opening a dish is one look');
  check((await ctx.cookies()).length === 0 && await page.evaluate(() => localStorage.length + sessionStorage.length) === 0, 'no cookie and nothing stored on the device');
  check(errors.length === 0, `the public page has no errors ${errors.join(' | ')}`);
  const before = await counts();
  const priv = await browser.newContext({ userAgent: UA, extraHTTPHeaders: { 'Sec-GPC': '1' } }); const p2 = await priv.newPage();
  await p2.goto(home); await p2.waitForTimeout(200);
  check(JSON.stringify(await counts()) === JSON.stringify(before), 'Global Privacy Control: nothing is counted');
  await ctx.close(); await priv.close();
}
{
  // The public page with SimplexCore out of reach: the page and its /e answer as usual.
  const cut = createTelemetry({ url: 'http://127.0.0.1:9', product: 'restful', key: KEY, timers: false, log: () => {}, names: { pages: ['home'] } });
  await cut.accept({ body: { v: 1, e: 'page_view', p: 'home', n: true }, headers: { 'user-agent': UA }, address: 'a', tenant: visitor });
  await cut.flush();
  check(cut.stats().waiting === 1, 'SimplexCore out of reach: the counts wait and nothing throws');
}

/* ---- the console, over 70 days of invented counts ---- */
const today = new Date().toISOString().slice(0, 10); const last = addDays(today, -1);
await q(`insert into core.tenants (product_key, tenant_id, name) values ('restful','t-harbor','Harbor Street Kitchen'), ('restful','t-new','Corner Noodle Bar'), ('restful','t-quiet','The Long Name of a Quiet Country Restaurant'), ('restful','t-silent','Silent Grill')`);
const rows = [], closes = [];
const push = (tenant, day, o) => rows.push({ product_key: 'restful', tenant_id: tenant, surface: 'site', day, event: 'visit', page: '', action: '', item: '', source: '', device: '', role: '', n: 1, units: 0, ...o });
const DISHES = [['d1', 'Seared scallops', 6, 1], ['d2', 'House chowder', 3, 2], ['d3', 'Fries', 1, 6], ['d4', 'Lobster roll', 5, 3], ['d5', 'Oysters', 4, 2], ['d6', 'Bread basket', 0, 3]];
for (let i = 70; i >= 0; i--) {
  const day = addDays(last, -i); const lift = i < 28 ? 1.5 : 1; const wk = 1 + ((i * 7) % 5) / 6;
  const v = (k) => Math.max(1, Math.round(k * lift * wk));
  if (i !== 40) {
    for (const [s, k] of [['google', 14], ['direct', 7], ['facebook', 4], ['email', 2], ['qr', 1]]) push('t-harbor', day, { page: 'home', source: s, device: 'phone', n: v(k) });
    push('t-harbor', day, { page: 'home', source: 'google', device: 'computer', n: v(5) });
    for (const [p, k] of [['menu', 30], ['home', 24], ['dish', 12], ['wine_club', 2]]) push('t-harbor', day, { event: 'page_view', page: p, device: 'phone', n: v(k) });
    push('t-harbor', day, { event: 'action', action: 'order_placed', n: i < 28 ? 3 : 1 }); push('t-harbor', day, { event: 'action', action: 'request_sent', n: 1 }); push('t-harbor', day, { event: 'action', page: 'home', action: 'call_tap', n: 1 });
    for (const [d, , a, b] of DISHES) { if (a) push('t-harbor', day, { event: 'item_view', page: 'dish', item: d, n: a }); push('t-harbor', day, { event: 'item_ordered', item: d, n: b, units: b + 1 }); }
    closes.push(['t-harbor', day, i === 3 ? { order_placed: 4 } : { order_placed: i < 28 ? 3 : 1 }, new Date()]);
  }
  closes.push(['t-quiet', day, {}, new Date()]); if (i % 3 === 0) push('t-quiet', day, { source: 'direct', device: 'phone', n: 1 });
  if (i <= 5) { push('t-new', day, { source: 'google', device: 'phone', n: 3 }); closes.push(['t-new', day, {}, new Date()]); }
  if (i > 6) { push('t-silent', day, { source: 'google', device: 'phone', n: 9 }); closes.push(['t-silent', day, {}, new Date(Date.now() - 6 * 86_400_000)]); }
  for (const [p, r, n] of [['menus', 'owner', 2], ['menus', 'manager', 3], ['orders', 'staff', 9], ['orders', 'manager', 4], ['specials', 'manager', 1]]) rows.push({ product_key: 'restful', tenant_id: 't-harbor', surface: 'admin', day, event: 'page_view', page: p, action: '', item: '', source: '', device: '', role: r, n, units: 0 });
  rows.push({ product_key: 'restful', tenant_id: 't-harbor', surface: 'admin', day, event: 'action', page: '', action: 'menu_saved', item: '', source: '', device: '', role: 'owner', n: 1, units: 0 });
}
await q('insert into core.telemetry_daily select * from jsonb_populate_recordset(null::core.telemetry_daily, $1::jsonb)', [JSON.stringify(rows)]);
for (const [t, d, totals, at] of closes) await q('insert into core.telemetry_days values ($1,$2,$3,$4,$5)', ['restful', t, d, JSON.stringify(totals), at]);
for (const [id, name] of DISHES) await q('insert into core.telemetry_items (product_key, tenant_id, item, name, unorderable_on) values ($1,$2,$3,$4,$5)', ['restful', 't-harbor', id, name, id === 'd5' ? last : null]);
const R = PROFILES.restaurant; const pick = corpus().find(({ facts }) => facts.website.state === 'read' && facts.google.state === 'read');
const scan = (name) => saveScan({ profile: R, facts: toCoreFacts(pick.facts, readSiteSignals(pick.page.html, pick.page.url, R, pick.page.headers)), name, website: `https://${name.toLowerCase().replace(/\W+/g, '')}.example`, placeId: null, industry: { source: 'operator', why: null, confidence: null } }, { operatorId: op });
const linked = await scan('Harbor Street Kitchen'), quiet = await scan('Quiet Country'), untracked = await scan('Untracked Cafe'), prospect = await scan('Prospect Pizza');
for (const [s, t] of [[linked, 't-harbor'], [quiet, 't-quiet'], [untracked, 't-none']]) await q('insert into core.company_links (product_key, tenant_id, company_id, linked_by) values ($1,$2,$3,$4)', ['restful', t, s.scan.company_id, op]);

const post = (path, body, c) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) });
const login = await post('/api/auth/login', { email: 'probe@example.com', password: 'a long probe password' });
let cookie = login.headers.get('set-cookie').split(';')[0];
const coded = await post('/api/auth/code', { code: codeAt((await login.json()).secret, stepOf(new Date())) }, cookie);
cookie = (coded.headers.get('set-cookie') || cookie).split(';')[0];
const [name, value] = cookie.split('=');

for (const [width, height, label] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addCookies([{ name, value, url: base }]);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (x) => errors.push(`pageerror: ${x.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const shot = async (n) => { if (shots) await page.screenshot({ path: join(shots, `${n}-${label}.png`), fullPage: true }); };
  const text = () => page.textContent('main');
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  await page.goto(`${base}/activity`); await page.waitForSelector('.card');
  check(errors.length === 0, `${label} (control): the Activity page loads with no errors ${errors.join(' | ')}`);

  await page.goto(`${base}/traffic`); await page.waitForSelector('tbody tr');
  let t = await text();
  check(await page.locator('tbody tr').count() === 5, `${label}: every counted website has a line`);
  check(/Gone quiet/.test(t) && /Just started/.test(t) && /Too few visits for a rate/.test(t), `${label}: quiet, new and too-few are told apart`);
  check(await wide(), `${label}: Websites fits the screen`); await shot('websites');

  await page.click('a:text("Harbor Street Kitchen")'); await page.waitForSelector('.day-bars');
  t = await text();
  check(/Looked at, rarely ordered/.test(t) && /Ordered without a look/.test(t) && /Couldn't be ordered online/.test(t), `${label}: dishes are in their groups`);
  check(/counts and the platform's own totals differ/.test(t), `${label}: a difference with the platform's totals is shown`);
  check(/wine_club \(unlabelled\)/.test(t), `${label}: a page type we have no name for is kept`);
  check(!/%/.test(await page.locator('section[aria-labelledby="items-title"]').textContent()), `${label}: no conversion rate for dishes`);
  check(await wide(), `${label}: one website fits the screen`); await shot('one-website');

  await page.goto(`${base}/traffic`); await page.waitForSelector('tbody tr'); await page.click('[data-view="admin"]');
  await page.waitForSelector('text=Nobody opened');
  check(/manager/.test(await text()), `${label}: admin use splits by role`); check(await wide(), `${label}: Admin use fits the screen`); await shot('admin-use');

  await page.goto(`${base}/presence?scan=${linked.scan.id}`); await page.waitForSelector('#results .kv');
  check(/never counted in it/.test(await page.textContent('#results')), `${label}: Results says it isn't part of the score`); check(await wide(), `${label}: the scan page fits the screen`); await shot('results');
  await page.goto(`${base}/presence?scan=${quiet.scan.id}`); await page.waitForSelector('#results .notice');
  check(/Start here/.test(await page.textContent('#results')), `${label}: few visits says where to start`);
  await page.goto(`${base}/presence?scan=${untracked.scan.id}`); await page.waitForSelector('#results');
  t = await page.textContent('#results');
  check(/Not measured yet/.test(t) && !/Visits0/.test(t), `${label}: an untracked tenant is "not measured yet", never zero`);
  await page.goto(`${base}/presence?scan=${prospect.scan.id}`); await page.waitForSelector('.score-head');
  check(await page.locator('#results').count() === 0, `${label}: a prospect has no Results`);
  check(errors.length === 0, `${label}: no errors on any page ${errors.join(' | ')}`);

  // A read that fails says so; it is never an empty list.
  await page.route('**/api/traffic?*', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'STORE_UNAVAILABLE', message: "SimplexCore couldn't read its database." }) }));
  await page.goto(`${base}/traffic`); await page.waitForSelector('.notice.bad');
  check(!/No website is being counted/.test(await text()), `${label}: a failed read is not "nothing counted"`);
  if (shots && label === 'desktop') { await page.unroute('**/api/traffic?*'); await page.evaluate(() => localStorage.setItem('sxc-theme', 'light')); await page.goto(`${base}/traffic?product=restful&tenant=t-harbor`); await page.waitForSelector('.day-bars'); await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); await shot('light'); }
  await ctx.close();
}
await browser.close(); site.close(); server.close(); await closePools();
console.log(failures.length ? `\n${failures.length} failed` : '\nall checks passed');
process.exit(failures.length ? 1 : 0);
