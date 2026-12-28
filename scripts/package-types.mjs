// The Core Kit's type files (D48). Each package's index.d.ts is generated from its JSDoc, so a TypeScript platform
// (MorphSight) can import it: TypeScript doesn't read JSDoc from a package in node_modules.
//   node scripts/package-types.mjs           write packages/<name>/index.d.ts
//   node scripts/package-types.mjs --check   fail when one is missing or out of date (npm test runs this)
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const PKGS = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages');
const HEAD = '// Generated from index.js by scripts/package-types.mjs; don\'t edit it here.\n';

/** The packages a server imports: those with an index.js at their root (admin-ui is browser modules). */
export const typedPackages = () => readdirSync(PKGS).filter((n) => existsSync(join(PKGS, n, 'index.js'))).sort();

/** @returns {Map<string, string>} package name to its index.d.ts */
export function buildTypes() {
  const names = typedPackages();
  /** @type {Map<string, string>} */ const out = new Map();
  const program = ts.createProgram(names.map((n) => join(PKGS, n, 'index.js')), {
    allowJs: true, checkJs: false, declaration: true, emitDeclarationOnly: true, strict: true, skipLibCheck: true,
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, types: ['node'],
  });
  program.emit(undefined, (file, text) => {
    const n = names.find((x) => file === join(PKGS, x, 'index.d.ts'));
    if (n) out.set(n, HEAD + text);
  });
  for (const n of names) if (!out.has(n)) throw new Error(`no types were generated for ${n}`);
  return out;
}

/** The packages whose committed types don't match their code. */
export function staleTypes(built = buildTypes()) {
  return [...built].filter(([n, text]) => {
    const p = join(PKGS, n, 'index.d.ts');
    return !existsSync(p) || readFileSync(p, 'utf8') !== text;
  }).map(([n]) => n);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const built = buildTypes();
  const stale = staleTypes(built);
  if (process.argv.includes('--check')) {
    if (stale.length) { console.error(`types out of date: ${stale.join(', ')}. Run: node scripts/package-types.mjs`); process.exit(1); }
    console.log(`types match for ${built.size} packages`);
  } else {
    for (const n of stale) writeFileSync(join(PKGS, n, 'index.d.ts'), /** @type {string} */ (built.get(n)));
    console.log(stale.length ? `wrote ${stale.join(', ')}` : 'nothing to change');
  }
}
