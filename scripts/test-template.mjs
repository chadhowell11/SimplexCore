// npm run test:template: makes a platform from template/ with this checkout's packages, installs it, and runs its own
// tests, so a change to a package or the template that would break the next platform fails here first.
// Needs a Postgres: TEST_PG_ADMIN_URL, or `npm run db:dev`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlatform } from './new-platform.mjs';

const dir = mkdtempSync(join(tmpdir(), 'new-platform-'));
const env = { ...process.env, TEST_PG_ADMIN_URL: process.env.TEST_PG_ADMIN_URL || 'postgres://postgres@localhost:54329/postgres' };
try {
  createPlatform({ key: 'sampleone', name: 'Sample One', domain: 'sampleone.app', prefix: 'SAM', out: dir, local: true });
  for (const args of [['install', '--no-audit', '--no-fund'], ['test'], ['run', 'test:db']]) {
    console.log(`\n== npm ${args.join(' ')}`);
    const r = spawnSync('npm', args, { cwd: dir, env, stdio: 'inherit' });
    if (r.status !== 0) { process.exitCode = 1; break; }
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
