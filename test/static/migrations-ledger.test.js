import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ledgerProblems, migrationFiles, MIGRATIONS_DIR, LEDGER } from '../../scripts/migrate.js';

test('every migration is in the ledger and unedited', () => {
  assert.ok(migrationFiles().length >= 1);
  assert.deepEqual(ledgerProblems(), []);
});

test('control: an edited migration is caught', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sxc-mig-'));
  for (const f of readdirSync(MIGRATIONS_DIR)) copyFileSync(join(MIGRATIONS_DIR, f), join(dir, f));
  writeFileSync(join(dir, '0001_core.sql'), '-- edited\n');
  const problems = ledgerProblems(dir, LEDGER);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /edited after it was recorded/);
});
