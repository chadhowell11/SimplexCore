import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeDiff, isEmptyDiff, createAudit, sqlInsert } from '../index.js';

test('changeDiff: only what changed, before and after; secrets hidden; updated_at ignored', () => {
  const d = changeDiff({ name: 'A', status: 'draft', password: 'x', updated_at: 1, same: [1] }, { name: 'A', status: 'live', password: 'y', updated_at: 2, same: [1], added: true });
  assert.deepEqual(d, { from: { status: 'draft', password: '[hidden]', added: null }, to: { status: 'live', password: '[hidden]', added: true } });
  assert.equal(isEmptyDiff(changeDiff({ a: 1 }, { a: 1 })), true);
  assert.deepEqual(changeDiff({ a: 1, b: 1 }, { a: 2, b: 2 }, { only: ['a'] }), { from: { a: 1 }, to: { a: 2 } });
  for (const k of ['api_key', 'apiKey', 'totp_secret', 'refresh_token']) assert.deepEqual(changeDiff({ [k]: 1 }, { [k]: 2 }).to, { [k]: '[hidden]' }, k);
});

test('audit never fails the action it records: a throw and a supabase-style { error } are logged and return false', async () => {
  const logs = [];
  const throwing = createAudit({ insert: async () => { throw new Error('db down'); }, log: (m) => logs.push(m) });
  assert.equal(await throwing({ table: 'tenants', action: 'update', diff: {} }), false);
  const resolving = createAudit({ insert: async () => ({ error: { message: 'permission denied' } }), log: (m) => logs.push(m) });
  assert.equal(await resolving({ table: 'tenants', action: 'update' }), false);
  assert.match(logs[1], /permission denied/);
  assert.equal(await throwing(null), false, 'even a bad entry does not throw');
  assert.equal(await createAudit({ insert: async () => assert.fail('must not insert'), log: () => {} })({ table: 't', action: 'Drop Table' }), false);
});

test('audit writes the row: ids as text, the diff as given', async () => {
  const rows = [];
  const audit = createAudit({ insert: async (r) => { rows.push(r); } });
  assert.equal(await audit({ tenantId: 't1', userId: 'u1', table: 'platform_admins', rowId: 42, action: 'features.set', diff: { from: { a: false }, to: { a: true } } }), true);
  assert.deepEqual(rows[0], { tenant_id: 't1', user_id: 'u1', table_name: 'platform_admins', row_id: '42', action: 'features.set', diff: { from: { a: false }, to: { a: true } } });
  const seen = [];
  await sqlInsert(async (sql, p) => { seen.push([sql, p]); })(rows[0]);
  assert.match(seen[0][0], /^insert into platform\.audit_log/);
  assert.equal(seen[0][1][5], JSON.stringify(rows[0].diff));
  assert.throws(() => sqlInsert(async () => {}, { table: 'a;b' }), /bad table/);
});
