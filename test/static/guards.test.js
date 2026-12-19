// Repo rules as tests. Each guard has a positive control: its pattern is shown to catch a sample before it is
// trusted to report "none found".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { walk, rel, read, ROOT } from '../helpers/files.js';
import { NAV } from '../../console/js/nav.js';

const js = walk(ROOT, ['.js']).filter((p) => !/(^|\/)test\//.test(rel(p))); // tests (the root's and each package's) aren't product code
const consoleJs = js.filter((p) => rel(p).startsWith('console/'));

test('SXC_* env vars are read only in lib/env.js', () => {
  const re = /process\.env\.SXC_|process\.env\[['"`]SXC_/;
  assert.match("const x = process.env.SXC_DATABASE_URL", re, 'control');
  const bad = js.filter((p) => rel(p) !== 'lib/env.js' && re.test(read(p))).map(rel);
  assert.deepEqual(bad, []);
});

test('only lib/db.js builds database clients', () => {
  const re = /new\s+(pg\.)?(Pool|Client)\s*\(/;
  assert.match('const p = new pg.Pool({})', re, 'control');
  const bad = js.filter((p) => rel(p) !== 'lib/db.js' && re.test(read(p))).map(rel);
  assert.deepEqual(bad, []);
});

test('only lib/ai.js imports the Anthropic SDK, and every call there is reserved against a budget first (D11)', () => {
  const re = /from\s+['"]@anthropic-ai\/sdk|require\(\s*['"]@anthropic-ai\/sdk/;
  assert.match("import Anthropic from '@anthropic-ai/sdk';", re, 'control');
  assert.deepEqual(js.filter((p) => rel(p) !== 'lib/ai.js' && re.test(read(p))).map(rel), []);
  const ai = read(join(ROOT, 'lib', 'ai.js'));
  assert.ok(ai.indexOf('await reserve(') > -1 && ai.indexOf('await reserve(') < ai.indexOf('messages.create('), 'reserve before the call');
});

test('only lib/presence.js calls Google (Places and PageSpeed) (D11)', () => {
  const re = /places\.googleapis\.com|pagespeedonline/;
  assert.match("fetch('https://places.googleapis.com/v1/places')", re, 'control');
  assert.deepEqual(js.filter((p) => rel(p) !== 'lib/presence.js' && re.test(read(p))).map(rel), []);
});

test('no native alert, confirm or prompt in the console', () => {
  const re = /(^|[^.\w])(window\.)?(alert|confirm|prompt)\s*\(/m;
  assert.match('if (confirm("x")) {}', re, 'control');
  assert.doesNotMatch('await confirmDialog("x")', re, 'a branded dialog is fine');
  const bad = consoleJs.filter((p) => re.test(read(p))).map(rel);
  assert.deepEqual(bad, []);
});

test('console pages never put text into innerHTML (platform data is untrusted); icons.js is the one fixed-markup exception', () => {
  const re = /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(/;
  assert.match('el.innerHTML = name', re, 'control');
  const bad = consoleJs.filter((p) => rel(p) !== 'console/js/icons.js' && re.test(read(p))).map(rel);
  assert.deepEqual(bad, []);
});

test('no emoji anywhere in the console', () => {
  const re = /\p{Extended_Pictographic}/u;
  assert.match('Ready \u{1F680}', re, 'control');
  const bad = walk(join(ROOT, 'console'), ['.js', '.html', '.css']).filter((p) => re.test(read(p))).map(rel);
  assert.deepEqual(bad, []);
});

test('every nav entry has its page, and the page calls initPage with its own key', () => {
  for (const n of NAV) {
    const name = n.href === '/' ? 'index' : n.href.slice(1);
    assert.ok(existsSync(join(ROOT, 'console', `${name}.html`)), `${name}.html`);
    const src = read(join(ROOT, 'console', 'js', 'pages', `${name}.js`));
    assert.match(src, new RegExp(`initPage\\('${n.key}'`), `${name}.js calls initPage('${n.key}')`);
  }
});

test('console pages load only same-origin scripts and styles (the CSP allows nothing else)', () => {
  for (const p of walk(join(ROOT, 'console'), ['.html'])) {
    const s = read(p);
    assert.doesNotMatch(s, /<script(?![^>]*\bsrc="\/)[^>]*>/, `${rel(p)}: inline or external script`);
    assert.doesNotMatch(s, /\sstyle="/, `${rel(p)}: inline style`);
    assert.doesNotMatch(s, /\son[a-z]+="/, `${rel(p)}: inline handler`);
  }
});

test('SimplexCore never writes to a platform: the reader is only used inside readOnly()', () => {
  const src = read(join(ROOT, 'lib', 'monitor.js'));
  const uses = [...src.matchAll(/readOnly\(pool/g)].length;
  assert.ok(uses >= 2, 'both reads go through readOnly');
  assert.doesNotMatch(src, /pool\.query\(/, 'no direct query on a platform pool');
  for (const p of walk(join(ROOT, 'setup'), ['.sql'])) {
    const s = read(p).replace(/--[^\n]*/g, '');
    assert.doesNotMatch(s, /grant\s+(insert|update|delete|truncate|all)/i, `${rel(p)} grants only select`);
    assert.match(s, /default_transaction_read_only = on/, `${rel(p)} makes the role read-only`);
  }
});

test('OwnHealth (health-only, HIPAA) has no setup script and no reader variable anywhere', () => {
  const setups = readdirSync(new URL('../../setup/', import.meta.url));
  assert.ok(setups.includes('restful.sql'), 'positive control: setup scripts are where we look');
  assert.ok(!setups.some((f) => /ownhealth/i.test(f)), 'a setup script for OwnHealth');
  const render = readFileSync(new URL('../../render.yaml', import.meta.url), 'utf8');
  assert.match(render, /SXC_READER_RESTFUL/, 'positive control: reader variables are listed here');
  assert.doesNotMatch(render, /SXC_READER_OWNHEALTH/);
});
