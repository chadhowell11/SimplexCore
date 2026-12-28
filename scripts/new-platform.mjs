// Makes a new platform from template/ (docs/NEW-PLATFORM.md).
//
//   node scripts/new-platform.mjs --key petcare --name "PetCare" --domain petcare.app --out ../petcare
//
//   --key      one lowercase word: the package name, database role, cookie names and SimplexCore key
//   --name     how people read it; --domain  the address tenants live under; --out  a new or empty folder
//   --prefix   three to five capitals for its settings (default: the first three letters of the key)
//   --local    use this checkout's packages instead of their released tags (tests only)
//
// It writes files and nothing else: no repository, no service, no account. docs/OWNER-STEPS.md in the result is what a
// person does next.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const TEMPLATE = join(ROOT, 'template');
const STANDARDS = ['UI-UX-STANDARD.md', 'SOCIAL-STANDARD.md', 'TELEMETRY-DESIGN.md'];
/** Keys and prefixes already in use, by a platform or by the tools around one. */
const TAKEN_KEYS = ['restful', 'tatamiway', 'morphsight', 'ownhealth', 'simplexcore', 'simplexit', 'exampleco'];
const TAKEN_PREFIXES = ['TS', 'SYR', 'TATAMI', 'SXC', 'EXC', 'NODE', 'NPM', 'GIT', 'RENDER', 'TEST'];
const SKIP = new Set(['node_modules', '.dev-db', '.checksums', 'package-lock.json', 'shots']);

/** What is wrong with the answers, in words; empty when they are fine. Pure. @param {{ key?: string, name?: string, domain?: string, prefix?: string }} o */
export function problems({ key = '', name = '', domain = '', prefix = '' }) {
  const out = [];
  if (!/^[a-z][a-z0-9]{2,19}$/.test(key)) out.push('--key must be one lowercase word of 3 to 20 letters and numbers, starting with a letter');
  else if (TAKEN_KEYS.includes(key)) out.push(`--key ${key} is already used`);
  if (!/^[\p{L}][\p{L}\p{N} .&-]{1,39}$/u.test(name)) out.push('--name must be 2 to 40 letters, numbers, spaces, dots, dashes or &');
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) out.push('--domain must look like example.com, with no https:// or www');
  if (!/^[A-Z]{3,6}$/.test(prefix)) out.push('--prefix must be 3 to 6 capital letters');
  else if (TAKEN_PREFIXES.includes(prefix)) out.push(`--prefix ${prefix} is already used`);
  return out;
}

/** @param {{ key: string, name: string, domain: string, prefix: string, out: string, local?: boolean }} o @returns {string[]} the files written */
export function createPlatform({ key, name, domain, prefix, out, local = false }) {
  const bad = problems({ key, name, domain, prefix });
  if (bad.length) throw new Error(bad.join('\n'));
  const dir = resolve(out);
  if (existsSync(dir) && readdirSync(dir).some((f) => f !== '.git')) throw new Error(`${dir} is not empty. Nothing was written.`);
  mkdirSync(dir, { recursive: true });
  cpSync(TEMPLATE, dir, { recursive: true, filter: (src) => !SKIP.has(basename(src)) });
  renameSync(join(dir, 'gitignore'), join(dir, '.gitignore'));

  const version = (/** @type {string} */ p) => JSON.parse(readFileSync(join(ROOT, 'packages', p, 'package.json'), 'utf8')).version;
  // "Exampleco" inside JavaScript strings, SQL comments and markdown: a name is letters, digits and safe marks only.
  const swap = (/** @type {string} */ s) => s.replaceAll('exampleco.test', '\u0000').replaceAll('exampleco.example', domain).replaceAll('Exampleco', name).replaceAll('exampleco', key).replaceAll('EXC_', `${prefix}_`).replaceAll('\u0000', `${key}.test`);
  const files = (/** @type {string} */ d) => /** @type {string[]} */ (readdirSync(d).flatMap((f) => { const p = join(d, f); return f === '.git' ? [] : statSync(p).isDirectory() ? files(p) : [p]; }));
  for (const p of files(dir)) writeFileSync(p, swap(readFileSync(p, 'utf8')), { mode: statSync(p).mode });

  const pkgPath = join(dir, 'package.json'), pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  for (const set of [pkg.dependencies, pkg.devDependencies]) for (const d of Object.keys(set)) {
    if (!d.startsWith('@simplexit/')) continue;
    const p = d.slice('@simplexit/'.length);
    set[d] = local ? `file:${join(ROOT, 'packages', p)}` : `github:chadhowell11/SimplexCore#${p}-v${version(p)}`;
  }
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

  mkdirSync(join(dir, 'docs', 'standards'), { recursive: true });
  cpSync(join(ROOT, 'PLATFORM-STANDARD.md'), join(dir, 'PLATFORM-STANDARD.md'));
  for (const s of STANDARDS) cpSync(join(ROOT, 'docs', s), join(dir, 'docs', 'standards', s));

  // Written last, over the renamed migrations: this ledger is what makes them append-only from here on.
  const mig = join(dir, 'migrations');
  writeFileSync(join(mig, '.checksums'), `# sha256  file (append-only; see scripts/migrate.js)\n${readdirSync(mig).filter((f) => f.endsWith('.sql')).sort().map((f) => `${createHash('sha256').update(readFileSync(join(mig, f))).digest('hex')}  ${f}\n`).join('')}`);
  return files(dir);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  /** @type {Record<string, string>} */ const a = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) { const k = argv[i].replace(/^--/, ''); if (k === 'local') a.local = 'yes'; else { a[k] = argv[i + 1] || ''; i += 1; } }
  try {
    if (!a.key || !a.name || !a.domain || !a.out) throw new Error('Usage: node scripts/new-platform.mjs --key petcare --name "PetCare" --domain petcare.app --out ../petcare');
    const made = createPlatform({ key: a.key, name: a.name, domain: a.domain, prefix: a.prefix || a.key.slice(0, 3).toUpperCase(), out: a.out, local: !!a.local });
    console.log(`${a.name}: ${made.length} files in ${resolve(a.out)}\n\nNext:\n  cd ${a.out}\n  npm install\n  npm test\n  npm run dev\nThen docs/OWNER-STEPS.md, for the accounts and settings.`);
  } catch (e) { console.error(/** @type {Error} */ (e).message); process.exitCode = 1; }
}
