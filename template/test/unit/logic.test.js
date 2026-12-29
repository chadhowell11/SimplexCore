import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { iconPng, iconSvg, LETTERS, manifest } from '../../lib/home-icon.js';
import { bool, colour, email, id, oneOf, text, timezone } from '../../lib/logic/validate.js';
import { inkOn } from '../../lib/logic/colour.js';
import { parseArticle } from '../../lib/logic/guide.js';
import { limiter } from '../../lib/limits.js';
import { mayManage } from '../../lib/people.js';
import { PLATFORM, roleAtLeast } from '../../lib/platform.js';
import { nearlyExpired } from '../../lib/session.js';
import { lastClosedDay } from '../../lib/telemetry.js';
import { env, missingRequired, urlOn } from '../../lib/env.js';
import { EVENTS, TEMPLATES } from '../../lib/email-templates.js';

const refuses = (fn, field) => assert.throws(fn, (e) => e.status === 400 && (!field || e.field === field || e.body?.field === field || JSON.stringify(e).includes(field)));

test('what a person typed is cleaned or refused, naming the field', () => {
  assert.equal(email('  Ann@Example.COM '), 'ann@example.com');
  for (const bad of ['', 'ann', 'a@b', 'a@b.c, d@e.f', null, 5]) refuses(() => email(bad));
  assert.equal(text(' hi ', 'title', 'A title'), 'hi');
  refuses(() => text('', 'title', 'A title')); refuses(() => text('x'.repeat(11), 'title', 'A title', { max: 10 }));
  refuses(() => bool('true', 'published', 'Published'));
  assert.equal(timezone('America/Chicago'), 'America/Chicago'); refuses(() => timezone('Mars/Base'));
  assert.equal(colour('#0B6E77'), '#0b6e77'); assert.equal(colour(''), null); refuses(() => colour('teal'));
  refuses(() => id('1 or 1=1'));
  assert.throws(() => oneOf('x', ['a', 'b'], 'role', 'The role'), /a, b/, 'the message lists the values');
});
test('roles rise, and only an owner manages owners', () => {
  assert.ok(roleAtLeast('owner', 'staff') && !roleAtLeast('staff', 'manager') && !roleAtLeast('guest', 'staff') && !roleAtLeast(undefined, 'staff'));
  assert.ok(mayManage('manager', 'staff') && mayManage('manager', 'manager') && mayManage('owner', 'owner'));
  assert.ok(!mayManage('manager', 'owner') && !mayManage('staff', 'staff'));
});
test('text on a brand colour is the readable one', () => { assert.notEqual(inkOn('#ffffff'), inkOn('#000000')); assert.equal(inkOn('#f5e663'), inkOn('#ffffff')); });
test('a guide article becomes blocks, never HTML, and an unknown name fails', () => {
  const a = parseArticle('# T\n\nHello {{tenant}}\n\n## H\n\n- a\n- b\n\n1. x\n2. y', { tenant: '<b>' });
  assert.deepEqual(a.blocks.map((b) => b.type), ['p', 'h', 'ul', 'ol']);
  assert.equal(a.blocks[0].text, 'Hello <b>');
  assert.throws(() => parseArticle('# T\n\n{{nope}}', {}));
});
test('too many tries is 429, and the wait ends', () => {
  const l = limiter({ max: 2, minutes: 1 });
  l.hit(['a'], 0); l.hit(['a'], 1);
  assert.throws(() => l.hit(['a'], 2), (e) => e.status === 429);
  l.hit(['b'], 2); l.hit(['a'], 60_002);
});
test('a token is renewed before it runs out; an unreadable one counts as out', () => {
  const jwt = (exp) => `e30.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.x`;
  assert.ok(!nearlyExpired(jwt(1000), 0) && nearlyExpired(jwt(1000), 950_000) && nearlyExpired('junk'));
});
test('a day is closed only once it is over for every tenant', () => {
  const now = new Date('2026-12-28T05:00:00Z'); // still the 27th in Los Angeles
  assert.equal(lastClosedDay(['America/Los_Angeles', 'Asia/Tokyo'], now), '2026-12-26');
  assert.equal(lastClosedDay(['Asia/Tokyo'], now), '2026-12-27');
});
test('a missing setting is named, never shown', () => {
  assert.equal(missingRequired().length, 6);
  process.env.EXC_SECRET = 'short'; process.env.EXC_BASE_DOMAIN = '  ';
  assert.ok(missingRequired().some((m) => m.startsWith('EXC_SECRET')) && !missingRequired().join().includes('short'));
  assert.equal(env('baseDomain'), null);
  assert.equal(urlOn('a.exampleco.test', '/x'), 'https://a.exampleco.test/x');
  assert.match(urlOn('a.localhost'), /^http:\/\/a\.localhost:\d+\/$/);
});
test('every email has a template with a subject, text and escaped HTML', () => {
  assert.deepEqual(Object.keys(TEMPLATES).sort(), [...EVENTS].sort());
  for (const k of EVENTS) {
    const m = TEMPLATES[k]({ place: '<i>P</i>', url: 'https://x.test/', kind: 'question', message: '<script>', asker: 'A', role: 'owner', tenant: 'T', host: 'h.test', words: 'Connected', active: true });
    assert.ok(m.subject && m.text.includes('https://x.test/'), k);
    assert.doesNotMatch(m.html, /<script>|<i>P/, k);
  }
});
test('a home-screen icon is the right size, square and solid, whatever the name', async () => {
  for (const [name, accent] of [['North', '#ff5500'], ['Élan', null], ['7 Oaks', '#ffffff'], ['\u5317', 'red']]) {
    const m = await sharp(await iconPng({ name, accent }, 180)).metadata();
    assert.deepEqual([m.format, m.width, m.height, m.hasAlpha], ['png', 180, 180, false], name);
  }
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') assert.ok(LETTERS[c], c);
  assert.ok(iconSvg({ name: 'x', accent: '"><script>' }).includes(PLATFORM.accent), 'a colour that is not one is not used');
  const m = manifest({ name: 'A Very Long Business Name' }, '/admin');
  assert.ok(m.short_name.length <= 12 && m.start_url === '/admin' && m.icons.length === 2);
});
