// The Core Kit's type files (D48): committed, in step with the code, and enough for a strict TypeScript platform.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { ROOT } from '../helpers/files.js';
import { buildTypes, staleTypes, typedPackages } from '../../scripts/package-types.mjs';

test('every package has an index.d.ts that matches its index.js', () => {
  const built = buildTypes();
  assert.deepEqual(staleTypes(built), [], 'run: node scripts/package-types.mjs');
  assert.deepEqual(staleTypes(new Map([['ops', `${built.get('ops')}export const x: 1;\n`]])), ['ops'], 'control: a difference is seen');
});

test('every package names its types first in exports and ships them', () => {
  for (const n of typedPackages()) {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'packages', n, 'package.json'), 'utf8'));
    assert.deepEqual(Object.entries(pkg.exports['.']), [['types', './index.d.ts'], ['default', './index.js']], n);
    assert.ok(pkg.files.includes('index.d.ts'), `${n}: index.d.ts in files`);
  }
});

/** Type-check a strict TypeScript file that imports the packages the way MorphSight does. @param {string} source */
function errorsIn(source) {
  const file = join(ROOT, 'platform.ts');
  /** @type {ts.CompilerOptions} */
  const options = {
    strict: true, noEmit: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ES2022, types: ['node'],
    baseUrl: ROOT, paths: { '@simplexit/*': ['packages/*/index.d.ts'] },
  };
  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists } = host;
  host.fileExists = (f) => f === file || fileExists.call(host, f);
  host.getSourceFile = (f, v, ...rest) => (f === file ? ts.createSourceFile(f, source, v) : getSourceFile.call(host, f, v, ...rest));
  return ts.getPreEmitDiagnostics(ts.createProgram([file], options, host)).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

test('a strict TypeScript platform can import them all, and a wrong call is caught', () => {
  const all = typedPackages().map((n, i) => `import * as p${i} from '@simplexit/${n}';\nvoid p${i};`).join('\n');
  assert.deepEqual(errorsIn(all), []);
  assert.deepEqual(errorsIn("import { createHealth } from '@simplexit/ops';\nconst h = createHealth({ checks: { db: async () => {} } });\nh.check().then((r) => r.ok satisfies boolean);"), []);
  assert.match(errorsIn("import { createHealth } from '@simplexit/ops';\ncreateHealth({ checks: 1 });").join('\n'), /not assignable/, 'control');
});
