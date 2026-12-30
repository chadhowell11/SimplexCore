// Repo rules as tests. Each guard has a positive control: its pattern is shown to catch a sample before it is
// trusted to report "none found".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { walk, rel, read, ROOT } from '../helpers/files.js';
import { NAV } from '../../console/js/nav.js';

// Tests (the root's and each package's) aren't product code, and template/ is another platform's code with its own guards.
const js = walk(ROOT, ['.js']).filter((p) => !/(^|\/)test\/|^template\//.test(rel(p)));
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
  const imp = read(join(ROOT, 'lib', 'presence-import.js'));
  assert.match(imp, /readOnly\(pool/, 'the baseline import reads through readOnly');
  assert.doesNotMatch(imp, /pool\.query\(|IMPORT_PRODUCT\)\.query/, 'no direct query on a platform pool');
  for (const p of walk(join(ROOT, 'setup'), ['.sql'])) {
    const s = read(p).replace(/--[^\n]*/g, '');
    assert.doesNotMatch(s, /grant\s+(insert|update|delete|truncate|all)/i, `${rel(p)} grants only select`);
    assert.match(s, /default_transaction_read_only = on/, `${rel(p)} makes the role read-only`);
  }
});

// OwnHealth holds health information (HIPAA). Since D21 its script may expose one row of counts and nothing else: one
// view, simplexcore.activity, reading only public.users, whose every output column is a count. No directory, no names,
// no store (protocols, journals, labs), and never a feed key or a Presence link.
function countsOnlyProblems(sql) {
  const s = sql.replace(/--[^\n]*/g, '').toLowerCase();
  const problems = [];
  const views = [...s.matchAll(/create\s+(?:or\s+replace\s+)?view\s+([\w.]+)/g)].map((m) => m[1]);
  if (views.join() !== 'simplexcore.activity') problems.push(`views: ${views.join(', ')}`);
  const grants = [...s.matchAll(/grant\s+select\s+on\s+([^;]+?)\s+to/g)].map((m) => m[1].trim());
  if (grants.join() !== 'simplexcore.activity') problems.push(`grants: ${grants.join(', ')}`);
  const sources = [...s.matchAll(/\b(?:from|join)\s+([a-z_][\w.]*)/g)].map((m) => m[1]).filter((t) => !['seen', 'pg_roles', 'public'].includes(t));
  if (sources.some((t) => t !== 'public.users')) problems.push(`reads from: ${sources.join(', ')}`);
  const v = s.slice(s.indexOf('create or replace view simplexcore.activity'));
  const body = v.slice(0, v.indexOf(';'));
  const finalSelect = body.slice(body.lastIndexOf('select'));
  const cols = finalSelect.replace(/^select/, '').split(/\bas\s+\w+\s*,?/).map((x) => x.trim()).filter((x) => x && !x.startsWith('from'));
  if (!cols.length || cols.some((c) => !/^count\(\*\)/.test(c))) problems.push(`non-count columns: ${cols.join(' | ')}`);
  for (const word of ['email', 'name', 'store', 'lab', 'journal', 'coach', 'group', 'sex']) {
    if (new RegExp(`\\b${word}`).test(s)) problems.push(`mentions ${word}`);
  }
  const userCols = [...s.matchAll(/\bu\.(\w+)/g)].map((m) => m[1]).filter((c) => !['created_at', 'last_login_at', 'metadata'].includes(c));
  if (userCols.length) problems.push(`reads users columns: ${userCols.join(', ')}`);
  const metaKeys = [...s.matchAll(/metadata->>?'(\w+)'/g)].map((m) => m[1]).filter((k) => k !== 'lastactiveat');
  if (metaKeys.length) problems.push(`reads metadata keys: ${metaKeys.join(', ')}`);
  return problems;
}

