import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { walk, runRule, RULES, envBoundary, importBoundary, constructorBoundary, unknownNames, stripComments, hexColour } from '../index.js';

const file = (rel, text) => ({ path: rel, rel, text });

test('every built-in rule catches its control and spares its clean sample', () => {
  for (const r of [...Object.values(RULES), hexColour, envBoundary('TS_', ['lib/db.js']), importBoundary('stripe', ['lib/stripe.js']), constructorBoundary(['new Pool', 'createClient'], ['lib/db.js'])]) {
    assert.deepEqual(runRule(r, [file('a.js', r.control)]).length, 1, `${r.name} control`);
    if (r.clean) assert.deepEqual(runRule(r, [file('a.js', r.clean)]), [], `${r.name} clean`);
  }
});

test('a rule that cannot catch its control throws instead of passing', () => {
  assert.throws(() => runRule({ name: 'broken', why: '', re: /never-matches-xyz/, control: 'something' }, []), /does not catch its own control/);
  assert.throws(() => runRule({ name: 'greedy', why: '', re: /./, control: 'a', clean: 'b' }, []), /catches its clean sample/);
});

test('allow lists and comments', () => {
  const env = envBoundary('TS_', ['lib/db.js']);
  const files = [file('lib/db.js', 'const u = process.env.TS_DB_URL;'), file('lib/x.js', "// process.env.TS_DB_URL is read in db.js\nconst k = process.env['TS_KEY'];")];
  assert.deepEqual(runRule(env, files), ["lib/x.js:2: const k = process.env['TS_KEY'];"]);
  assert.equal(runRule(RULES.noNativeDialogs, [file('a.js', '/* never call alert(x) */ ok();')]).length, 0);
  assert.equal(runRule(RULES.noNativeDialogs, [file('a.js', '/* never call alert(x) */ ok();')], { comments: true }).length, 1);
  assert.equal(stripComments("const u = 'https://x.y'; // note").trim(), "const u = 'https://x.y';");
});

test('import boundary covers import, require and dynamic import, not look-alikes', () => {
  const r = importBoundary('@anthropic-ai/sdk', ['lib/ai.js']);
  const files = [
    file('lib/ai.js', "import A from '@anthropic-ai/sdk';"),
    file('a.js', "const A = require('@anthropic-ai/sdk');"),
    file('b.js', "const A = await import('@anthropic-ai/sdk/resources');"),
    file('c.js', "import x from '@anthropic-ai/sdk-extra';"),
  ];
  assert.deepEqual(runRule(r, files).map((x) => x.split(':')[0]), ['a.js', 'b.js']);
});

test('unknownNames finds switch names a registry lacks', () => {
  const files = [file('r.js', "if (featureOn(req.tenant, 'social')) {}\nrequireFeature('nope');\n// featureOn(t, 'commented')")];
  assert.deepEqual(unknownNames(files, ['social']), ['r.js: nope']);
});

test('walk skips node_modules and reads forward-slash paths', () => {
  const root = mkdtempSync(join(tmpdir(), 'guards-'));
  mkdirSync(join(root, 'lib')); mkdirSync(join(root, 'node_modules'));
  writeFileSync(join(root, 'lib', 'a.js'), 'x'); writeFileSync(join(root, 'node_modules', 'b.js'), 'y'); writeFileSync(join(root, 'c.css'), 'z');
  assert.deepEqual(walk(root).map((f) => f.rel), ['lib/a.js']);
  assert.deepEqual(walk(root, { exts: ['.css'] }).map((f) => f.rel), ['c.css']);
});
