// Drives the Core Kit admin shell demo (packages/admin-ui/demo) in Chromium at 1280 and 390 wide, with page errors and
// console errors captured, and fails on any problem. Run: node scripts/probe-admin-ui.mjs [--shots <dir>]
// Needs Playwright (preinstalled in the cloud sandbox; locally: npm i -g playwright && npx playwright install chromium).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('../packages/admin-ui/', import.meta.url));
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'";

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'content-security-policy': CSP });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

let playwright;
try { playwright = createRequire(import.meta.url)('playwright'); } catch { playwright = await import('playwright'); }
const browser = await playwright.chromium.launch();
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); console.log(`${ok ? 'ok    ' : 'FAIL  '}${what}`); };

for (const [width, height, label] of [[1280, 800, 'desktop'], [390, 844, 'phone']]) {
  for (const control of [true, false]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    const at = `${label}${control ? ' (control)' : ''}`;
    await page.goto(`${base}/demo/index.html`);
    await page.waitForSelector('h1');
    check(await page.textContent('h1') === 'Overview', `${at}: header comes from the nav entry`);
    check(await page.title() === 'Overview · Demo Bistro', `${at}: document title`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(overflow <= 0, `${at}: no sideways scroll (${overflow}px)`);
    if (control) { check(errors.length === 0, `${at}: no errors on a healthy load ${errors.join(' | ')}`); await page.close(); continue; }

    if (label === 'phone') {
      const nav = page.locator('#kit-nav');
      const box = async () => (await nav.boundingBox()) || { x: -999, width: 0 };
      check((await box()).x + (await box()).width <= 0, `${at}: menu starts off screen`);
      check(await page.locator('.kit-menu-btn').isVisible(), `${at}: menu button shown`);
      const btn = await page.locator('.kit-menu-btn').boundingBox();
      check(btn.width >= 44 && btn.height >= 44, `${at}: menu button is a 44px target`);
      await page.click('.kit-menu-btn');
      await page.waitForTimeout(300);
      check((await box()).x >= 0, `${at}: menu opens as a drawer`);
      check(await page.getAttribute('.kit-menu-btn', 'aria-expanded') === 'true', `${at}: aria-expanded follows`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      check((await box()).x + (await box()).width <= 0, `${at}: Escape closes it`);
    } else {
      check(!(await page.locator('.kit-menu-btn').isVisible()), `${at}: no menu button on a desktop`);
      check(await page.locator('#kit-nav a[aria-current="page"]').textContent() === 'Overview', `${at}: current page marked`);
    }

    // The header band (§2.4): the page's icon beside the title, and the tabs on the band.
    const tile = await page.locator('.kit-page-icon').boundingBox(), h1 = await page.locator('h1').boundingBox();
    check(tile.x + tile.width <= h1.x && await page.locator('.kit-page-icon svg').count() === 1, `${at}: the page's icon sits left of its title`);
    check(await page.locator('.kit-page-head [role=tab]').count() === 2, `${at}: tabs sit in the header band`);
    // The rail (§2.6): folds on a desk, survives a reload, and never exists on a phone.
    if (label === 'phone') check(await page.locator('.kit-fold').isHidden(), `${at}: no fold button on a phone`);
    else {
      const width = async () => Math.round((await page.locator('#kit-nav').boundingBox()).width);
      check(await width() === 256, `${at}: the menu starts open`);
      await page.click('.kit-fold');
      check(await width() === 64 && await page.getAttribute('.kit-fold', 'aria-expanded') === 'false', `${at}: it folds to 64 px`);
      check(await page.locator('#kit-nav .kit-nav .label').first().isHidden() && await page.getAttribute('.kit-nav a', 'title') === 'Overview', `${at}: the rail shows icons, each with its name as a tooltip`);
      if (shots) await page.screenshot({ path: join(shots, 'admin-ui-rail.png') });
      await page.reload(); await page.waitForSelector('h1');
      check(await width() === 64, `${at}: still folded after a reload`);
      await page.click('.acct-btn');
      check((await page.locator('.acct-pop').boundingBox()).width >= 200, `${at}: the account list opens at full width beside the rail`);
      await page.keyboard.press('Escape');
      await page.click('.kit-fold');
      check(await width() === 256, `${at}: and opens again`);
    }

    await page.click('#save');
    check(await page.getAttribute('#save', 'aria-busy') === 'true' && (await page.textContent('#save')).includes('Saving'), `${at}: busy shown before the work`);
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Saved.');
    check(await page.getAttribute('#save', 'aria-busy') === null && !(await page.isDisabled('#save')) && (await page.textContent('#save')) === 'Save changes', `${at}: button released`);
    check(await page.locator('#save svg').count() === 1, `${at}: icon kept after release`);

    await page.click('#remove');
    check(await page.locator('dialog[open]').isVisible(), `${at}: branded confirm opens`);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Kept.');
    // The browser fires a dialog's close event a moment after it closes.
    check(await page.locator('dialog').waitFor({ state: 'detached', timeout: 2000 }).then(() => true, () => false), `${at}: Escape cancels and removes the dialog`);
    await page.click('#ask');
    await page.fill('dialog input', '');
    await page.click('dialog button[type=submit]');
    check(await page.locator('dialog[open]').isVisible(), `${at}: required prompt refuses empty`);
    await page.fill('dialog input', 'New Name');
    await page.click('dialog button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Renamed to New Name.');
    check(true, `${at}: prompt returns the value`);

    await page.click('[role=tab]:has-text("Records")');
    check(new URL(page.url()).searchParams.get('tab') === 'records', `${at}: tab kept in the URL`);
    await page.reload();
    await page.waitForSelector('table');
    check(await page.getAttribute('[role=tab][aria-selected=true]', 'data-tab') === 'records', `${at}: refresh returns to the tab`);
    const stacked = await page.evaluate(() => getComputedStyle(document.querySelector('.table-wrap thead')).display === 'none');
    check(stacked === (label === 'phone'), `${at}: table ${label === 'phone' ? 'stacks into cards' : 'stays a table'}`);
    const over2 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(over2 <= 0, `${at}: records view has no sideways scroll (${over2}px)`);

    const before = await page.evaluate(() => document.documentElement.dataset.theme);
    if (label === 'phone') { await page.click('.kit-menu-btn'); await page.waitForTimeout(250); }
    check(await page.locator('.acct-pop').isHidden() && await page.locator('.acct-btn').isVisible(), `${at}: the account list starts closed`);
    await page.click('.acct-btn');
    check((await page.locator('.acct-item').allTextContents()).map((t) => t.replace(/Dark|Light/, '')).join() === 'My account,Theme,Sign out', `${at}: the account list: its own entries, the theme, Sign out`);
    await page.click('.acct-item:has-text("Theme")');
    const after = await page.evaluate(() => document.documentElement.dataset.theme);
    check(before === 'dark' && after === 'light', `${at}: theme switches (dark by default)`);
    await page.reload();
    await page.waitForSelector('h1');
    check(await page.evaluate(() => document.documentElement.dataset.theme) === 'light', `${at}: theme remembered`);
    const panelBg = await page.evaluate(() => getComputedStyle(document.querySelector('.table-wrap')).backgroundColor);
    const pageBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check(panelBg !== pageBg, `${at}: panels stand off the page in the light theme`);
    if (shots) await page.screenshot({ path: join(shots, `admin-ui-${label}.png`), fullPage: true });
    check(errors.length === 0, `${at}: no page or console errors ${errors.join(' | ')}`);
    await page.close();
  }
}
await browser.close();
server.close();
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
process.exit(failures.length ? 1 : 0);
