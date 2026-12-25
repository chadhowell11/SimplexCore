// The SimplexIT mark (D22): one traced path, used in the console header and sign-in (icons.js), the favicon, the SimplexCore icon (D35) and the
// committed brand file. A copy that drifts from the others fails here; the "S" letter tile it replaced must not return.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { read } from '../helpers/files.js';

const pathOf = (src) => (src.match(/MARK_PATH = '([^']+)'/) || src.match(/ d="([^"]+)"/) || [])[1];

test('the mark is the same path in the brand file, the icons and icons.js', () => {
  const brand = pathOf(read('docs/brand/simplexit-mark.svg'));
  assert.ok(brand && brand.length > 1000, 'brand file has the traced mark');
  assert.equal(pathOf(read('console/favicon.svg')), brand, 'favicon');
  assert.equal(pathOf(read('console/js/icons.js')), brand, 'icons.js MARK_PATH');
  // Positive control: a changed path is caught.
  assert.notEqual(pathOf(read('console/favicon.svg').replace(/M/, 'M1')), brand);
});

/** Places that build the old letter tile: a span with class "mark" holding the text 'S'. */
export function letterTiles(src) { return [...src.matchAll(/class: 'mark'[^)]*\}, 'S'\)/g)].length; }

test('the header and sign-in use the black tile (D36), never the plain mark or the old letter tile', () => {
  assert.equal(letterTiles("h('span', { class: 'mark', 'aria-hidden': 'true' }, 'S')"), 1, 'control');
  for (const f of ['console/js/shell.js', 'console/js/pages/login.js']) {
    const src = read(f);
    assert.equal(letterTiles(src), 0, f);
    assert.match(src, /brandTile\(\)/, f);
    assert.doesNotMatch(src, /brandMark/, f);
  }
});

/** Luminance (0 to 255) of an image's opaque pixels, and whether its corner is see-through. */
async function ink(input) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let sum = 0; let n = 0;
  for (let i = 0; i < data.length; i += info.channels) if (data[i + 3] === 255) { sum += (data[i] + data[i + 1] + data[i + 2]) / 3; n++; }
  return { size: [info.width, info.height], lum: n ? sum / n : null, clear: data[3] === 0 };
}

test('the tab icon is dark for a light tab bar and white for a dark one, on no background (D26)', async () => {
  const tile = await ink('console/icon-192.png');
  assert.equal(tile.clear, false, 'control: the home-screen tile is not see-through');
  const [light, dark] = [await ink('console/favicon-light.png'), await ink('console/favicon-dark.png')];
  for (const i of [light, dark]) { assert.deepEqual(i.size, [64, 64]); assert.equal(i.clear, true); }
  assert.ok(light.lum < 60, `light: ${light.lum}`);
  assert.ok(dark.lum > 240, `dark: ${dark.lum}`);
  const svg = read('console/favicon.svg');
  assert.match(svg, /path\{fill:#1d1d1b\}@media \(prefers-color-scheme:dark\)\{path\{fill:#ffffff\}\}/);
  assert.doesNotMatch(svg, /<rect/);
});

/** Greys of a tile: its average, its brightest pixel, and the share of pixels bright enough to show the mark's edge. */
async function tileGreys(input) {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let sum = 0; let max = 0; let lit = 0; let colour = 0; const n = info.width * info.height;
  for (let i = 0; i < data.length; i += info.channels) {
    const px = [data[i], data[i + 1], data[i + 2]]; const v = Math.max(...px);
    sum += v; max = Math.max(max, v); if (v > 70) lit++; colour = Math.max(colour, v - Math.min(...px));
  }
  return { mean: sum / n, max, lit: lit / n, colour };
}
const blackOnBlack = (t) => t.mean < 40 && t.max >= 120 && t.max <= 200 && t.lit > 0.005 && t.lit < 0.05 && t.colour <= 2;

test('the SimplexCore icon is black on black with an edge you can just see, at every size (D35)', async () => {
  // Controls: the white tile it replaced, a tile with no mark on it, and SimplexIT's plain white on black all fail.
  assert.equal(blackOnBlack(await tileGreys('docs/brand/previous/simplexcore-icon-white-512.png')), false, 'control: white tile');
  const blank = await sharp({ create: { width: 180, height: 180, channels: 3, background: '#161616' } }).png().toBuffer();
  assert.equal(blackOnBlack(await tileGreys(blank)), false, 'control: no mark');
  const company = await sharp(blank).composite([{ input: 'console/favicon-dark.png' }]).png().toBuffer();
  assert.equal(blackOnBlack(await tileGreys(company)), false, 'control: white on black');
  for (const f of ['console/apple-touch-icon.png', 'console/icon-192.png', 'console/icon-512.png', 'docs/brand/simplexcore-icon-1024.png']) {
    const t = await tileGreys(f);
    assert.ok(blackOnBlack(t), `${f}: ${JSON.stringify(t)}`);
  }
});

test('the tile inside the console is the black one, drawn for its size, and icons.js shows it (D36)', async () => {
  const f = 'console/brand/simplexcore-tile.png';
  assert.match(read('console/js/icons.js'), /'\/brand\/simplexcore-tile\.png'/);
  const small = await tileGreys(f); // a wider, brighter edge than the home-screen icon, so it survives at 36 px
  assert.ok(small.mean < 45 && small.max <= 230 && small.colour <= 2, JSON.stringify(small));
  const shown = async (src) => (await tileGreys(await sharp(src).resize(36, 36).png().toBuffer())).lit;
  const [own, shrunk] = [await shown(f), await shown('console/apple-touch-icon.png')];
  assert.ok(own > 0.06, `lit at 36 px: ${own}`);
  assert.ok(shrunk < own / 2, `control: the home-screen icon shrunk to 36 px loses the mark (${shrunk})`);
});