test('OwnHealth (HIPAA) gets counts only: one view of counts over users, no directory, no feed key (D21)', () => {
  const setup = (f) => readFileSync(new URL(`../../setup/${f}`, import.meta.url), 'utf8');
  assert.ok(countsOnlyProblems(setup('restful.sql')).length > 0, 'control: a directory script fails the counts-only check');
  assert.ok(countsOnlyProblems(setup('ownhealth.sql').replace('count(*)::int                                                     as users_total', 'max(u.email) as users_total')).length > 0,
    'control: a non-count column is caught');
  assert.ok(countsOnlyProblems(setup('ownhealth.sql').replace("u.metadata->>'lastActiveAt' ~", "u.metadata->>'labs' ~")).length > 0,
    'control: another metadata key is caught');
  assert.deepEqual(countsOnlyProblems(setup('ownhealth.sql')), []);
  const render = readFileSync(new URL('../../render.yaml', import.meta.url), 'utf8');
  assert.match(render, /SXC_READER_RESTFUL/, 'positive control: reader variables are listed here');
  assert.doesNotMatch(render, /SXC_FEED_KEY_OWNHEALTH/);
  const store = read(join(ROOT, 'lib', 'presence-store.js'));
  assert.match(store, /data_scope !== 'directory'\) throw new HttpError\(409, 'PRODUCT_HEALTH_ONLY'/, 'only a directory platform can be linked to a Presence scan');
});

