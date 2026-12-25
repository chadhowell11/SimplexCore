// Makes the console's icons. Run after changing the mark: `node scripts/make-icons.mjs`. The results are committed.
// - Home screen and app (D35; UI-UX-STANDARD §3.3, §6.7): the mark black on black with a lit edge, drawn by
//   simplexcore-icon.mjs. Square PNGs with no transparency, since iOS shows transparency as black.
// - Browser tab (D39): the same black tile, drawn for 16 to 32 px, with a hairline border on a dark tab bar so it doesn't
//   vanish into it. favicon.svg holds both and switches itself (D26); the two PNGs are for browsers that don't show SVG
//   favicons, and console/js/head.js picks between them. After changing them, raise ?v= on the favicon links and in
//   head.js: browsers hold on to a tab icon.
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

// The tab icon is a vector: at this size the edge light is a plain stroke, wide and bright enough to be one pixel at 16 px.
// `border` is the tile's own hairline.
const tab = (css) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <style>${css}</style>
  <defs>
    <linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#212121"/><stop offset="1" stop-color="#0e0e0e"/></linearGradient>
    <linearGradient id="e" gradientUnits="userSpaceOnUse" x1="25" y1="0" x2="99" y2="115"><stop offset="0" stop-color="#e8e8e8"/><stop offset="1" stop-color="#a8a8a8"/></linearGradient>
  </defs>
  <rect x="2" y="2" width="124" height="124" rx="28" fill="url(#t)" stroke-width="4"/>
  <g transform="translate(64 64) scale(.92) translate(-62 -57.5)"><path fill="#1a1a19" stroke="url(#e)" stroke-width="5" stroke-linejoin="round" d="${path}"/></g>
</svg>
`;
const BORDER = { light: '#0e0e0e', dark: '#5a5a5a' };
writeFileSync(join(CONSOLE, 'favicon.svg'), tab(`rect{stroke:${BORDER.light}}@media (prefers-color-scheme:dark){rect{stroke:${BORDER.dark}}}`));
console.log('favicon.svg');
for (const [mode, border] of Object.entries(BORDER)) {
  await sharp(Buffer.from(tab(`rect{stroke:${border}}`)), { density: 300 }).resize(64, 64).png().toFile(join(CONSOLE, `favicon-${mode}.png`));
  console.log(`favicon-${mode}.png`, 64);
}

// The Meta app's icon (D31): 1024 square, on white, no transparency and nothing of Meta's. The mark was traced from a small
// logo, so at this size its edges are smoothed (blur, then a hard edge, at four times the size). Each platform's own icon is
// its mark at the same size (docs/brand/meta/).
const meta = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -18.5 152 152"><path fill="#1d1d1b" d="${path}"/></svg>`;
const big = await sharp(Buffer.from(meta), { density: 1900 })
  .resize(4096, 4096).flatten({ background: '#ffffff' }).greyscale().blur(18).png().toBuffer();
const sharpEdge = await sharp(big).threshold(175).png().toBuffer(); // its own step: sharp would threshold before blurring
await sharp(sharpEdge).resize(1024, 1024).toColourspace('srgb').removeAlpha().png().toFile(join(ROOT, 'docs', 'brand', 'meta', 'simplexit-1024.png'));
console.log('docs/brand/meta/simplexit-1024.png', 1024);
