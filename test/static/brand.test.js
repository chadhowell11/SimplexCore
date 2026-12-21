// The SimplexIT mark (D22): one traced path, used in the console header and sign-in (icons.js), the favicon and the
// committed brand file. A copy that drifts from the others fails here; the "S" letter tile it replaced must not return.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read } from '../helpers/files.js';

const pathOf = (src) => (src.match(/MARK_PATH = '([^']+)'/) || src.match(/ d="([^"]+)"/) || [])[1];

test('the mark is the same path in the brand file, the favicon and icons.js', () => {
  const brand = pathOf(read('docs/brand/simplexit-mark.svg'));
  assert.ok(brand && brand.length > 1000, 'brand file has the traced mark');
  assert.equal(pathOf(read('console/icon.svg')), brand, 'favicon');
  assert.equal(pathOf(read('console/js/icons.js')), brand, 'icons.js MARK_PATH');
  // Positive control: a changed path is caught.
  assert.notEqual(pathOf(read('console/icon.svg').replace(/M/, 'M1')), brand);
});

/** Places that build the old letter tile: a span with class "mark" holding the text 'S'. */
export function letterTiles(src) { return [...src.matchAll(/class: 'mark'[^)]*\}, 'S'\)/g)].length; }

test('the header and sign-in use brandMark(), never the old letter tile', () => {
  assert.equal(letterTiles("h('span', { class: 'mark', 'aria-hidden': 'true' }, 'S')"), 1, 'control');
  for (const f of ['console/js/shell.js', 'console/js/pages/login.js']) {
    const src = read(f);
    assert.equal(letterTiles(src), 0, f);
    assert.match(src, /brandMark\(\)/, f);
  }
});