// Telemetry (D27): platforms may send counts, and that is all they may send. No column could hold a person, an address
// or a moment in time, and the key is checked before the body is read.
function personalColumns(sql) {
  const s = sql.replace(/--[^\n]*/g, '').toLowerCase();
  const daily = s.slice(s.indexOf('create table if not exists core.telemetry_daily'));
  return [...daily.slice(0, daily.indexOf(');')).matchAll(/^\s+([a-z_]+)\s+(text|date|bigint|timestamptz|inet|uuid|jsonb)/gm)].map((m) => m[1])
    .filter((c) => !['product_key', 'tenant_id', 'surface', 'day', 'event', 'page', 'action', 'item', 'source', 'device', 'role', 'n', 'units'].includes(c));
}
test('telemetry stores counts only, takes them only with a key, and never offers OwnHealth one (D27)', () => {
  const sql = read(join(ROOT, 'migrations', '0007_telemetry.sql'));
  assert.deepEqual(personalColumns(sql.replace("  role        text not null default '',", "  role        text not null default '',\n  visitor     inet,")), ['visitor'], 'control');
  assert.deepEqual(personalColumns(sql), []);
  const routes = [...read(join(ROOT, 'routes', 'collect.js')).matchAll(/r\.(post|put|get|patch|delete)\('([^']+)', (\w+), (express\.json)?/g)];
  assert.equal(routes.length, 2);
  for (const m of routes) { assert.equal(m[3], 'requireTrafficKey', m[2]); assert.ok(m[4], `${m[2]}: the body is parsed after the key`); }
  assert.match(read(join(ROOT, 'app.js')), /app\.use\('\/collect', collectRoutes\(\)\);/, 'no body parser in front of the collector');
  assert.doesNotMatch(read(join(ROOT, 'render.yaml')), /SXC_TRAFFIC_KEY_OWNHEALTH/);
});
test('Results never changes the Presence Score: the scoring code knows nothing of telemetry (D27)', () => {
  const re = /telemetry|traffic/i;
  assert.match("import { siteReport } from '../telemetry/report.js';", re, 'control');
  assert.deepEqual(walk(join(ROOT, 'lib', 'logic', 'presence'), ['.js']).filter((p) => re.test(read(p))).map(rel), []);
});

// Scan requests (D38): the key comes before the body, and no column could hold a person.
test('a platform asks for a scan with its key first, and a request holds a business, never a person (D38)', () => {
  const feed = read(join(ROOT, 'routes', 'feed.js'));
  const writes = [...feed.matchAll(/r\.(?:post|put|patch|delete)\('([^']+)', (\w+), (express\.json)?/g)];
  assert.deepEqual(writes.map((m) => [m[1], m[2], Boolean(m[3])]), [['/v1/presence/:product/requests', 'requireFeedKey', true]]);
  assert.match(read(join(ROOT, 'app.js')), /app\.use\('\/feed', feedRoutes\(\)\);/, 'no body parser in front of the feed');
  const personal = (sql) => [...sql.replace(/--[^\n]*/g, '').matchAll(/^\s+(\w*(?:email|phone|contact|person|owner|ip|agent)\w*)\s+(?:text|inet|jsonb)/gm)].map((m) => m[1]);
  const sql = read(join(ROOT, 'migrations', '0010_presence_requests.sql'));
  assert.deepEqual(personal(sql.replace('  city         text', '  email        text,\n  city         text')), ['email'], 'control');
  assert.deepEqual(personal(sql), []);
});

// Meta (D31): one file talks to Meta, a platform's key is checked before a body is read, a token is only stored
// sealed, a post's words are never stored, and OwnHealth is never offered a key.
test('only lib/meta.js calls Meta (D31)', () => {
  const re = /graph\.facebook\.com|rupload\.facebook\.com|graph\.instagram\.com|\/dialog\/oauth/;
  assert.match("fetch('https://graph.facebook.com/v27.0/me')", re, 'control');
  assert.deepEqual(js.filter((p) => rel(p) !== 'lib/meta.js' && re.test(read(p))).map(rel), []);
});
test('Meta: the key comes before the body, tokens are stored sealed, words are not stored, never OwnHealth (D31)', () => {
  const routes = read(join(ROOT, 'routes', 'meta.js'));
  assert.match(routes, /r\.use\('\/v1\/:product\/:tenant', requireMetaKey,/);
  assert.match(read(join(ROOT, 'app.js')), /app\.use\('\/meta', metaRoutes\(deps\.meta\)\);/, 'no body parser in front of it');
  const badColumns = (sql) => [...sql.replace(/--[^\n]*/g, '').matchAll(/^\s+([a-z_]+)\s+(?:text|jsonb|bytea)/gm)].map((m) => m[1]).filter((c) => (/token/.test(c) && !/_enc$/.test(c)) || /message|caption|words|photo|video|image/.test(c));
  const sql = read(join(ROOT, 'migrations', '0008_meta.sql'));
  assert.deepEqual(badColumns(sql.replace('  page_name      text,', '  page_name      text,\n  page_token     text,\n  message        text,')), ['page_token', 'message'], 'control');
  assert.deepEqual(badColumns(sql), []);
  assert.doesNotMatch(read(join(ROOT, 'render.yaml')), /SXC_META\w*_OWNHEALTH/);
});

// Google Business Profile (D55): the same rules as Meta, and Google's own: reviews are never stored, and nothing shows on
// a profile unless the platform says a person approved it.
test('only lib/google-business.js calls Google Business Profile or Google\'s sign-in (D55)', () => {
  const re = /mybusiness\w*\.googleapis\.com|businessprofile\w*\.googleapis\.com|oauth2\.googleapis\.com|accounts\.google\.com/;
  assert.match("fetch('https://mybusiness.googleapis.com/v4/accounts')", re, 'control');
  assert.deepEqual(js.filter((p) => rel(p) !== 'lib/google-business.js' && re.test(read(p))).map(rel), []);
});
test('Google: the key comes before the body, writes need approval, permissions are stored sealed, reviews and words are not stored, never OwnHealth (D55)', () => {
  const routes = read(join(ROOT, 'routes', 'google.js'));
  assert.match(routes, /r\.use\('\/v1\/:product\/:tenant', requireGbpKey,/);
  assert.match(read(join(ROOT, 'app.js')), /app\.use\('\/gbp', googleRoutes\(\)\);/, 'no body parser in front of it');
  const unapproved = (src) => [...src.matchAll(/v1\.(post|put|patch)\('([^']+)'(.*)/g)].filter((m) => !/^\/(connect|location)/.test(m[2]) && !/^, json, approved,/.test(m[3])).map((m) => m[2]);
  assert.deepEqual(unapproved(routes.replace("'/hours', json, approved,", "'/hours', json,")), ['/hours'], 'control');
  assert.deepEqual(unapproved(routes), []);
  const badColumns = (sql) => [...sql.replace(/--[^\n]*/g, '').matchAll(/^\s+([a-z_]+)\s+(?:text|jsonb|bytea)/gm)].map((m) => m[1]).filter((c) => (/token|refresh/.test(c) && !/_enc$/.test(c)) || /message|summary|words|photo|review|comment|reply|email/.test(c));
  const sql = read(join(ROOT, 'migrations', '0016_google_business.sql'));
  assert.deepEqual(badColumns(sql.replace('  title        text,', '  title        text,\n  refresh      text,\n  review       text,')), ['refresh', 'review'], 'control');
  assert.deepEqual(badColumns(sql), []);
  assert.doesNotMatch(read(join(ROOT, 'render.yaml')), /SXC_GBP\w*_OWNHEALTH/);
});
