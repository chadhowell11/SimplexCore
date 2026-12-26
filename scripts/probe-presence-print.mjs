// Drives the printed Presence reports (D24) in Chromium at 1280 and 390 wide, with page errors and console errors
// captured, against a fresh database on the dev Postgres (npm run db:dev) seeded with invented businesses. The scan
// page is the control (the healthy console page the reports open from). Fails on any problem.
//   node scripts/probe-presence-print.mjs [--shots <dir>]      screenshots and a printed PDF of each report in <dir>
// Needs Playwright (preinstalled in the cloud sandbox; locally: npm i -g playwright && npx playwright install chromium).
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const ADMIN = process.env.TEST_PG_ADMIN_URL || 'postgres://postgres@localhost:54329/postgres';
const db = new URL(ADMIN); db.pathname = '/sxc_probe_print';
const admin = new pg.Client({ connectionString: ADMIN });
await admin.connect();
await admin.query('drop database if exists sxc_probe_print with (force)');
await admin.query('create database sxc_probe_print');
await admin.end();
process.env.SXC_DATABASE_URL = db.toString();
process.env.SXC_TOTP_KEY = randomBytes(32).toString('hex');

const { migrate } = await import('./migrate.js');
const { corePool, closePools } = await import('../lib/db.js');
const { createApp } = await import('../app.js');
const { hashPassword } = await import('../lib/auth/password.js');
const { codeAt, stepOf } = await import('../lib/auth/totp.js');
const { saveScan } = await import('../lib/presence-store.js');
const { PROFILES } = await import('../lib/logic/presence/profiles.js');
const { scoreSocial } = await import('../lib/logic/presence/social.js');
const { readSiteSignals } = await import('../lib/logic/presence/site.js');
const { corpus, socialCorpus, toCoreFacts } = await import('../test/helpers/presence-corpus.js');
const q = (sql, p) => corePool().query(sql, p).then((r) => r.rows);

await migrate({ log: () => {} });
const op = (await q('insert into core.operators (email, name, password_hash) values ($1, $2, $3) returning id', ['probe@example.com', 'Probe', await hashPassword('a long probe password')]))[0].id;

// An invented restaurant: a corpus case with the Google searches and the design grade filled in, made its baseline,
// with a social reading beside it. An invented school with no social reading.
const R = PROFILES.restaurant;
const pick = corpus().find(({ facts }) => facts.website.state === 'read' && facts.google.state === 'read');
const facts = toCoreFacts(pick.facts, readSiteSignals(pick.page.html, pick.page.url, R, pick.page.headers));
facts.search = { state: 'read', why: null, profile: 'restaurant', queries: [
  { q: 'best seafood in Harbor District', rank: 2 }, { q: 'seafood near Harbor District', rank: 5 }, { q: 'best restaurant in Harbor District', rank: null },
  { q: 'dinner in Harbor District', rank: 3 }, { q: 'date night restaurant in Harbor District', rank: 9 }],
  ahead: [{ id: 'ChIJ_a', name: 'The Pier House' }, { id: 'ChIJ_b', name: 'Saltwater Grill' }] };
facts.design = { state: 'read', why: null, summary: 'A warm, photo-led home page that buries the menu below the fold on a phone.',
  items: R.design.map((d, i) => ({ key: d.key, label: d.label, rating: ['good', 'fair', 'poor'][i % 3], reason: `What the screenshots show for ${d.label.toLowerCase()}.` })) };
const who = { operatorId: op };
const rest = await saveScan({ profile: R, facts, name: 'Harbor Street Kitchen', website: 'https://harborstreetkitchen.example', placeId: null,
  industry: { source: 'operator', why: null, confidence: null } }, who);
