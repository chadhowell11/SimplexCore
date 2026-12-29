// @ts-check
// The home-screen and browser-tab icon (UI-UX-STANDARD §6.7): the first letter of the name, white or black, on the
// tenant's colour. A square with no transparency, because iOS shows transparency as black. The letters are drawn here as
// lines, so the picture is the same on a server with no fonts. A name that starts with anything else gets a plain mark.
import sharp from 'sharp';
import { inkOn } from './logic/colour.js';
import { PLATFORM } from './platform.js';

/** Capital letters and digits as strokes, in a box from 7 to 17 across and 5 to 19 down. */
export const LETTERS = Object.freeze(/** @type {Record<string, string>} */ ({
  A: 'M6.5 19 12 5l5.5 14M8.5 14h7', B: 'M8 5v14h4.8a3.7 3.7 0 0 0 0-7.4H8m0 0h4.2a3.3 3.3 0 0 0 0-6.6H8', C: 'M17 7.6A6.2 7 0 1 0 17 16.4',
  D: 'M7.5 5v14h3.5a6 7 0 0 0 0-14z', E: 'M16 5H8v14h8M8 12h7', F: 'M16 5H8v14M8 12h7', G: 'M17 7.6A6.2 7 0 1 0 17.6 12.6H12.8',
  H: 'M7 5v14M17 5v14M7 12h10', I: 'M12 5v14', J: 'M15 5v9.6a4.2 4.2 0 0 1-8.2 1.2', K: 'M8 5v14M16.5 5 8 13.5M11 10.8 17 19', L: 'M8.5 5v14h8',
  M: 'M6 19V5l6 9 6-9v14', N: 'M7 19V5l10 14V5', O: 'M12 5a6 7 0 1 0 0 14 6 7 0 0 0 0-14z', P: 'M8 19V5h4.6a4 4 0 0 1 0 8H8',
  Q: 'M12 5a6 7 0 1 0 0 14 6 7 0 0 0 0-14zM13.5 15l4 4.5', R: 'M8 19V5h4.6a4 4 0 0 1 0 8H8M12.5 13 17 19', S: 'M16.2 7.6C15.4 6 13.9 5 12 5c-2.4 0-4.2 1.4-4.2 3.4 0 4.8 8.6 2.4 8.6 7.1 0 2.1-1.9 3.5-4.4 3.5-2.1 0-3.9-1-4.7-2.8',
  T: 'M6.5 5h11M12 5v14', U: 'M7 5v9a5 5 0 0 0 10 0V5', V: 'M6.5 5 12 19l5.5-14', W: 'M5 5l3.5 14L12 8l3.5 11L19 5', X: 'M7 5l10 14M17 5 7 19', Y: 'M6.5 5l5.5 7 5.5-7M12 12v7', Z: 'M7 5h10L7 19h10',
  0: 'M12 5a4.8 7 0 1 0 0 14 4.8 7 0 0 0 0-14z', 1: 'M9 8l3.5-3v14', 2: 'M8 8.6A4.1 3.9 0 1 1 15.4 11L7.8 19h8.8', 3: 'M8 5h8l-4.6 5.6a4.2 4.2 0 1 1-3.8 6.2', 4: 'M14.5 19V5L7 15h10.5',
  5: 'M16 5H9l-.8 6.2a4.3 4.3 0 1 1-.4 6', 6: 'M14.8 5 9 11.6a4.4 4.4 0 1 0 1-.8', 7: 'M7.5 5h9.5l-6 14', 8: 'M12 11.4a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zm0 0a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z', 9: 'M9.2 19 15 12.4a4.4 4.4 0 1 0-1 .8',
}));
const PLAIN = 'M12 6l6 6-6 6-6-6z';

/** @param {{ name: string, accent?: string | null }} o */
const look = ({ name, accent }) => {
  const letter = String(name).normalize('NFD').slice(0, 1).toUpperCase();
  const ground = /^#[0-9a-f]{6}$/.test(accent || '') ? String(accent) : PLATFORM.accent;
  return { ground, path: Object.hasOwn(LETTERS, letter) ? LETTERS[letter] : PLAIN };
};
/** @param {{ name: string, accent?: string | null }} o @param {number} [round] corner radius on the 24 px grid; none on a home screen, which rounds it itself */
export const iconSvg = (o, round = 0) => {
  const { ground, path } = look(o);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="${round}" fill="${ground}"/><g transform="translate(12 12) scale(.82) translate(-12 -12)"><path d="${path}" fill="none" stroke="${inkOn(ground)}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
};

const made = /** @type {Map<string, Promise<Buffer>>} */ (new Map());
/** @param {{ name: string, accent?: string | null }} o @param {number} size */
export function iconPng(o, size) {
  const svg = iconSvg(o), key = `${size} ${svg}`;
  let png = made.get(key);
  if (!png) {
    if (made.size >= 200) made.clear();
    png = sharp(Buffer.from(svg), { density: 72 * (size / 24) }).resize(size, size).flatten({ background: look(o).ground }).png().toBuffer();
    made.set(key, png);
    png.catch(() => made.delete(key));
  }
  return png;
}

/**
 * What the phone calls it, and where it opens. `display: browser` on purpose (D3): the staff area opens in the browser
 * with the sign-in the person already has, and a link in an email opens the same place.
 * @param {{ name: string, accent?: string | null }} o @param {string} start
 */
export const manifest = (o, start) => ({
  name: o.name, short_name: [...o.name].length <= 12 ? o.name : [...o.name].slice(0, 12).join('').trim(), start_url: start, scope: '/', display: 'browser',
  background_color: look(o).ground, theme_color: look(o).ground,
  icons: [192, 512].map((s) => ({ src: `/icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any' })),
});
