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
