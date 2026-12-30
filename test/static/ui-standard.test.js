// The console against the portfolio's UI/UX standard (docs/UI-UX-STANDARD.md, D13, D16). Each guard has a positive
// control: its check is shown to catch a sample before it is trusted to report "none found".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { walk, rel, read, ROOT } from '../helpers/files.js';

const CONSOLE = join(ROOT, 'console');
const pages = readdirSync(CONSOLE).filter((f) => f.endsWith('.html'));
const css = walk(CONSOLE, ['.css']);

/** Rules that set a height in vh and never again in dvh after it (Safari's 100vh runs under its toolbar, §6.2). */
export function vhOnly(src) {
  const out = [];
  for (const m of src.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls = m[2].split(';').map((d) => d.trim());
    for (const prop of ['height', 'min-height', 'max-height']) {
      const mine = decls.filter((d) => d.startsWith(`${prop}:`));
      const lastVh = mine.map((d) => /\dvh\b/.test(d)).lastIndexOf(true);
      const lastDvh = mine.map((d) => /\ddvh\b/.test(d)).lastIndexOf(true);
      if (lastVh >= 0 && lastDvh < lastVh) out.push(`${m[1].trim().split('\n').pop().trim()} { ${prop} }`);
    }
  }
  return out;
}

test('every vh height is followed by the same height in dvh (§6.2)', () => {
  assert.deepEqual(vhOnly('.a { min-height: 100vh; }'), ['.a { min-height }'], 'control');
  assert.deepEqual(vhOnly('.a { min-height: 100vh; min-height: 100dvh; }'), []);
  assert.deepEqual(vhOnly('.a { height: 100dvh; height: 100vh; }'), ['.a { height }'], 'the fallback comes first');
  assert.deepEqual(css.flatMap((p) => vhOnly(read(p)).map((r) => `${rel(p)}: ${r}`)), []);
});

