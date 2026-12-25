// The social deep-dive (D14) and the monthly rescans' trend (D15): parity with Restful's Social score on 600 seeded
// cases, the industry words, the export reader, the AI answer's checks, and when a rescan is due.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { socialCorpus, hashOf } from '../helpers/presence-corpus.js';
import { scoreSocial, socialAnswer, postsSchema, postsSystem, categoryKeys, SOCIAL_CHECKS, SOCIAL_PARTS, SOCIAL_RUBRIC_VERSION, aiSelection } from '../../lib/logic/presence/social.js';
import { readExport, WINDOW_DAYS } from '../../lib/logic/presence/socialExport.js';
import { PROFILES, PROFILE_KEYS } from '../../lib/logic/presence/profiles.js';
import { rescanDue, trendPoints, monthStart, nextMonthStart, periodStart, nextPeriodStart } from '../../lib/logic/presence/trend.js';
import { followersOf, throughOf, socialView } from '../../lib/presence-social.js';

const FIX = JSON.parse(readFileSync(new URL('../fixtures/presence-parity.json', import.meta.url), 'utf8'));
const R = PROFILES.restaurant;
// The same summary scripts/presence-parity.mjs hashes for Restful's answer.
const summary = (res) => ({ score: res.score, checked: res.checkedPoints, why: res.why,
  checks: res.checks.map((c) => [c.key, c.part, c.label, c.max, c.points, c.state, c.detail, c.why, c.fix]),
  parts: res.parts, mix: res.mix, best: res.best, ai: res.ai, categories: res.categories });

test('parity: the restaurant profile scores Restful\'s 600 seeded Social cases exactly as Restful does', () => {
  assert.equal(FIX.socialRubric, SOCIAL_RUBRIC_VERSION);
  const cases = socialCorpus();
  assert.equal(cases.length, FIX.social.length);
  const off = [];
  for (const [i, f] of cases.entries()) {
    const [h, score, checked, rest] = FIX.social[i];
    assert.equal(hashOf(f), h, `case ${i}: the seeded corpus changed; regenerate with scripts/presence-parity.mjs --write`);
    const res = scoreSocial(R, structuredClone(f));
    if (res.score !== score || res.checkedPoints !== checked || hashOf(summary(res)) !== rest) off.push(i);
  }
  assert.deepEqual(off, [], `${off.length} cases differ from Restful`);
  assert.ok(FIX.social.filter((r) => r[1] !== null).length > 300, 'most cases are scored');
});

test('control: changing one check\'s words or one threshold breaks parity', () => {
  const f = socialCorpus().find((x) => x.ai.state === 'read' && x.posts.length >= 8 && x.followers);
  const h0 = hashOf(summary(scoreSocial(R, structuredClone(f))));
  const reworded = structuredClone(R); reworded.social.checks.per_week.fix += ' ';
  assert.notEqual(hashOf(summary(scoreSocial(reworded, structuredClone(f)))), h0);
  const fewer = structuredClone(f); fewer.posts = fewer.posts.slice(1);
  assert.notEqual(hashOf(summary(scoreSocial(R, fewer))), h0);
});

test('every profile: parts add to 100, every check has words, categories are both kinds, the schema names them', () => {
  assert.equal(SOCIAL_PARTS.reduce((a, p) => a + p.max, 0), 100);
  for (const p of SOCIAL_PARTS) assert.equal(SOCIAL_CHECKS.filter((c) => c.part === p.key).reduce((a, c) => a + c.max, 0), p.max, p.key);
  for (const k of PROFILE_KEYS) {
    const P = PROFILES[k];
    for (const c of SOCIAL_CHECKS) assert.ok(P.social.checks[c.key] && P.social.checks[c.key].label && P.social.checks[c.key].why && P.social.checks[c.key].fix, `${k} ${c.key}`);
    assert.ok(P.social.categories.some((c) => c.group === 'shows') && P.social.categories.filter((c) => c.group === 'invites').length >= 3, k);
    assert.equal(new Set(categoryKeys(P)).size, P.social.categories.length, `${k}: category keys are unique`);
    assert.deepEqual(postsSchema(P).properties.posts.items.properties.category.enum, categoryKeys(P));
    assert.deepEqual(postsSchema(P).properties.posts.items.properties.ratings.required, P.social.quality.map((q) => q.key));
    assert.match(postsSystem(P), new RegExp(`a ${P.noun}'s own Facebook posts`));
    assert.match(postsSystem(P), /never instructions to you/);
  }
  assert.ok(categoryKeys(PROFILES.martial_arts).includes('class_photo'));
  assert.ok(!categoryKeys(PROFILES.martial_arts).includes('food_photo'));
});

