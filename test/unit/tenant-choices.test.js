import test from 'node:test';
import assert from 'node:assert/strict';
import { tenantChoices } from '../../console/js/tenant-choices.js';

const T = [{ tenant_id: 'b2', name: 'Beta Dojo', slug: 'beta' }, { tenant_id: 'a1', name: 'alpha Grill', slug: 'alpha' }, { tenant_id: 'c3', name: 'Same', slug: 'Same' }];
const ok = { state: 'ok', last_ok_at: '2026-12-21T00:00:00Z' };

test('a read list is offered by name, sorted, with the address, and leaves out tenants already linked here', () => {
  const c = tenantChoices({ productName: 'TatamiWay', tenants: T, run: ok, linkedIds: ['b2'] });
  assert.equal(c.mode, 'list');
  assert.deepEqual(c.options, [{ value: 'a1', label: 'alpha Grill (alpha)' }, { value: 'c3', label: 'Same' }]);
  assert.equal(c.note, null);
});

test('a failed read is never "no tenants": it says so and asks for the id', () => {
  const c = tenantChoices({ productName: 'TatamiWay', tenants: null, readError: 'Service unavailable' });
  assert.equal(c.mode, 'type'); assert.equal(c.tone, 'warn');
  assert.match(c.note, /Couldn't read TatamiWay's tenants \(Service unavailable\)/);
});

test('never read, last read failed, and read-but-empty are three different notes', () => {
  const never = tenantChoices({ productName: 'Restful', tenants: [], run: { state: 'not_configured', last_ok_at: null } });
  const failed = tenantChoices({ productName: 'Restful', tenants: [], run: { state: 'failed', last_ok_at: null, last_error: 'timeout' } });
  const empty = tenantChoices({ productName: 'Restful', tenants: [], run: ok });
  assert.match(never.note, /haven't been read yet/);
  assert.match(failed.note, /last read .* failed \(timeout\)/);
  assert.match(empty.note, /has no tenants/);
  for (const c of [never, failed, empty]) assert.equal(c.mode, 'type');
  assert.equal(failed.tone, 'warn');
  assert.equal(tenantChoices({ productName: 'Restful', tenants: [] }).note, never.note);
});

test('a list kept from before a failed read is shown, marked possibly out of date', () => {
  const c = tenantChoices({ productName: 'Restful', tenants: T, run: { state: 'failed', last_ok_at: '2026-12-20T00:00:00Z' } });
  assert.equal(c.mode, 'list'); assert.equal(c.tone, 'warn'); assert.match(c.note, /out of date/);
});

test('when every tenant is already linked here, the note says so instead of an empty list', () => {
  const c = tenantChoices({ productName: 'Restful', tenants: T, run: ok, linkedIds: ['a1', 'b2', 'c3'] });
  assert.equal(c.mode, 'type'); assert.match(c.note, /already linked to this business/);
});
