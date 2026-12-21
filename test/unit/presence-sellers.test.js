// The printed reports' sellers (D24): Restful's "How Restful can help" and "How Restful starts" word for word on the
// 2,100 seeded cases (fixture from scripts/presence-parity.mjs), every point tied to checks that exist, the ordering and
// the default brand, each with a control.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { corpus, socialCorpus, hashOf, toCoreFacts } from '../helpers/presence-corpus.js';
import { readSiteSignals } from '../../lib/logic/presence/site.js';
import { scorePresence, checksFor } from '../../lib/logic/presence/score.js';
import { scoreSocial, SOCIAL_CHECKS } from '../../lib/logic/presence/social.js';
import { PROFILES, PROFILE_KEYS } from '../../lib/logic/presence/profiles.js';
import { SELLERS, SELLER_KEYS, DEFAULT_SELLER, sellerFor, defaultSeller, pointsFor, sellerBrand } from '../../lib/logic/presence/sellers.js';

const FIX = JSON.parse(readFileSync(new URL('../fixtures/presence-strategy-parity.json', import.meta.url), 'utf8'));
const R = PROFILES.restaurant;
const summary = (pts) => pts.map((p) => [p.key, p.title, p.body, p.lost, (p.checks || []).join(' ')]);

/** Every case's strategy, as the parity script hashes it. @param {any} seller */
function hashes(seller = SELLERS.restful) {
  const out = [];
  for (const { page, facts } of corpus()) {
    const checks = scorePresence(toCoreFacts(facts, readSiteSignals(page.html, page.url, R, page.headers)), R).checks;
    out.push(hashOf(summary(pointsFor(seller, 'presence', 'restaurant', checks))));
  }
  for (const f of socialCorpus()) out.push(hashOf(summary(pointsFor(seller, 'social', 'restaurant', scoreSocial(R, structuredClone(f)).checks).map((p) => ({ ...p, checks: [] })))));
  return out;
}

test('parity: Restful\'s points come out exactly as Restful\'s own, on 2,100 seeded cases', () => {
  const got = hashes();
  assert.equal(got.length, FIX.cases.length);
  const off = got.map((h, i) => (h === FIX.cases[i] ? null : i)).filter((i) => i !== null);
  assert.deepEqual(off, [], `${off.length} cases differ from Restful`);
});

test('control: changing one word or one check of Restful\'s points breaks parity', () => {
  const reworded = structuredClone(SELLERS.restful);
  reworded.presence.restaurant[2].body += ' ';
  assert.notDeepEqual(hashes(reworded), FIX.cases);
  const rewired = structuredClone(SELLERS.restful);
  rewired.social.restaurant[3].checks = ['shows_restaurant'];   // Restful's name for the check, not this engine's
  assert.notDeepEqual(hashes(rewired), FIX.cases);
});

test('every point answers checks its industry really has, and every industry a seller names is a profile', () => {
  const social = new Set(SOCIAL_CHECKS.map((c) => c.key));
  for (const s of Object.values(SELLERS)) {
    for (const ind of s.industries) assert.ok(PROFILE_KEYS.includes(ind), `${s.key}: ${ind} is not a profile`);
    for (const [ind, pts] of Object.entries(s.presence)) {
      assert.ok(s.industries.includes(ind), `${s.key} has presence points for ${ind} but doesn't sell to it`);
      const keys = new Set(checksFor(PROFILES[ind]).map((c) => c.key));
      for (const p of pts) for (const k of p.checks) assert.ok(keys.has(k), `${s.key}/${ind}/${p.key}: no check "${k}"`);
    }
    for (const [ind, pts] of Object.entries(s.social)) {
      assert.ok(s.industries.includes(ind), `${s.key} has social points for ${ind} but doesn't sell to it`);
      for (const p of pts) for (const k of p.checks) assert.ok(social.has(k), `${s.key}/${ind}/${p.key}: no social check "${k}"`);
    }
  }
  // Control: a point naming a check that doesn't exist is caught by the same test's rule.
  const keys = new Set(checksFor(R).map((c) => c.key));
  assert.equal(keys.has('menu'), false, 'Restful\'s "menu" is "offer" here');
});

