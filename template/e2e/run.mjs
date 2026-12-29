// The browser journeys (USER-TESTING.md). Starts `npm run dev` on its own port, prints one line per check, and exits 1 on any failure.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { NAV } from '../web/assets/js/nav.js';
import { CONSOLE_NAV } from '../web/assets/js/console-nav.js';

const { chromium } = createRequire(import.meta.url)('playwright'); // installed here or for the whole computer
const PORT = process.env.E2E_PORT || '8099', SHOTS = new URL('./shots/', import.meta.url).pathname, PASSWORD = 'exampleco dev password';
mkdirSync(SHOTS, { recursive: true });
const server = spawn(process.execPath, ['scripts/dev.js'], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', (d) => { log += d; }); server.stderr.on('data', (d) => { log += d; });
const at = (/** @type {string} */ sub, /** @type {string} */ path) => `http://${sub}.localhost:${PORT}${path}`;

let failed = 0;
const check = (/** @type {string} */ name, /** @type {unknown} */ ok, detail = '') => { if (!ok) failed += 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); };
let browser;
try {
  for (let i = 0; !log.includes('Password for all'); i += 1) { if (i > 150 || server.exitCode !== null) throw new Error(`the dev server didn't start:\n${log}`); await new Promise((r) => setTimeout(r, 200)); }
  browser = await chromium.launch();

  /** A signed-in page for someone; every script error and failed request is a failure, except a form refused on purpose (400). */
  const open = async (/** @type {string} */ sub, /** @type {string | null} */ email, width = 1280) => {
    const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 860 } });
    const page = await ctx.newPage();
    const problems = /** @type {string[]} */ ([]);
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (m) => { if ((m.type() === 'error' && !/status of 400/.test(m.text())) || /not registered/.test(m.text())) problems.push(m.text()); });
    if (email) {
      await page.goto(at(sub, '/login'));
      await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(PASSWORD);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.waitForSelector('.kit-stack > *');
    }
    return { page, problems, done: async (/** @type {string} */ who) => { check(`${who}: no script errors`, !problems.length, problems.join(' | ')); await ctx.close(); } };
  };
  /** Visit pages; each must draw, fit and carry one heading. */
  const sweep = async (/** @type {any} */ page, /** @type {string} */ sub, /** @type {any[]} */ nav, /** @type {string} */ tag) => {
    for (const n of nav) {
      await page.goto(at(sub, n.href)); await page.waitForSelector('.kit-stack > *');
      const s = await page.evaluate(() => ({ h1: document.querySelectorAll('h1').length, wide: document.documentElement.scrollWidth - innerWidth, bad: document.querySelector('.kit-stack > .notice.bad')?.textContent, icon: !!document.querySelector('.kit-page-icon svg path, .kit-page-icon svg circle, .kit-page-icon svg rect') }));
      check(`${tag} ${n.key}`, s.h1 === 1 && s.wide <= 0 && !s.bad && s.icon, JSON.stringify(s));
      await page.screenshot({ path: `${SHOTS}${tag.replace(/\W+/g, '-')}-${n.key}.png` });
    }
  };

  const journeys = {
    async owner() {
      const o = await open('north', 'owner.north@example.com'), p = o.page, title = `Test ${Date.now()}`;
      await sweep(p, 'north', NAV, 'owner 1280');
      await p.getByRole('button', { name: 'Collapse the menu' }).click(); await p.goto(at('north', '/admin'));
      await p.waitForSelector('.kit-stack > *');
      check('the menu stays folded on the next page', (await p.locator('#kit-nav').boundingBox()).width === 64);
      check('Ask is still there, as an icon', await p.getByRole('button', { name: 'Ask Exampleco' }).isVisible());
      await p.screenshot({ path: `${SHOTS}owner-1280-folded.png` });
      await p.getByRole('button', { name: 'Expand the menu' }).click();
      // Away for two minutes and back: the page reads again; with something typed, it doesn't.
      const away = async () => { await p.evaluate(() => { const real = Date.now; const see = (v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }; see('hidden'); Date.now = () => real() + 120000; see('visible'); Date.now = real; }); await p.waitForTimeout(400); };
      let reads = 0; p.on('request', (r) => { if (/\/api\/admin\/(overview|settings)$/.test(r.url())) reads += 1; });
      await away(); check('coming back reads the page again', reads === 1, String(reads));
      await p.goto(at('north', '/admin/settings')); await p.getByLabel('Reply address').fill('typed@example.com'); reads = 0;
      await away(); check('but never over what is being typed', reads === 0 && (await p.getByLabel('Reply address').inputValue()) === 'typed@example.com', String(reads));
      await p.getByLabel('Reply address').fill('');
      await p.goto(at('north', '/admin/updates'));
      await p.getByRole('button', { name: 'New update' }).click();
      await p.getByRole('button', { name: 'Add update' }).click();
      await p.getByText('A title is needed.').waitFor();
      check('an empty title is refused beside its field', true);
      await p.getByLabel('Title').fill(title);
      await p.keyboard.press('Escape');
      await p.getByText('Leave without saving?').waitFor();
      check('leaving with unsaved edits asks first', true);
      await p.screenshot({ path: `${SHOTS}owner-1280-drawer.png` });
      await p.getByRole('button', { name: 'Cancel' }).click();
      await p.getByRole('button', { name: 'Add update' }).click();
      await p.getByRole('button', { name: title }).waitFor();
      const v = await open('north', null); await v.page.goto(at('north', '/'));
      check('a visitor sees it', (await v.page.textContent('main')).includes(title));
      await v.page.screenshot({ path: `${SHOTS}visitor-1280.png` }); await v.done('visitor');
      await p.getByRole('button', { name: title }).click();
      await p.getByRole('button', { name: 'Delete' }).click();
      await p.locator('dialog').getByRole('button', { name: 'Delete' }).click();
      await p.getByRole('button', { name: title }).waitFor({ state: 'detached' });
      check('deleted', true);
      await p.goto(at('north', '/admin/settings'));
      await p.getByRole('button', { name: 'Save changes' }).click(); await p.getByText('Saved.').waitFor();
      check('settings save', true);
      await p.getByRole('button', { name: 'Ask Exampleco' }).click();
      await p.getByLabel('Message').fill('A test question'); await p.getByRole('button', { name: 'Send', exact: true }).click();
      await p.getByText('will reply by email').waitFor(); await p.getByRole('button', { name: 'OK' }).click();
      await p.getByRole('button', { name: 'Ask Exampleco' }).click();
      check('Ask opens on an empty message', (await p.getByLabel('Message').inputValue()) === '');
      await p.getByRole('tab', { name: 'History' }).click(); await p.getByText('A test question').first().waitFor();
      check('and keeps what was sent on History', true);
      await o.done('owner');
    },
    async phone() {
      const o = await open('north', 'owner.north@example.com', 390), p = o.page;
      await sweep(p, 'north', NAV, 'owner 390');
      await p.goto(at('north', '/admin/people')); await p.getByRole('button', { name: 'Add a person' }).click();
      check('the drawer fits a phone', await p.evaluate(() => { const r = document.querySelector('.drawer').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; }));
      await p.screenshot({ path: `${SHOTS}owner-390-drawer.png` });
      await p.goto(at('north', '/admin')); await p.getByRole('button', { name: 'Open menu' }).click(); await p.waitForTimeout(300);
      await p.screenshot({ path: `${SHOTS}owner-390-menu.png` });
      await o.done('owner, phone');
    },
    async staff() {
      const s = await open('north', 'staff.north@example.com'), p = s.page;
      const links = await p.locator('.kit-nav a').allTextContents();
      check('staff see only their pages', !links.some((l) => /People|Settings|Web address/.test(l)) && links.length === 3, links.join());
      check('staff have no Ask button', (await p.getByRole('button', { name: 'Ask Exampleco' }).count()) === 0);
      await p.goto(at('north', '/admin/people')); await p.getByText("This page can't be opened").waitFor();
      check('a page that is not theirs says so', true);
      await s.done('staff');
    },
    async administrator() {
      for (const w of [1280, 390]) { const a = await open('console', 'admin@example.com', w); await sweep(a.page, 'console', CONSOLE_NAV, `console ${w}`); await a.done(`administrator ${w}`); }
      const a = await open('console', 'admin@example.com'), p = a.page, slug = `t${Date.now()}`;
      await p.getByRole('button', { name: 'New tenant' }).click();
      await p.getByLabel('Name', { exact: true }).fill(slug); await p.getByLabel('Short name').fill(slug);
      await p.getByLabel("Owner's name").fill('Test'); await p.getByLabel("Owner's email").fill(`${slug}@example.com`);
      await p.screenshot({ path: `${SHOTS}console-1280-new-tenant.png` });
      await p.getByRole('button', { name: 'Create and invite the owner' }).click();
      await p.getByRole('button', { name: slug }).waitFor();
      check('a new tenant is listed', true);
      const v = await open(slug, null); check('and its site answers', (await v.page.goto(at(slug, '/')))?.status() === 200); await v.done('its visitor');
      await p.getByRole('button', { name: slug }).click();
      const saved = p.waitForResponse((r) => r.url().endsWith('/features'));
      await p.getByLabel('Updates').click(); check('a switch saves by itself', (await saved).status() === 200);
      await a.done('administrator');
    },
  };
  await Promise.all(Object.entries(journeys).map(async ([name, run]) => { try { await run(); } catch (e) { check(name, false, String(e).slice(0, 600)); } }));
} catch (e) { check('run', false, String(e)); } finally { await browser?.close(); server.kill('SIGTERM'); }
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exitCode = failed ? 1 : 0;