await q('update core.presence_scans set is_baseline = true where id = $1', [rest.scan.id]);
const sf = socialCorpus().find((f) => f.ai.state === 'read' && f.posts.length >= 10 && f.followers);
const s = scoreSocial(R, structuredClone(sf));
await q(`insert into core.presence_social (company_id, kind, rubric_version, profile_key, profile_version, window_days, followers, score, checked_points,
  parts, checks, mix, best, posts, columns, ai, created_by) values ($1,'kickoff',$2,'restaurant',$3,90,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
[rest.scan.company_id, s.version, R.version, sf.followers, s.score, s.checkedPoints, JSON.stringify(s.parts), JSON.stringify(s.checks), JSON.stringify(s.mix),
  JSON.stringify(s.best), JSON.stringify(sf.posts.map((p) => ({ i: p.i, day: p.day }))), JSON.stringify({ first_day: sf.posts.at(-1).day }), JSON.stringify(s.ai), op]);
const M = PROFILES.martial_arts;
const schoolFacts = toCoreFacts(pick.facts, readSiteSignals(pick.page.html, pick.page.url, M, pick.page.headers));
// The school has no Google listing: its searches looked for its website (D45).
schoolFacts.google = { state: 'not_found', why: 'no listing Google has for "Riverside Karate" links to riversidekarate.example' };
schoolFacts.search = { state: 'read', why: null, profile: 'martial_arts', by: 'website', queries: [{ q: 'best karate in Springfield', rank: null }, { q: 'karate classes near Springfield', rank: null }], ahead: [{ id: 'ChIJ_c', name: 'Tiger Dojo' }] };
const school = await saveScan({ profile: M, facts: schoolFacts,
  name: 'Riverside Karate', website: 'https://riversidekarate.example', placeId: null, industry: { source: 'operator', why: null, confidence: null } }, who);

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

for (const [width, height, label] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addCookies([{ name, value, url: base }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const shot = async (n) => { if (shots) await page.screenshot({ path: join(shots, `${n}-${label}.png`), fullPage: true }); };

  // Control: the scan page the reports open from.
  await page.goto(`${base}/presence?scan=${rest.scan.id}`);
  await page.waitForSelector('#toOnePager');
  check(errors.length === 0, `${label} (control): the scan page loads with no errors ${errors.join(' | ')}`);

  check(!/No Google listing links/.test(await page.textContent('body')), `${label} (control): a listed business isn't told it has no listing`);
  await page.goto(`${base}/presence?scan=${school.scan.id}`);
  await page.waitForSelector('#toOnePager');
  check(/No Google listing links to this website/.test(await page.textContent('body')) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: the scan page says why a school with no listing isn't in the searches`);
  await shot('scan-school');
  await page.goto(`${base}/presence?scan=${rest.scan.id}`);
  await page.waitForSelector('#toOnePager');
  await page.click('#toOnePager');
  await page.waitForSelector('#rpSheet');
  check(await page.locator('.rp-head[data-seller="restful"]').count() === 1, `${label}: a restaurant's one-pager wears Restful's brand`);
  check(await page.locator('.rp-logo img[src="/brand/restful-lockup-white.png"]').evaluate((i) => i.complete && i.naturalWidth > 0), `${label}: Restful's lockup loads`);
  check((await page.textContent('.rp-for-name')) === 'Harbor Street Kitchen', `${label}: prepared for the business by name`);
  check(await page.locator('#rpStrategy li').count() > 0, `${label}: "How Restful can help" has points`);
  check(/How Restful can help/.test(await page.textContent('#rpStrategy h2')), `${label}: the section names Restful`);
  check(await page.locator('#rpSearch tbody tr').count() === 5 && /Listed ahead of you: The Pier House, Saltwater Grill/.test(await page.textContent('#rpSearch')), `${label}: the five searches and who is ahead`);
  check(await page.locator('#rpDesign [data-design-item]').count() === 8, `${label}: the design grade's eight points`);
  check(await page.locator('[data-area]').count() === 4, `${label}: four areas`);
  const pct = await page.locator('.rp-gauge').evaluate((g) => getComputedStyle(g).getPropertyValue('--rp-pct').trim());
  check(pct !== '' && pct !== '0', `${label}: the gauge is painted (${pct})`);
  const sheetW = await page.locator('#rpSheet').evaluate((e) => e.scrollWidth <= e.clientWidth + 1);
  check(sheetW, `${label}: the sheet doesn't scroll sideways`);
  await shot('one-pager');

  await page.selectOption('#rpBrand', 'tatamiway');
  await page.waitForSelector('.rp-head[data-seller="tatamiway"]');
  check(await page.locator('#rpStrategy').count() === 0 && await page.locator('#rpNoStrategy').count() === 1, `${label}: TatamiWay has nothing for a restaurant: the section is left out and the console says why`);
  check(/TatamiWay/.test(await page.textContent('.rp-band')), `${label}: TatamiWay's band names it`);

  await page.goto(`${base}/presence?report=${school.scan.id}`);
  await page.waitForSelector('#rpSheet');
  check(await page.locator('.rp-head[data-seller="tatamiway"]').count() === 1 && await page.locator('#rpStrategy li').count() > 0, `${label}: a school's one-pager wears TatamiWay's brand, with its points`);
  check(/families/.test(await page.textContent('.rp-lede')), `${label}: a school's report speaks of families`);
  check(/no Google listing that links to your website/.test(await page.textContent('#rpSearch')) && await page.locator('#rpSearch tbody tr').count() === 2, `${label}: a school with no listing has its searches, and is told why it isn't in them`);
  await shot('one-pager-school');

  await page.emulateMedia({ media: 'print' });
  check(await page.locator('.side').evaluate((e) => getComputedStyle(e).display === 'none') && await page.locator('.no-print').first().evaluate((e) => getComputedStyle(e).display === 'none'),
    `${label}: printing leaves out the console's frame and the toolbar`);
  if (shots && label === 'desktop') await page.pdf({ path: join(shots, 'one-pager-school.pdf'), format: 'Letter', printBackground: true });
  await page.emulateMedia({ media: 'screen' });

  await page.goto(`${base}/presence?kickoff=${rest.scan.company_id}`);
  await page.waitForSelector('#rpSheet');
  check(await page.locator('[data-part]').count() === 4, `${label}: the kickoff's four social parts`);
  check(await page.locator('[data-score-kind="presence"] .rp-gauge[data-score]').count() === 1 && await page.locator('[data-score-kind="social"] .rp-gauge').count() === 1, `${label}: both scores side by side`);
  check(await page.locator('#rpMix [data-mix]').count() > 0, `${label}: the content mix`);
  check(await page.locator('#rpStrategy li').count() > 0 && /How Restful starts/.test(await page.textContent('#rpStrategy h2')), `${label}: "How Restful starts" has steps`);
  if (shots && label === 'desktop') { await page.emulateMedia({ media: 'print' }); await page.pdf({ path: join(shots, 'kickoff.pdf'), format: 'Letter', printBackground: true }); await page.emulateMedia({ media: 'screen' }); }
  await shot('kickoff');

  await page.goto(`${base}/presence?kickoff=${school.scan.company_id}`);
  await page.waitForSelector('#rpSheet');
  check(await page.locator('#rpNoSocial').count() === 1 && /Not read yet/.test(await page.textContent('[data-score-kind="social"]')), `${label}: no social reading is said, never a zero`);

  // A kickoff that stops before the marketing began (D40), read through the page. The first width takes the kickoff.
  await page.goto(`${base}/presence?scan=${school.scan.id}`);
  const last = page.getByLabel('Last day to read');
  await last.waitFor({ timeout: 8000 });
  check(/^Reads .+ to .+\. Export those days\./.test(await page.locator('p[role="status"]', { hasText: 'Reads' }).textContent()), `${label}: the upload says which days to export`);
  await last.fill('2026-01-31');
  const said = await page.locator('p[role="status"]', { hasText: 'Reads' }).textContent();
  check(/Nov 3, 2025 to Jan 31, 2026/.test(said), `${label}: the days follow the last day (${said})`);
  await page.setInputFiles('input[type="file"]', { name: 'posts.csv', mimeType: 'text/csv', buffer: Buffer.from(['Post ID,Publish time,Description,Post type,Reactions,Comments,Shares',
    ...Array.from({ length: 30 }, (_, k) => { const d = new Date(Date.UTC(2026, 1, 10) - k * 3 * 86_400_000).toISOString().slice(0, 10); return `${k + 1},${d} 10:00,Class post ${k},Photo,9,1,1`; })].join('\n')) });
  await page.getByLabel('Followers on the Page').fill('800');
  await shot('social-upload');
  await page.getByRole('button', { name: 'Read the posts' }).click();
  await page.waitForURL(/social=/);
  await page.waitForSelector('.score-head');
  check(/in the 90 days to Jan 31, 2026/.test(await page.textContent('.score-head')), `${label}: the reading says the days it covers`);
  await shot('social-reading');
  await page.goto(`${base}/presence?kickoff=${school.scan.company_id}`);
  await page.waitForSelector('#rpRead');
  check(/posts from the 90 days to Jan 31, 2026/.test(await page.textContent('#rpRead')) && /the 90 days to Jan 31, 2026/.test(await page.textContent('#rpHow')), `${label}: the printed kickoff says them too`);
  await q('delete from core.presence_social where company_id = $1', [school.scan.company_id]);   // the next width starts clean

  await page.goto(`${base}/presence?report=999999`);
  await page.waitForSelector('.notice.bad, [role="alert"]');
  check(/no such scan/i.test(await page.textContent('body')), `${label}: a scan that doesn't exist says so`);

  check(errors.filter((e) => !/404/.test(e)).length === 0, `${label}: no page or console errors ${errors.join(' | ')}`);
  await ctx.close();
}

await browser.close();
server.close();
await closePools();
console.log(failures.length ? `\n${failures.length} failed.` : '\nAll passed.');
process.exit(failures.length ? 1 : 0);