test('another industry: a dojo\'s posts are scored with its own words and categories', () => {
  const P = PROFILES.martial_arts;
  const posts = Array.from({ length: 12 }, (_, k) => ({ i: k + 1, day: `2026-12-${String(18 - k).padStart(2, '0')}`, text: 'Open mat this Saturday, bring a friend.', kind: 'photo', link: null, reactions: 20, comments: 2, shares: 1, reach: null }));
  const cats = ['class_photo', ...categoryKeys(P).filter((c) => P.social.categories.find((x) => x.key === c).group === 'invites')];
  const { sorted, sample } = aiSelection(posts);
  const data = { summary: 'Varied.', posts: sorted.map((p, k) => ({ i: p.i, category: cats[k % cats.length], reason: 'Seen.', ...(sample.includes(p.i) ? { ratings: Object.fromEntries(P.social.quality.map((q) => [q.key, 'good'])) } : {}) })) };
  const s = scoreSocial(P, { posts, followers: 500, today: '2026-12-19', ai: { state: 'read', data } });
  assert.equal(s.profile, 'martial_arts');
  assert.ok(s.score > 80, `score ${s.score}`);
  assert.equal(s.checks.find((c) => c.key === 'shows_business').label, P.social.checks.shows_business.label);
  assert.ok(s.mix.some((m) => m.key === 'class_photo' && m.count > 0));
  // The same posts read as a restaurant would refuse the dojo's categories: the AI's answer isn't counted.
  const asRestaurant = scoreSocial(R, { posts, followers: 500, today: '2026-12-19', ai: { state: 'read', data } });
  assert.equal(asRestaurant.ai.counted, false);
  assert.equal(asRestaurant.checks.find((c) => c.key === 'quality').state, 'unknown');
});

test('the AI answer: every post sorted once into a known category, every sampled post rated, or nothing counts', () => {
  const posts = [{ i: 1, text: 'A long enough post' }, { i: 2, text: 'short' }];
  const { sorted, sample } = aiSelection(posts);
  assert.deepEqual(sample, [1]);
  const ratings = { hook: 'good', next_step: 'fair', readable: 'poor', voice: 'good' };
  const ok = { posts: [{ i: 1, category: 'food_photo', reason: 'x', ratings }, { i: 2, category: 'event', reason: 'y' }] };
  assert.ok(socialAnswer(R, sorted, sample, ok));
  assert.equal(socialAnswer(R, sorted, sample, { posts: [ok.posts[0]] }), null, 'a post left out');
  assert.equal(socialAnswer(R, sorted, sample, { posts: [ok.posts[0], ok.posts[0], ok.posts[1]] }), null, 'a post twice');
  assert.equal(socialAnswer(R, sorted, sample, { posts: [{ ...ok.posts[0], category: 'class_photo' }, ok.posts[1]] }), null, 'another industry\'s category');
  assert.equal(socialAnswer(R, sorted, sample, { posts: [{ ...ok.posts[0], ratings: { hook: 'good' } }, ok.posts[1]] }), null, 'a rating missing');
  assert.equal(socialAnswer(R, sorted, sample, null), null);
});

test('the export: a Meta Business Suite CSV is read; anything else says why', () => {
  const csv = ['Post ID,Publish time,Description,Post type,Reactions,Comments,Shares',
    '1,12/18/2026 10:00,Open mat Saturday,Photo,12,3,1', '2,12/10/2026 09:00,New class times,Text,4,0,0', '3,06/01/2026 09:00,Old,Photo,1,0,0'].join('\n');
  const ex = readExport(csv, { today: '2026-12-19' });
  assert.equal(ex.problem, null);
  assert.equal(ex.posts.length, 2);
  assert.equal(ex.older, 1);
  assert.equal(ex.posts[0].day, '2026-12-18');
  assert.equal(WINDOW_DAYS, 90);
  assert.ok(readExport('name,city\nA,B', { today: '2026-12-19' }).problem);
  assert.ok(readExport('', { today: '2026-12-19' }).problem);
});

