import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTenant, normalizeDomain, normalizeActivity } from '../../lib/logic/directory.js';
import { readError } from '../../lib/monitor.js';
import { readerEnvName } from '../../lib/env.js';

test('tenants need an id and a name', () => {
  assert.equal(normalizeTenant({ name: 'x' }), null);
  assert.equal(normalizeTenant({ tenant_id: 1 }), null);
  assert.deepEqual(normalizeTenant({ tenant_id: 'u1', slug: 's', name: 'N', status: 'live', plan: 'p', created_at: '2026-01-01T00:00:00Z' }),
    { tenant_id: 'u1', slug: 's', name: 'N', status: 'live', plan: 'p', created_at: '2026-01-01T00:00:00.000Z' });
});

test('domain states outside the vocabulary are treated as pending, never as active', () => {
  assert.equal(normalizeDomain({ host: 'A.com', state: 'weird' }).state, 'pending_dns');
  assert.equal(normalizeDomain({ host: 'A.com', state: 'failed' }).state, 'failed');
  assert.equal(normalizeDomain({ host: 'A.COM', state: 'active' }).host, 'a.com');
});

test('activity needs every count; a missing one is no reading, not zero', () => {
  assert.equal(normalizeActivity({ users_total: 3, active_1d: 1, active_7d: 2, active_30d: 3 }), null);
  assert.deepEqual(normalizeActivity({ users_total: '3', active_1d: 0, active_7d: 2, active_30d: 3, new_30d: 1 }),
    { users_total: 3, active_1d: 0, active_7d: 2, active_30d: 3, new_30d: 1 });
});

test('read errors never carry a connection string', () => {
  const m = readError(new Error('connect failed postgres://simplexcore_reader.abc:secret@host:5432/postgres'));
  assert.doesNotMatch(m, /secret/);
  assert.equal(readError(Object.assign(new Error('x'), { code: '42P01' })), 'the simplexcore views are missing (run the setup script)');
});

test('reader env names come from the product key', () => {
  assert.equal(readerEnvName('restful'), 'SXC_READER_RESTFUL');
  assert.throws(() => readerEnvName('Bad-Key'));
});
