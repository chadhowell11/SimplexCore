// Domains under their tenant, and the change log in words (D42).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupDomains, needsLook } from '../../console/js/domain-groups.js';
import { actionWords, detailWords } from '../../console/js/audit-words.js';
import { walk, read, ROOT } from '../helpers/files.js';
import { join } from 'node:path';

const d = (product_key, tenant_id, tenant_name, host, state = 'active', is_primary = false) => ({ product_key, product_name: product_key.toUpperCase(), tenant_id, tenant_name, host, state, is_primary });
const ROWS = [d('b', '1', 'Zeta', 'z2.example'), d('b', null, null, 'stray.example', 'failed'), d('b', '1', 'Zeta', 'z1.example', 'active', true), d('b', '2', 'Alpha', 'a.example', 'pending_dns'), d('a', '1', 'Same id elsewhere', 's.example')];

test('every domain is in exactly one group, platforms in their order, unknown tenants last', () => {
  const g = groupDomains(ROWS);
  assert.deepEqual(g.map((x) => [x.product_key, x.name]), [['b', 'Alpha'], ['b', 'Zeta'], ['b', null], ['a', 'Same id elsewhere']]);
  assert.equal(g.reduce((n, x) => n + x.domains.length, 0), ROWS.length);
  assert.deepEqual(g[1].domains.map((x) => x.host), ['z1.example', 'z2.example'], 'the primary address first');
  assert.deepEqual(g.map((x) => x.look), [1, 0, 1, 0]);
});
test('search finds an address or a tenant; the attention filter keeps only what isn\'t working', () => {
  assert.deepEqual(groupDomains(ROWS, { search: 'ZETA' }).map((x) => x.domains.length), [2]);
  assert.deepEqual(groupDomains(ROWS, { search: 'z2' })[0].domains.map((x) => x.host), ['z2.example']);
  assert.deepEqual(groupDomains(ROWS, { attention: true }).flatMap((x) => x.domains.map((y) => y.host)), ['a.example', 'stray.example']);
  assert.equal(needsLook({ state: 'something_new' }), true, 'a state we don\'t know is never called working');
});

test('every action the server records has words', () => {
  const src = [...walk(join(ROOT, 'lib'), ['.js']), ...walk(join(ROOT, 'routes'), ['.js'])].map(read).join('\n');
  const actions = [...new Set([...src.matchAll(/action: (?:[^'\n]{0,40}\? )?'([a-z_]+\.[a-z_]+)'(?: : '([a-z_]+\.[a-z_]+)')?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean))];
  assert.ok(actions.length >= 15 && actions.includes('operator.mfa_enrolled'), `control: found ${actions.length}`);
  for (const a of ['approve', 'withdraw', 'baseline', 'unbaseline', 'social_approve', 'social_withdraw']) actions.push(`presence.${a}`);
  assert.deepEqual(actions.filter((a) => actionWords(a) === a), []);
  assert.equal(actionWords('new.thing'), 'new.thing', 'shown as recorded, never dropped');
});
test('a change is said as from and to, and nothing recorded is lost', () => {
  assert.deepEqual(detailWords({ from: { enabled: true, base_url: 'x' }, to: { enabled: false, base_url: 'x' } }), ['enabled: yes \u2192 no']);
  assert.deepEqual(detailWords({ from: null, to: { company: 'Harbor' } }), ['company: Harbor']);
  assert.deepEqual(detailWords({ from: { company: 'Harbor' }, to: null }), ['company: was Harbor']);
  assert.deepEqual(detailWords({ from: 'Page A', to: null, removed_on_meta: true }), ['Page A \u2192 nothing', 'removed on meta: yes']);
  assert.deepEqual(detailWords({ state: 'sent' }), ['state: sent']);
  assert.deepEqual(detailWords(null), []);
});