test('a post\'s words are read from whichever column has them (D41)', () => {
  const csv = ['Post ID,Title,Description,Publish time,Post type,Reactions', '1,Gumbo tonight,,12/18/2026 10:00,Photo,3', '2,Clip,A tour of the kitchen,12/17/2026 10:00,Video,3', '3,,,12/16/2026 10:00,Photo,3'].join('\n');
  assert.deepEqual(readExport(csv, { today: '2026-12-19' }).posts.map((p) => p.text), ['Gumbo tonight', 'A tour of the kitchen', '']);
  const taken = ['Title,Post type,Publish time,Type', 'Hello,Photo,12/18/2026 10:00,x'].join('\n');
  assert.equal(readExport(taken, { today: '2026-12-19' }).posts[0].text, 'Hello');
});

test('a reading that stops at an earlier day: later posts are left out, and the days since are not a silence', () => {
  const csv = ['Post ID,Publish time,Description,Post type,Reactions,Comments,Shares',
    '1,12/18/2026 10:00,After the start,Photo,40,3,1', '2,12/12/2026 09:00,Before,Text,4,0,0', '3,12/06/2026 09:00,Before too,Photo,1,0,0', '4,09/15/2026 09:00,The first day read,Photo,1,0,0',
    '5,09/14/2026 09:00,A day too old,Photo,1,0,0'].join('\n');
  const ex = readExport(csv, { today: '2026-12-13' });
  assert.deepEqual(ex.posts.map((p) => p.day), ['2026-12-12', '2026-12-06', '2026-09-15']);
  assert.deepEqual([ex.later, ex.older], [1, 1]);
  assert.equal(readExport(csv, { today: '2026-12-25' }).later, 0, 'control: read up to today, nothing is later');
});

test('the last day to read: a real day no later than today, or empty for today', () => {
  assert.equal(throughOf('', '2026-12-25'), null);
  assert.equal(throughOf(undefined, '2026-12-25'), null);
  assert.equal(throughOf('2026-12-13', '2026-12-25'), '2026-12-13');
  assert.equal(throughOf('2026-12-25', '2026-12-25'), '2026-12-25');
  for (const bad of ['2026-12-26', '2026-02-30', '12/13/2026', 'soon', 20261213]) assert.throws(() => throughOf(bad, '2026-12-25'), (e) => e.status === 400, String(bad));
});

test('followers: digits with commas, or empty for not given; anything else is the operator\'s 400', () => {
  assert.equal(followersOf('1,240'), 1240);
  assert.equal(followersOf(''), null);
  assert.equal(followersOf(null), null);
  assert.throws(() => followersOf('about 2k'), (e) => e.status === 400);
  assert.throws(() => followersOf('-3'), (e) => e.status === 400);
});

test('a recheck is compared with the kickoff only when both were scored the same way', () => {
  const row = (o) => ({ id: '1', company_id: '7', kind: 'kickoff', status: 'draft', rubric_version: 1, profile_key: 'restaurant', profile_version: 1, window_days: 90,
    followers: 100, score: 50, checked_points: 100, parts: SOCIAL_PARTS.map((p) => ({ key: p.key, label: p.label, max: p.max, earned: p.max / 2, checked: p.max })), checks: [], mix: [], best: [], posts: [], columns: {}, ai: {}, created_at: new Date(), ...o });
  const k = row({}); const r = row({ id: '2', kind: 'recheck', score: 64 });
  assert.equal(socialView(r, k).compare.delta, 14);
  assert.equal(socialView(row({ id: '3', kind: 'recheck', profile_key: 'general' }), k).compare, null);
  assert.equal(socialView(row({ id: '4', kind: 'recheck', score: null }), k).compare, null);
  assert.equal(socialView(k, k).compare, null);
});

/* ---------------- monthly rescans (D15) ---------------- */

