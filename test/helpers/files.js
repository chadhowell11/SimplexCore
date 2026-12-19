// Source files a static guard reads: everything under these folders, minus dependencies and fixtures.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = new Set(['node_modules', '.git', '.dev-db', 'test-results']);

export function walk(dir = ROOT, exts = ['.js', '.mjs', '.html', '.css', '.sql', '.md']) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, exts));
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}
export const rel = (p) => relative(ROOT, p);
export const read = (p) => readFileSync(p, 'utf8');
