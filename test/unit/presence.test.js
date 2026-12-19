// The shared Presence Score (D11, D12): parity with Restful's restaurant scores, the industry profiles, industry
// detection, the searches each industry makes, and the platform feed's key check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { corpus, searchCases, hashOf, toCoreFacts } from '../helpers/presence-corpus.js';
import { readSiteSignals } from '../../lib/logic/presence/site.js';
import { scorePresence, termsFor, localSearches, compareScans, checksFor, LOCAL_SEARCH_COUNT } from '../../lib/logic/presence/score.js';
import { PROFILES, PROFILE_KEYS, profileFor } from '../../lib/logic/presence/profiles.js';
import { detectIndustry } from '../../lib/logic/presence/industry.js';
import { assembleFacts } from '../../lib/logic/presence/assemble.js';

const FIX = JSON.parse(readFileSync(new URL('../fixtures/presence-parity.json', import.meta.url), 'utf8'));
const R = PROFILES.restaurant;
const summary = (res) => [res.checks.map((c) => `${c.key}:${c.state}:${c.points}`).join(' '), hashOf(res.checks.map((c) => [c.key, c.detail])), res.fixes.map((c) => c.key).join(' ')];

test('parity: the restaurant profile scores Restful\'s 1,500 seeded cases exactly as Restful does', () => {
  const cases = corpus();
  assert.equal(cases.length, FIX.cases.length);
  const off = [];
  for (const [i, { page, facts }] of cases.entries()) {
    const [h, score, checked, rest] = FIX.cases[i];
    assert.equal(hashOf({ page, facts }), h, `case ${i}: the seeded corpus changed; regenerate with scripts/presence-parity.mjs --write`);
    const res = scorePresence(toCoreFacts(facts, readSiteSignals(page.html, page.url, R, page.headers)), R);
    if (res.score !== score || res.checkedPoints !== checked || hashOf(summary(res)) !== rest) off.push(i);
  }
  assert.deepEqual(off, [], `${off.length} cases differ from Restful (run scripts/presence-parity.mjs against a rest-platform checkout to see how)`);
});

test('parity: a restaurant gets the same cuisine words and the same five searches as on Restful', () => {
  for (const [i, x] of searchCases().entries()) {
    const want = FIX.searches[i];
    assert.equal(hashOf(x), want.h);
    const what = termsFor(R, { primaryType: x.primaryType, types: x.types });
    assert.deepEqual(what, want.cuisine, `case ${i}`);
    assert.deepEqual(localSearches(R, { what, area: x.area, city: x.city }), want.queries, `case ${i}`);
  }
});

test('control: changing one weight in the restaurant profile breaks parity', () => {
  const tweaked = structuredClone(R);
  tweaked.checks.rating.max -= 1;
  tweaked.checks.review_count.max += 1;
  const { page, facts } = corpus().find(({ facts: f }) => f.google.state === 'read' && f.google.place && f.google.place.rating >= 4.5);
  const a = scorePresence(toCoreFacts(facts, readSiteSignals(page.html, page.url, R, page.headers)), R);
  const b = scorePresence(toCoreFacts(facts, readSiteSignals(page.html, page.url, tweaked, page.headers)), tweaked);
  assert.notEqual(hashOf(summary(a)), hashOf(summary(b)));
});

test('every profile: pillars and checks add up to 100, every check names its why and fix, design items are named', () => {
  for (const k of PROFILE_KEYS) {
    const P = PROFILES[k];
    const pillars = Object.values(P.pillars).reduce((a, p) => a + p.max, 0);
    assert.equal(pillars, 100, `${k} pillars`);
    for (const pk of Object.keys(P.pillars)) {
      const sum = checksFor(P).filter((c) => c.pillar === pk).reduce((a, c) => a + c.max, 0);
      assert.equal(sum, P.pillars[pk].max, `${k} ${pk}: checks add to ${sum}`);
    }
    for (const c of checksFor(P)) assert.ok(c.label && c.why && c.fix, `${k} ${c.key}`);
    assert.equal(new Set(P.design.map((d) => d.key)).size, P.design.length);
  }
  assert.equal(profileFor('nope'), null);
  assert.equal(profileFor('__proto__'), null);
});