test('phones: fields are 16 px so iOS does not zoom the page (§6.4)', () => {
  const rule = /@media \(max-width: 900px\)[\s\S]*?input:not\(\[type=checkbox\]\)[^{]*select, textarea \{ font-size: 16px !important; \}/;
  assert.doesNotMatch('@media (max-width: 900px) { input, select, textarea { font-size: 15px; } }', rule, 'control');
  assert.match(read(join(CONSOLE, 'css', 'console.css')), rule);
});

const HEAD = [
  // The PNG comes before head.js, which picks its light or dark file (D26).
  ['light and dark favicon', /<link rel="icon" href="\/favicon\.svg\?v=2" type="image\/svg\+xml" sizes="any">\n<link rel="alternate icon" href="\/favicon-light\.png\?v=2" type="image\/png" sizes="64x64" id="fav-png">[\s\S]*<script src="\/js\/head\.js">/],
  ['viewport-fit=cover', /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/],
  ['touch icon', /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/],
  ['manifest', /<link rel="manifest" href="\/manifest\.webmanifest">/],
  ['app title', /<meta name="apple-mobile-web-app-title" content="SimplexCore">/],
  ['pre-paint theme', /<script src="\/js\/head\.js"><\/script>/],
];

test('every console page names the home-screen icon, the manifest and the pre-paint theme script (§6.7, §7.6)', () => {
  for (const [, re] of HEAD) assert.doesNotMatch('<meta name="viewport" content="width=device-width, initial-scale=1">', re, 'control');
  assert.ok(pages.length >= 8);
  const missing = pages.flatMap((f) => {
    const src = read(join(CONSOLE, f));
    const out = HEAD.filter(([, re]) => !re.test(src)).map(([name]) => `${f}: ${name}`);
    // The theme must be set before the stylesheet paints anything.
    if (src.indexOf('/js/head.js') > src.indexOf('/css/console.css')) out.push(`${f}: head.js after the stylesheet`);
    return out;
  });
  assert.deepEqual(missing, []);
});

test('the manifest opens the console standalone at its overview, with icons that exist', () => {
  const m = JSON.parse(read(join(CONSOLE, 'manifest.webmanifest')));
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/');
  assert.ok(m.short_name.length <= 12, 'short_name fits under a home-screen icon');
  for (const i of m.icons) assert.ok(existsSync(join(CONSOLE, i.src.slice(1))), i.src);
});

test('home-screen icons are square PNGs with no transparency (iOS shows it as black) (§6.7)', async () => {
  const withAlpha = await sharp({ create: { width: 4, height: 4, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  assert.equal((await sharp(withAlpha).metadata()).hasAlpha, true, 'control');
  for (const [file, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) {
    const meta = await sharp(join(CONSOLE, file)).metadata();
    assert.equal(meta.format, 'png', file);
    assert.equal(meta.width, size, file);
    assert.equal(meta.height, size, file);
    assert.equal(meta.hasAlpha, false, file);
  }
});

// The frame (§2.3, §2.4, §2.6): read from the shell, the stylesheet and the head script, each with a control.
const shell = read(join(CONSOLE, 'js', 'shell.js'));
const sheet = read(join(CONSOLE, 'css', 'console.css'));
const headJs = read(join(CONSOLE, 'js', 'head.js'));

/** The declarations of the first top-level rule whose selector is exactly `sel`, or ''. */
export function ruleBody(src, sel) {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = src.replace(/\/\*[\s\S]*?\*\//g, '').match(new RegExp(`(?:^|\\})\\s*${esc}\\s*\\{([^{}]*)\\}`));
  return m ? m[1] : '';
}

test('the page header shows the nav entry\'s own icon in a tile to the left of the title (§2.3, §2.4)', () => {
  const tileThenTitle = /h\('span', \{ class: 'page-icon' \}, icon\(entry\.icon\)\),\s*h\('div', \{ class: 'page-title' \}, h\('h1', \{\}, entry\.label\)/;
  assert.doesNotMatch("h('div', { class: 'page-title' }, h('h1', {}, entry.label))", tileThenTitle, 'control: no tile');
  assert.doesNotMatch("h('span', { class: 'page-icon' }, icon('overview')), h('div', { class: 'page-title' }, h('h1', {}, entry.label)", tileThenTitle, 'control: a fixed icon');
  assert.match(shell, tileThenTitle);
  // The nav row uses the same entry's icon.
  assert.match(shell, /NAV\.map\(\(n, i\) => [\s\S]{0,260}h\('a', \{ href: n\.href, title: n\.label[^)]*\)?[^\n]*icon\(n\.icon\), h\('span', \{ class: 'label' \}, n\.label\)/);
});

test('the page header is a band on the panel surface with a border under it, and tabs sit on that border (§2.4)', () => {
  assert.equal(ruleBody('.page-head { padding: 4px; }', '.page-head').includes('border-bottom'), false, 'control');
  const band = ruleBody(sheet, '.page-head');
  assert.match(band, /background:\s*var\(--panel\)/);
  assert.match(band, /border-bottom:\s*1px solid var\(--line\)/);
  assert.match(ruleBody(sheet, '.page-head.has-tabs'), /padding-bottom:\s*0/);
  assert.match(ruleBody(sheet, '.page-tabs .tabs'), /border-bottom:\s*0/);
  assert.match(shell, /class: 'page-tabs', hidden: true/, 'no tabs, no empty row');
});

test('the sidebar opens with the brand row and its fold button, and the fold applies before first paint (§2.6, §7.6)', () => {
  const headRow = /h\('div', \{ class: 'side-head' \}, brand, fold\)/;
  assert.doesNotMatch("h('div', { class: 'side-head' }, brand)", headRow, 'control');
  assert.match(shell, headRow);
  assert.match(shell, /'Collapse the menu'/);
  assert.match(shell, /'Expand the menu'/);
  assert.match(shell, /setAttribute\('aria-expanded'/);
  // The shell and the head script agree on the key and the class.
  const key = (shell.match(/const SIDE_KEY = '([^']+)'/) || [])[1];
  const cls = (shell.match(/const FOLDED = '([^']+)'/) || [])[1];
  assert.ok(key && cls);
  assert.ok(headJs.includes(`localStorage.getItem('${key}') === 'folded'`), 'head.js reads the same key');
  assert.ok(headJs.includes(`classList.add('${cls}')`), 'head.js sets the same class');
  // The rail is desktop only and keeps the icons: it hides the labels, never the links or buttons.
  const rail = sheet.match(/@media \(min-width: 901px\) \{([\s\S]*?)\n\}/);
  assert.ok(rail && rail[1].includes(`html.${cls} .layout { grid-template-columns: 64px`));
  assert.match(rail[1], new RegExp(`html\\.${cls} \\.nav \\.label`));
  assert.doesNotMatch(rail[1], /\.nav a[^{,]*\{[^}]*display:\s*none|\.acct-(btn|avatar)[^{,]*\{[^}]*display:\s*none/);
  assert.match(sheet, /\.side \.side-head, \.side-fold \{ display: none; \}/, 'phones never fold');
});

test('the account area is one button that opens a list; no account control sits in the sidebar by itself (§2.12)', () => {
  /** The foot holds the account menu and nothing else. */
  const only = (src) => /h\('div', \{ class: 'side-foot' \}, accountMenu\(\{/.test(src) && !/h\('button'[^\n]*(Sign out|Change password|Switch theme)/.test(src);
  assert.equal(only("h('div', { class: 'side-foot' }, whoEl, h('button', {}, 'Sign out'))"), false, 'control: the old list of buttons');
  assert.equal(only("h('div', { class: 'side-foot' }, accountMenu({ name })), h('button', {}, 'Sign out')"), false, 'control: one left outside');
  assert.equal(only(shell), true);
  for (const label of ['Theme', 'Change password', 'Sign-in settings', 'Sign out']) assert.match(shell, new RegExp(`\\{ icon: '\\w+', label: '${label}'`));
  // New systems get the same one from the Core Kit.
  const kit = join(ROOT, 'packages', 'admin-ui');
  assert.equal(read(join(kit, 'js', 'account-menu.js')), read(join(CONSOLE, 'js', 'account-menu.js')), 'the two copies are equal');
  assert.match(read(join(kit, 'js', 'shell.js')), /accountMenu\(\{/);
});

test('every page has the List / Panels switch under its own key, and tenants are drawn with their logo (§2.5, D42)', async () => {
  const { NAV } = await import('../../console/js/nav.js');
  const file = (key) => read(join(CONSOLE, 'js', 'pages', `${key === 'overview' ? 'index' : key}.js`));
  const has = (key, src) => new RegExp(`viewToggle\\('${key}', '(panels|list)'`).test(src);
  assert.equal(has('tenants', "viewToggle('domains', 'list', draw)"), false, 'control: another page\'s key');
  assert.deepEqual(NAV.filter((n) => !has(n.key, file(n.key))).map((n) => n.key), []);
  // A tenant's name is only ever drawn by a helper that puts its logo beside it.
  assert.deepEqual(['overview', 'tenants', 'domains', 'presence', 'traffic', 'meta', 'google'].filter((k) => !/tenantId\(/.test(file(k))), []);
  for (const m of read(join(CONSOLE, 'js', 'logos.js')).match(/const PLATFORMS = \[([^\]]+)\]/)[1].matchAll(/'(\w+)'/g)) assert.ok(existsSync(join(CONSOLE, 'brand', 'platforms', `${m[1]}.png`)), m[1]);
});

// The Core Kit's frame is what every new platform starts from, so it is held to the same rules (D54).
test("the Core Kit's frame: brand row and fold, icon tile beside the title, band with the tabs on its border (§2.3, §2.4, §2.6, §2.11)", () => {
  const kit = join(ROOT, 'packages', 'admin-ui');
  const js = read(join(kit, 'js', 'shell.js')), kitCss = read(join(kit, 'css', 'kit.css')), theme = read(join(kit, 'js', 'theme-head.js'));
  const tile = /h\('span', \{ class: 'kit-page-icon' \}, icon\(entry\.icon\)\),\s*h\('div', \{ class: 'kit-page-title' \}, h\('h1', \{\}, entry\.label\)/;
  assert.doesNotMatch("h('div', {}, h('h1', {}, entry.label))", tile, 'control: the header before D54');
  assert.match(js, tile);
  const band = ruleBody(kitCss, '.kit-page-head');
  assert.match(band, /background:\s*var\(--panel-bg\)/);
  assert.match(band, /border-bottom:\s*1px solid var\(--panel-line\)/);
  assert.match(ruleBody(kitCss, '.kit-page-head.has-tabs'), /padding-bottom:\s*0/);
  assert.match(js, /'Collapse the menu'/); assert.match(js, /'Expand the menu'/);
  // The shell and the script that runs before the first paint agree on the key and the class.
  assert.match(js, /const sideKey = `\$\{themeKey\}-side`/); assert.match(theme, /getItem\(key \+ '-side'\) === 'folded'/);
  assert.match(js, /const FOLDED = 'side-folded'/); assert.match(theme, /classList\.add\('side-folded'\)/);
  const rail = kitCss.match(/@media \(min-width: 901px\) \{([\s\S]*?)\n\}/);
  assert.ok(rail && rail[1].includes('html.side-folded .kit-layout { grid-template-columns: 64px'), 'a desk only');
  assert.deepEqual(vhOnly(kitCss), []);
  assert.match(read(join(kit, 'js', 'api.js')), /\?redirect=/);
});
