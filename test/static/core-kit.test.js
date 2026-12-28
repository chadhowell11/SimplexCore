// The Core Kit's own rules (D17). Packages are imported by platforms with live users, so each one stays small and
// predictable: no environment reads, no dependencies, no database clients, nothing outside its own folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ROOT } from '../helpers/files.js';
import { walk, runRule, RULES, constructorBoundary } from '../../packages/guards/index.js';

const PKGS = join(ROOT, 'packages');
const names = readdirSync(PKGS).filter((n) => existsSync(join(PKGS, n, 'package.json')));
const src = walk(PKGS, { exts: ['.js', '.mjs'], skip: ['node_modules', 'test', 'demo'] });

test('the kit has the ten packages the plan names', () => {
  assert.deepEqual(names.sort(), ['admin-ui', 'audit', 'domains', 'email', 'features', 'guards', 'ops', 'stripe', 'telemetry', 'tenancy']);
});

test('every package: @simplexit name, no dependencies, a README, its sql shipped', () => {
  for (const n of names) {
    const pkg = JSON.parse(readFileSync(join(PKGS, n, 'package.json'), 'utf8'));
    assert.equal(pkg.name, `@simplexit/${n}`);
    assert.equal(pkg.type, 'module', `${n}: ES module`);
    for (const k of ['dependencies', 'peerDependencies', 'optionalDependencies']) assert.equal(pkg[k], undefined, `${n}: no ${k}`);
    assert.ok(existsSync(join(PKGS, n, 'README.md')), `${n}: README.md`);
    if (existsSync(join(PKGS, n, 'sql'))) assert.ok(pkg.files.includes('sql'), `${n}: sql in files`);
    for (const target of Object.values(pkg.exports).flatMap((t) => (typeof t === 'string' ? [t] : Object.values(t)))) if (!target.includes('*')) assert.ok(existsSync(join(PKGS, n, target)), `${n}: ${target}`);
  }
});

test('packages never read the environment; the platform passes config in', () => {
  const rule = { name: 'noEnv', why: '', re: /\bprocess\.env\b/, control: 'const k = process.env.TS_KEY;', clean: 'const k = config.key;' };
  // guards builds rules that look for env reads, so its own source names them in strings
  assert.deepEqual(runRule(rule, src, { allow: ['guards/index.js'] }), []);
});

test('packages import only node builtins and their own files', () => {
  const bad = [];
  const re = /(?:from\s+|import\(\s*|require\(\s*)['"]([^'"]+)['"]/g;
  assert.ok([...'import x from "pg";'.matchAll(re)].length === 1, 'control');
  for (const f of src) {
    if (f.rel === 'guards/index.js') continue; // the import-boundary rule writes import statements in template strings
    for (const m of f.text.replace(/^\s*(\/\/|\*).*$/gm, '').matchAll(re)) {
      const spec = m[1];
      if (spec.startsWith('node:')) continue;
      const own = join(PKGS, f.rel.split('/')[0]);
      if (spec.startsWith('.') && resolve(dirname(f.path), spec).startsWith(`${own}/`)) continue;
      bad.push(`${f.rel}: ${spec}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('packages build no database clients', () => {
  assert.deepEqual(runRule(constructorBoundary(['new Pool', 'new pg.Pool', 'new Client', 'new pg.Client', 'createClient'], []), src), []);
});

test('the admin shell keeps the rules it hands out: no native dialogs, no innerHTML, no emoji', () => {
  const ui = walk(join(PKGS, 'admin-ui'), { exts: ['.js', '.html', '.css'], skip: ['node_modules', 'test'] });
  for (const r of [RULES.noNativeDialogs, RULES.noInnerHtml, RULES.noEmoji]) assert.deepEqual(runRule(r, ui), [], r.name);
  for (const f of ui.filter((x) => x.rel.endsWith('.html'))) {
    assert.doesNotMatch(f.text, /<script(?![^>]*\bsrc=)[^>]*>/, `${f.rel}: inline script`);
    assert.doesNotMatch(f.text, /\sstyle="|\son[a-z]+="/, `${f.rel}: inline style or handler`);
  }
});

test('no emoji anywhere in the kit', () => {
  const all = walk(PKGS, { exts: ['.js', '.html', '.css', '.md', '.sql'], skip: ['node_modules'] });
  assert.deepEqual(runRule(RULES.noEmoji, all, { comments: true }), []);
});