test('industry detection: Google\'s type first, then the name, the page, and general when nothing says', () => {
  assert.deepEqual(detectIndustry({ primaryType: 'italian_restaurant', name: 'Luigi\'s' }).key, 'restaurant');
  assert.equal(detectIndustry({ primaryType: 'italian_restaurant' }).confidence, 'high');
  assert.equal(detectIndustry({ primaryType: 'martial_arts_school' }).key, 'martial_arts');
  assert.equal(detectIndustry({ primaryType: 'gym', name: 'Tiger Karate Academy' }).key, 'martial_arts');
  assert.equal(detectIndustry({ words: 'Brazilian jiu jitsu for kids and adults' }).key, 'martial_arts');
  assert.equal(detectIndustry({ words: 'Brazilian jiu jitsu for kids and adults' }).confidence, 'low');
  const g = detectIndustry({ primaryType: 'plumber', name: 'Ace Plumbing' });
  assert.deepEqual([g.key, g.confidence], ['general', 'low']);
  assert.ok(g.why);
});

test('each industry searches the way its customers do', () => {
  const school = termsFor(PROFILES.martial_arts, { primaryType: 'martial_arts_school', name: 'Riverside Karate' });
  const qs = localSearches(PROFILES.martial_arts, { what: school, area: null, city: 'Springfield' });
  assert.equal(qs.length, LOCAL_SEARCH_COUNT);
  assert.ok(qs.every((q) => q.endsWith('Springfield') && !/restaurant|dinner/.test(q)), qs.join(' | '));
  const plumber = termsFor(PROFILES.general, { primaryType: 'plumber', displayType: 'Plumber', name: 'Ace' });
  assert.deepEqual(plumber, ['plumber']);
  const gq = localSearches(PROFILES.general, { what: plumber, area: null, city: 'Springfield' });
  assert.ok(gq.length >= 3 && gq.every((q) => /plumber/.test(q)), gq.join(' | '));
  assert.deepEqual(localSearches(PROFILES.general, { what: plumber, area: null, city: null }), [], 'no town, no searches');
});

test('scans under different industries are not compared point for point', () => {
  const facts = assembleFacts(R, { checkedOn: '2026-12-19', place: null, google: { state: 'none' }, website: { state: 'none' }, page: null, speed: { state: 'none' }, search: { state: 'none' }, design: { state: 'none' } });
  const a = scorePresence(facts, R); const b = scorePresence(facts, PROFILES.general);
  assert.equal(a.score, null, 'nothing read is too thin to score, never zero');
  assert.equal(compareScans(a, b).comparable, false);
  assert.equal(compareScans(a, a).comparable, true);
});

test('feed key: off without a key, constant-time match, refused with a wrong or missing key', async () => {
  const { feedAuthorized } = await import('../../routes/feed.js');
  assert.equal(feedAuthorized('restful', 'x'.repeat(40)), 'off');
  process.env.SXC_FEED_KEY_RESTFUL = 'k'.repeat(40);
  try {
    assert.equal(feedAuthorized('restful', 'k'.repeat(40)), 'ok');
    assert.equal(feedAuthorized('restful', 'k'.repeat(39)), 'denied');
    assert.equal(feedAuthorized('restful', ''), 'denied');
    assert.equal(feedAuthorized('../x', 'k'.repeat(40)), 'off');
    process.env.SXC_FEED_KEY_RESTFUL = 'short';
    assert.throws(() => feedAuthorized('restful', 'short'), /at least 32/);
  } finally { delete process.env.SXC_FEED_KEY_RESTFUL; }
});