test('each seller is a platform SimplexCore watches, or SimplexIT itself', () => {
  const sql = readFileSync(new URL('../../migrations/0001_core.sql', import.meta.url), 'utf8');
  for (const k of SELLER_KEYS) if (k !== DEFAULT_SELLER) assert.match(sql, new RegExp(`\\('${k}',`), `${k} is not a product`);
  assert.equal(SELLERS.ownhealth, undefined, 'OwnHealth sells no Presence Score');
  assert.equal(sellerFor('nope'), null);
  assert.equal(sellerFor('toString'), null);
});

test('pointsFor: biggest loss first, unknown and not-applicable lose nothing, at most four, none without points', () => {
  const c = (key, points, max, state = points === max ? 'pass' : 'fail') => ({ key, points, max, state });
  const checks = [c('offer', 0, 8), c('key_action', 3, 6), c('recent_posts', 0, 3), c('speed', 0, 4, 'unknown'), c('google_hours', 1, 2), c('own_domain', 0, 2, 'na')];
  const pts = pointsFor(SELLERS.restful, 'presence', 'restaurant', checks);
  assert.deepEqual(pts.map((p) => [p.key, p.lost]), [['menu', 8], ['ordering', 3], ['social', 3], ['google', 1]]);
  assert.deepEqual(pts[0].checks, ['offer']);
  assert.ok(pts.every((p) => !p.body.includes('{{platform}}')));
  assert.equal(pointsFor(SELLERS.restful, 'presence', 'restaurant', checks, 2).length, 2);
  assert.deepEqual(pointsFor(SELLERS.restful, 'presence', 'martial_arts', checks), [], 'Restful has nothing to say to a school');
  assert.deepEqual(pointsFor(SELLERS.simplexit, 'presence', 'restaurant', checks), []);
  assert.deepEqual(pointsFor(SELLERS.restful, 'presence', 'restaurant', checks.map((x) => ({ ...x, points: x.max, state: 'pass' }))), [], 'nothing lost, nothing offered');
  // Ties keep the seller's own order: ordering (3) is listed before social (3).
  assert.ok(pts.findIndex((p) => p.key === 'ordering') < pts.findIndex((p) => p.key === 'social'));
  const tat = pointsFor(SELLERS.tatamiway, 'presence', 'martial_arts', checks);
  assert.ok(tat.length && tat.every((p) => p.body.includes('TatamiWay') || !p.body.includes('{{')), 'TatamiWay names itself');
});

test('the default brand: a linked platform that sells to the industry, else the industry\'s platform, else SimplexIT', () => {
  assert.equal(defaultSeller({ profileKey: 'restaurant' }), 'restful');
  assert.equal(defaultSeller({ profileKey: 'martial_arts' }), 'tatamiway');
  assert.equal(defaultSeller({ profileKey: 'general' }), 'simplexit');
  assert.equal(defaultSeller({ profileKey: 'general', linkedProducts: ['tatamiway'] }), 'tatamiway');
  assert.equal(defaultSeller({ profileKey: 'restaurant', linkedProducts: ['tatamiway', 'restful'] }), 'restful');
  assert.equal(defaultSeller({ profileKey: 'restaurant', linkedProducts: ['ownhealth'] }), 'restful', 'a link to a platform that sells nothing is passed over');
});

test('a brand carries no points to the browser, only what the page draws', () => {
  for (const s of Object.values(SELLERS)) {
    const b = sellerBrand(s);
    assert.equal('presence' in b || 'social' in b, false);
    for (const c of [b.band.bg, b.band.fg, b.band.rule, b.paper, b.ink]) assert.match(c, /^#[0-9A-F]{6}$/i);
    if (b.logo) {
      assert.match(b.logo.src, /^\/brand\/[a-z0-9-]+\.png$/);
      assert.ok(existsSync(new URL(`../../console${b.logo.src}`, import.meta.url)), `${s.key}: ${b.logo.src} is not in console/`);
    }
  }
});
