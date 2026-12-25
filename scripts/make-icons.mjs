// Makes the console's icons. Run after changing the mark: `node scripts/make-icons.mjs`. The results are committed.
// - Home screen and app (D35; UI-UX-STANDARD §3.3, §6.7): the mark black on black with a lit edge, drawn by
//   simplexcore-icon.mjs. Square PNGs with no transparency, since iOS shows transparency as black.
// - Browser tab (D26), from docs/brand/simplexit-mark.svg: the mark alone on no background, dark for a light tab bar and
//   white for a dark one. favicon.svg holds both and switches itself; the two PNGs are for browsers that don't show SVG
//   favicons, and console/js/head.js picks between them.
import sharp from 'sharp';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderIcon, SMALL } from './simplexcore-icon.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONSOLE = join(ROOT, 'console');
const path = readFileSync(join(ROOT, 'docs', 'brand', 'simplexit-mark.svg'), 'utf8').match(/ d="([^"]+)"/)?.[1];
if (!path) throw new Error('docs/brand/simplexit-mark.svg has no path');

const TILES = { 'console/apple-touch-icon.png': 180, 'console/icon-192.png': 192, 'console/icon-512.png': 512, 'docs/brand/simplexcore-icon-1024.png': 1024 };
for (const [file, size] of Object.entries(TILES)) {
  writeFileSync(join(ROOT, file), await renderIcon(path, size));
  console.log(file, size);
}

// The same tile for the console's own header, sidebar and sign-in (D36), at three times its largest size there.
writeFileSync(join(CONSOLE, 'brand', 'simplexcore-tile.png'), await renderIcon(path, 168, SMALL));
console.log('console/brand/simplexcore-tile.png', 168);

const INK = { light: '#1d1d1b', dark: '#ffffff' };
// The mark is 115 units tall around (62, 57.5); a 122-unit square leaves about 3% above and below it.
const tab = (style) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1 -3.5 122 122">
  <style>${style}</style>
  <path d="${path}"/>
</svg>
`;
writeFileSync(join(CONSOLE, 'favicon.svg'), tab(`path{fill:${INK.light}}@media (prefers-color-scheme:dark){path{fill:${INK.dark}}}`));
console.log('favicon.svg');
for (const [mode, ink] of Object.entries(INK)) {
  await sharp(Buffer.from(tab(`path{fill:${ink}}`)), { density: 300 }).resize(64, 64).png().toFile(join(CONSOLE, `favicon-${mode}.png`));
  console.log(`favicon-${mode}.png`, 64);
}

// The Meta app's icon (D31): 1024 square, on white, no transparency and nothing of Meta's. The mark was traced from a small
// logo, so at this size its edges are smoothed (blur, then a hard edge, at four times the size). Each platform's own icon is
// its mark at the same size (docs/brand/meta/).
const big = await sharp(Buffer.from(tab(`path{fill:${INK.light}}`).replace('viewBox="1 -3.5 122 122"', 'viewBox="-14 -18.5 152 152"')), { density: 1900 })
  .resize(4096, 4096).flatten({ background: '#ffffff' }).greyscale().blur(18).png().toBuffer();
const sharpEdge = await sharp(big).threshold(175).png().toBuffer(); // its own step: sharp would threshold before blurring
await sharp(sharpEdge).resize(1024, 1024).toColourspace('srgb').removeAlpha().png().toFile(join(ROOT, 'docs', 'brand', 'meta', 'simplexit-1024.png'));
console.log('docs/brand/meta/simplexit-1024.png', 1024);
