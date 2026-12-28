// This platform's rules as tests. Each rule from @simplexit/guards proves it catches its own sample before "none found"
// is believed; the checks written here carry their own control.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { constructorBoundary, envBoundary, importBoundary, runRule, RULES, unknownNames, walk } from '@simplexit/guards';
import { iconNames, checkNav, registerIcons } from '@simplexit/admin-ui';
import { ENV } from '../../lib/env.js';
import { F } from '../../lib/features.js';
import { ROLES } from '../../lib/platform.js';
import { STRIPE_CALLS } from '../../lib/stripe.js';
import { articles } from '../../lib/guide.js';
import { ledgerProblems } from '../../scripts/migrate.js';
import { NAV, GROUPS } from '../../web/assets/js/nav.js';
import { CONSOLE_NAV } from '../../web/assets/js/console-nav.js';
import { ICONS } from '../../web/assets/js/icon-paths.js';

const ROOT = new URL('../../', import.meta.url).pathname;
const read = (/** @type {string} */ p) => readFileSync(ROOT + p, 'utf8');
const files = walk(ROOT, { skip: ['node_modules', '.git', '.dev-db', 'test', 'e2e'] });
const web = files.filter((f) => f.rel.startsWith('web/'));
const server = files.filter((f) => !f.rel.startsWith('web/'));
const none = (/** @type {string[]} */ found, /** @type {string} */ why) => assert.deepEqual(found, [], why);

test('settings are read only in lib/env.js', () => none(runRule(envBoundary('EXC_', ['lib/env.js', 'scripts/dev.js']), files), 'use env()'));
test('only lib/db.js builds database clients', () => none(runRule(constructorBoundary(['new Pool', 'new pg.Pool', 'new Client', 'new pg.Client'], ['lib/db.js']), files), 'use tenantDb or platformQuery'));
test('only lib/stripe.js imports the Stripe SDK', () => none(runRule(importBoundary('stripe', ['lib/stripe.js']), files), 'use lib/stripe.js'));
test('no native dialogs, no parsed HTML, no emoji', () => {
  none(runRule(RULES.noNativeDialogs, web), 'use the kit dialogs');
  none(runRule(RULES.noInnerHtml, web), 'use h()');
  none(runRule(RULES.noEmoji, [...files, ...walk(ROOT, { exts: ['.md', '.css', '.html'], skip: ['node_modules', '.git', '.dev-db', 'docs/standards'] })]), 'use a line icon');
});
test('lib/logic is pure: no clock of its own', () => none(runRule(RULES.noDateNowInLogic, files.filter((f) => f.rel.startsWith('lib/logic/'))), 'take now as an input'));

test('only these files may ask the database across tenants', () => {
  // Every one is work that really is about the platform or about proving who someone is. A feature's file never joins it:
  // a feature uses req.db.
  const ALLOW = ['app.js', 'lib/audit.js', 'lib/db.js', 'lib/domains.js', 'lib/email.js', 'lib/registry.js', 'lib/stripe.js', 'lib/telemetry.js', 'middleware/auth.js', 'routes/admin.js',
    'routes/auth.js', 'routes/console.js', 'scripts/dev.js', 'scripts/grant-admin.js', 'scripts/migrate.js'];
  const re = /\bplatform(Query|Tx|Session)\b/;
  assert.match("platformQuery('select 1')", re, 'control');
  assert.deepEqual(server.filter((f) => re.test(f.text)).map((f) => f.rel).sort(), [...ALLOW].sort());
  // In the tenant admin's routes the unscoped door touches the platform's own tables only, never tenant data.
  const bad = (/** @type {string} */ s) => [...s.matchAll(/platformQuery\(\s*(['"`])([\s\S]*?)\1/g)].filter((m) => /\bpublic\./.test(m[2]));
  assert.equal(bad("platformQuery('select * from public.updates')").length, 1, 'control');
  assert.equal(bad(read('routes/admin.js')).length, 0, 'tenant data goes through req.db');
});

test('every feature named in code is in the registry', () => {
  assert.equal(unknownNames([{ path: '', rel: 'x', text: "featureOn(t, 'nope')" }], F.KEYS).length, 1, 'control');
  none(unknownNames(files, F.KEYS), 'add it to lib/features.js');
  for (const n of NAV) if (n.feature) assert.ok(F.KEYS.includes(n.feature), n.key);
});

test('every Stripe call is on the list', () => {
  const used = [...read('lib/stripe.js').matchAll(/\.call\(\s*'([\w.]+)'/g)].map((m) => m[1]);
  assert.ok(used.length, 'control');
  assert.deepEqual([...new Set(used)].sort(), [...STRIPE_CALLS].sort());
});

test('every menu entry has its page, its icon, its description and its guide article', () => {
  registerIcons(ICONS);
  none(checkNav(NAV, { icons: iconNames(), groups: GROUPS.map((g) => g.key) }), 'the nav registry');
  for (const n of [...NAV, ...CONSOLE_NAV]) assert.ok(iconNames().includes(n.icon) && n.desc && n.label, n.key);
  for (const n of NAV) {
    assert.match(read(`web/assets/js/admin/${n.key}.js`), new RegExp(`adminPage\\('${n.key}'`));
    assert.ok(existsSync(`${ROOT}docs/guide/${n.key}.md`), `docs/guide/${n.key}.md`);
    if (n.roles) assert.ok(/** @type {readonly string[]} */ (ROLES).includes(n.roles), n.key);
  }
  for (const n of CONSOLE_NAV) assert.match(read(`web/assets/js/console/${n.key}.js`), new RegExp(`consolePage\\('${n.key}'`));
  assert.equal(articles('The Tenant').length, NAV.length);
});

test('pages carry no colours of their own', () => {
  const css = read('web/assets/css/app.css') + read('web/assets/css/site.css');
  const re = /#[0-9a-f]{3,8}\b/i;
  assert.match('color: #ff5500', re, 'control');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), re);
});

test('render.yaml lists every setting', () => {
  const listed = [...read('render.yaml').matchAll(/key: (EXC_\w+)/g)].map((m) => m[1]);
  for (const name of Object.values(ENV)) assert.ok(listed.includes(name), `${name} is missing from render.yaml`);
  for (const name of listed) assert.ok(Object.values(ENV).includes(name) || name.startsWith('EXC_STRIPE_'), `${name} is in render.yaml but nothing reads it`);
  const steps = read('docs/OWNER-STEPS.md');
  for (const name of listed) assert.ok(steps.includes(name), `${name} is missing from docs/OWNER-STEPS.md`);
});

test('migrations are append-only', () => none(ledgerProblems(), 'add the next number instead of editing'));