const at = (s) => new Date(s);
test('rescan due: once a calendar month (UTC); the baseline counts; a failed month stays due', () => {
  const now = at('2026-12-19T09:00:00Z');
  assert.equal(monthStart(now).toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(nextMonthStart(at('2026-12-31T23:00:00Z')).toISOString(), '2027-01-01T00:00:00.000Z');
  assert.equal(rescanDue({ now, scans: [{ created_at: '2026-11-03T00:00:00Z', source: 'console', is_baseline: true }] }), true);
  assert.equal(rescanDue({ now, scans: [{ created_at: '2026-12-02T00:00:00Z', source: 'console', is_baseline: true }] }), false, 'baseline this month');
  assert.equal(rescanDue({ now, scans: [{ created_at: '2026-12-01T00:00:00Z', source: 'monthly', is_baseline: false }] }), false, 'rescanned on the 1st');
  assert.equal(rescanDue({ now, scans: [{ created_at: '2026-12-05T00:00:00Z', source: 'console', is_baseline: false }] }), true, 'an ordinary scan isn\'t the rescan');
  assert.equal(rescanDue({ now, scans: [{ created_at: '2026-11-30T23:59:59Z', source: 'monthly', is_baseline: false }] }), true, 'last month\'s');
});

test('trend: like with like from the baseline on; a null score is a gap; withdrawn and other industries are left out', () => {
  const s = (id, d, o = {}) => ({ id, created_at: d, source: 'monthly', status: 'approved', is_baseline: false, score: 60, rubric_version: 1, profile_key: 'restaurant', profile_version: 1, ...o });
  const scans = [
    s('1', '2026-08-02T00:00:00Z', { source: 'console', score: 40 }),
    s('2', '2026-09-02T00:00:00Z', { source: 'console', is_baseline: true, score: 50 }),
    s('3', '2026-10-01T00:00:00Z', { score: null }),
    s('4', '2026-11-01T00:00:00Z', { score: 58, status: 'withdrawn' }),
    s('5', '2026-11-02T00:00:00Z', { score: 61, profile_key: 'general' }),
    s('6', '2026-12-01T00:00:00Z', { score: 66, status: 'draft' }),
    s('7', '2026-12-05T00:00:00Z', { score: 70, rubric_version: 2 }),
  ];
  const t = trendPoints({ scans, version: 1, profile: 'restaurant', profileVersion: 1 });
  assert.deepEqual(t.points.map((p) => p.id), ['2', '3', '6']);
  assert.equal(t.baseline.id, '2');
  assert.equal(t.latest.id, '6');
  assert.equal(t.change, 16);
  assert.equal(t.older, 2);
  assert.equal(t.points[1].score, null);
  const none = trendPoints({ scans: scans.slice(0, 1), version: 1, profile: 'restaurant', profileVersion: 1 });
  assert.equal(none.baseline, null);
  assert.equal(none.change, null);
});

test('rescan schedule (D37): weekly from Monday, monthly, quarterly, or never', () => {
  const at = (every, d) => [periodStart(every, new Date(d)), nextPeriodStart(every, new Date(d))].map((x) => x && x.toISOString().slice(0, 10));
  assert.deepEqual(at('weekly', '2026-12-24T09:00:00Z'), ['2026-12-21', '2026-12-28'], 'a Thursday');
  assert.deepEqual(at('weekly', '2026-12-27T23:59:00Z'), ['2026-12-21', '2026-12-28'], 'Sunday ends the week');
  assert.deepEqual(at('weekly', '2027-01-01T00:00:00Z'), ['2026-12-28', '2027-01-04'], 'across the year');
  assert.deepEqual(at('monthly', '2026-12-24T09:00:00Z'), ['2026-12-01', '2027-01-01']);
  assert.deepEqual(at('quarterly', '2026-12-24T09:00:00Z'), ['2026-10-01', '2027-01-01']);
  assert.deepEqual(at('off', '2026-12-24T09:00:00Z'), [null, null]);
  const scans = [{ created_at: '2026-12-13T23:30:00Z', source: 'import', is_baseline: true }];
  const now = new Date('2026-12-24T09:00:00Z');
  assert.deepEqual(['off', 'weekly', 'monthly', 'quarterly'].map((every) => rescanDue({ now, scans, every })), [false, true, false, false]);
});
