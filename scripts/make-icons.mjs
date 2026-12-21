// Makes the home-screen icons from console/icon.svg (UI-UX-STANDARD §6.7): square PNGs with no transparency, since iOS
// shows transparency as black. Run after changing the SVG: `node scripts/make-icons.mjs`. The PNGs are committed.
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONSOLE = join(dirname(fileURLToPath(import.meta.url)), '..', 'console');
const svg = readFileSync(join(CONSOLE, 'icon.svg'));
const OUT = { 'apple-touch-icon.png': 180, 'icon-192.png': 192, 'icon-512.png': 512 };
for (const [file, size] of Object.entries(OUT)) {
  await sharp(svg, { density: 300 }).resize(size, size).flatten({ background: '#ffffff' }).removeAlpha().png().toFile(join(CONSOLE, file));
  console.log(file, size);
}
