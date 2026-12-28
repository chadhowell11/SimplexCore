// The platform template (D49): what the generator promises, and that the template hasn't drifted from the packages.
// `npm run test:template` goes further: it makes a platform and runs that platform's own tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlatform, problems, TEMPLATE } from '../../scripts/new-platform.mjs';
import { ROOT } from '../helpers/files.js';

const GOOD = { key: 'petcare', name: 'Pet & Care', domain: 'petcare.app', prefix: 'PET' };
const lines = (/** @type {string} */ s) => s.split('\n').map((l) => l.trimEnd()).filter(Boolean);

test("the first migration holds every package's SQL, unchanged", () => {
  const have = lines(readFileSync(join(TEMPLATE, 'migrations', '0001_core_kit.sql'), 'utf8')).join('\n');
  let n = 0;
  for (const p of readdirSync(join(ROOT, 'packages'), { withFileTypes: true }).filter((d) => d.isDirectory())) {
    let sql = []; try { sql = readdirSync(join(ROOT, 'packages', p.name, 'sql')); } catch { /* no SQL */ }
    for (const f of sql) { n += 1; assert.ok(have.includes(lines(readFileSync(join(ROOT, 'packages', p.name, 'sql', f), 'utf8')).join('\n')), `${p.name}/sql/${f} differs from template/migrations/0001_core_kit.sql`); }
  }
  assert.equal(n, 4, 'audit, ops, email and stripe');
});

test('bad answers are refused in words', () => {
  assert.deepEqual(problems(GOOD), []);
  for (const bad of [{ key: 'Pet' }, { key: 'restful' }, { name: "Pet's" }, { name: '<b>' }, { domain: 'https://petcare.app' }, { domain: 'petcare' }, { prefix: 'TS' }, { prefix: 'NODE' }, { prefix: 'pet' }]) assert.equal(problems({ ...GOOD, ...bad }).length, 1, JSON.stringify(bad));
});

test('a new platform carries its own name everywhere, pinned packages, the standards and a sound migration ledger', () => {
  const dir = mkdtempSync(join(tmpdir(), 'np-'));
  try {
    const files = createPlatform({ ...GOOD, out: dir });
    const left = files.filter((p) => /exampleco|EXC_/i.test(p + readFileSync(p, 'utf8')));
    assert.deepEqual(left, []);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const kit = Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).filter(([k]) => k.startsWith('@simplexit/'));
    assert.equal(kit.length, 10);
    for (const [k, v] of kit) assert.match(String(v), new RegExp(`^github:chadhowell11/SimplexCore#${k.split('/')[1]}-v\\d+\\.\\d+\\.\\d+$`));
    for (const f of ['.gitignore', 'PLATFORM-STANDARD.md', 'docs/standards/UI-UX-STANDARD.md', 'render.yaml', '.github/workflows/ci.yml']) assert.ok(files.includes(join(dir, f)), f);
    assert.equal(readFileSync(join(dir, 'migrations', '.checksums'), 'utf8').trim().split('\n').length, 1 + readdirSync(join(TEMPLATE, 'migrations')).filter((f) => f.endsWith('.sql')).length);
    assert.throws(() => createPlatform({ ...GOOD, out: dir }), /not empty/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('it never writes over what is there', () => {
  const dir = mkdtempSync(join(tmpdir(), 'np-'));
  try { writeFileSync(join(dir, 'mine.txt'), 'x'); assert.throws(() => createPlatform({ ...GOOD, out: dir }), /Nothing was written/); assert.deepEqual(readdirSync(dir), ['mine.txt']); } finally { rmSync(dir, { recursive: true, force: true }); }
});
