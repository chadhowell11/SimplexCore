import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkNav } from '../js/nav.js';
import { shouldRefresh } from '../js/on-return.js';
import { tabFromUrl } from '../js/tabs.js';

const good = [
  { key: 'orders', href: '/admin/orders', label: 'Orders', icon: 'list', desc: 'Every order and its state.' },
  { key: 'menus', href: '/admin/menus', label: 'Menus', icon: 'book', desc: 'What guests can order.' },
];

test('checkNav: a sound list has no problems', () => {
  assert.deepEqual(checkNav(good, { icons: ['list', 'book'] }), []);
});

test('checkNav: names every problem', () => {
  const bad = [
    ...good,
    { key: 'orders', href: '/admin/orders', label: '', icon: 'list', desc: 'short' },
    { key: 'Bad Key', href: 'x', label: 'X', icon: 'x', desc: 'A description here.' },
    { key: 'party', href: 'party', label: 'Party \u{1F389}', icon: 'ghost', desc: 'A description here.', group: 'nope' },
  ];
  const p = checkNav(bad, { icons: ['list', 'book'], groups: ['run'], requireGuide: true });
  const has = (re) => assert.ok(p.some((x) => re.test(x)), `expected ${re} in ${JSON.stringify(p)}`);
  has(/key used twice/); has(/href \/admin\/orders used twice/); has(/no label/); has(/one-line description/);
  has(/key must be lowercase/); has(/href must start with/); has(/icon "ghost" is not registered/);
  has(/already orders's/); has(/group "nope"/); has(/no guide article/); has(/emoji/);
});

test('tabFromUrl: the named tab, else the first', () => {
  const items = [{ key: 'queue' }, { key: 'history' }];
  assert.equal(tabFromUrl('?tab=history', 'tab', items), 'history');
  assert.equal(tabFromUrl('?tab=nope', 'tab', items), 'queue');
  assert.equal(tabFromUrl('', 'tab', items), 'queue');
  assert.equal(tabFromUrl('?view=history', 'view', items), 'history');
});

test('a page is read again after a while away, never under someone who is busy', () => {
  const o = { hiddenAt: 1000, now: 61_000, staleMs: 60_000, busy: false };
  assert.equal(shouldRefresh(o), true);
  assert.equal(shouldRefresh({ ...o, now: 60_999 }), false, 'too soon');
  assert.equal(shouldRefresh({ ...o, busy: true }), false, 'typing is never thrown away');
  assert.equal(shouldRefresh({ ...o, hiddenAt: null }), false, 'never left');
});
