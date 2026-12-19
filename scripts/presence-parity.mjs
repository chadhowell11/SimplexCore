#!/usr/bin/env node
// Parity with Restful's Presence Score (D12). Scores the seeded corpus (test/helpers/presence-corpus.js) with Restful's
// own engine, read straight from a checkout of rest-platform, and with SimplexCore's restaurant profile, and compares
// every case: the score, the points that could be checked, and each check's state, points and words.
//
//   node scripts/presence-parity.mjs [path-to-rest-platform]          compare, print the result, exit 1 on any difference
//   node scripts/presence-parity.mjs [path-to-rest-platform] --write  also write test/fixtures/presence-parity.json,
//                                                                     which npm test checks without needing Restful
//
// It only reads Restful's files; it never changes them.
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { writeFileSync, existsSync } from 'node:fs';
import { corpus, searchCases, hashOf, toCoreFacts, KEY_MAP, socialCorpus, SOCIAL_KEY_MAP } from '../test/helpers/presence-corpus.js';
import { scoreSocial as coreSocial } from '../lib/logic/presence/social.js';
import { readSiteSignals as coreSignals } from '../lib/logic/presence/site.js';
import { scorePresence as coreScore, termsFor, localSearches as coreSearches } from '../lib/logic/presence/score.js';
import { PROFILES } from '../lib/logic/presence/profiles.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const write = args.includes('--write');
const restRoot = resolve(args.find((a) => !a.startsWith('--')) || join(HERE, '..', '..', 'rest-platform'));
const scoreFile = join(restRoot, 'lib', 'logic', 'presenceScore.js');
if (!existsSync(scoreFile)) { console.error(`No Restful checkout at ${restRoot} (expected lib/logic/presenceScore.js).`); process.exit(2); }
const R = await import(pathToFileURL(scoreFile).href);
const S = await import(pathToFileURL(join(restRoot, 'lib', 'logic', 'presenceSite.js')).href);
const P = PROFILES.restaurant;

/** A result as compared: score, checked points, each check as key:state:points, a hash of every check's words, the fixes' order.
 * The fixture keeps the score, the checked points and one hash of the rest (the script prints the full difference). */
const summary = (/** @type {any} */ res, /** @type {(k: string) => string} */ keyOf, /** @type {(c: any) => string} */ detailOf) => ({
  score: res.score, checked: res.checkedPoints,
  checks: res.checks.map((/** @type {any} */ c) => `${keyOf(c.key)}:${c.state}:${c.points}`).join(' '),
  words: hashOf(res.checks.map((/** @type {any} */ c) => [keyOf(c.key), detailOf(c)])),
  fixes: res.fixes.map((/** @type {any} */ c) => keyOf(c.key)).join(' '),
});
// The three checks Restful reads from its own rows (source "restful") say "on Restful" where SimplexCore says "on a
// SimplexIT platform"; only that unknown wording may differ, never a state or a point.
const PLATFORM_WORDS = new Map([['Checked once the restaurant is on Restful.', 'Checked once the business is on a SimplexIT platform.']]);
const restDetail = (/** @type {any} */ c) => PLATFORM_WORDS.get(c.detail) || c.detail;

const cases = corpus();
let diffs = 0;
const rows = [];
const scores = [];
for (const [i, { page, facts }] of cases.entries()) {
  const rSignals = S.readSiteSignals(page.html, page.url, page.headers);
  const rFacts = { ...facts, website: facts.website.state === 'read' ? { ...facts.website, signals: rSignals } : facts.website };
  const rest = summary(R.scorePresence(rFacts), (k) => KEY_MAP[k] || k, restDetail);
  const core = summary(coreScore(toCoreFacts(facts, coreSignals(page.html, page.url, P, page.headers)), P), (k) => k, (c) => c.detail);
  scores.push(rest.score);
  rows.push([hashOf({ page, facts }), rest.score, rest.checked, hashOf([rest.checks, rest.words, rest.fixes])]);
  if (JSON.stringify(rest) !== JSON.stringify(core)) {
    diffs++;
    if (diffs <= 5) console.log(`case ${i} differs:\n  Restful      ${JSON.stringify(rest)}\n  SimplexCore  ${JSON.stringify(core)}`);
  }
}

const searches = searchCases().map((x) => {
  const cuisine = R.cuisineOf(x.primaryType, x.types);
  return { h: hashOf(x), cuisine, queries: R.localSearches({ cuisine, area: x.area, city: x.city }) };
});
let searchDiffs = 0;
for (const [i, x] of searchCases().entries()) {
  const what = termsFor(P, { primaryType: x.primaryType, types: x.types });
  const qs = coreSearches(P, { what, area: x.area, city: x.city });
  if (JSON.stringify(what) !== JSON.stringify(searches[i].cuisine) || JSON.stringify(qs) !== JSON.stringify(searches[i].queries)) {
    searchDiffs++;
    if (searchDiffs <= 5) console.log(`search case ${i} differs: Restful ${JSON.stringify(searches[i])} SimplexCore ${JSON.stringify({ what, qs })}`);
  }
}

const scored = scores.filter((s) => s !== null);
console.log(`${cases.length} pages and fact sets: ${cases.length - diffs} identical, ${diffs} different (score, points checked, every check's state, points and words, and the order of fixes).`);
console.log(`  ${scored.length} scored (${Math.min(...scored)} to ${Math.max(...scored)}), ${cases.length - scored.length} too thin to score.`);
console.log(`${searches.length} search-word cases: ${searches.length - searchDiffs} identical, ${searchDiffs} different.`);
// The Social score (D13): Restful's lib/logic/socialScore.js against the restaurant profile's words.
const RS = await import(pathToFileURL(join(restRoot, 'lib', 'logic', 'socialScore.js')).href);
/** @param {any} res @param {(k: string) => string} keyOf */
const socialSummary = (res, keyOf) => ({ score: res.score, checked: res.checkedPoints, why: res.why,
  checks: res.checks.map((/** @type {any} */ c) => [keyOf(c.key), c.part, c.label, c.max, c.points, c.state, c.detail, c.why, c.fix]),
  parts: res.parts, mix: res.mix, best: res.best, ai: res.ai, categories: res.categories });
const social = [];
let socialDiffs = 0;
for (const [i, f] of socialCorpus().entries()) {
  const rest = socialSummary(RS.scoreSocial(structuredClone(f)), (k) => SOCIAL_KEY_MAP[k] || k);
  const core = socialSummary(coreSocial(P, structuredClone(f)), (k) => k);
  social.push([hashOf(f), rest.score, rest.checked, hashOf(rest)]);
  if (JSON.stringify(rest) !== JSON.stringify(core)) {
    socialDiffs++;
    if (socialDiffs <= 5) console.log(`social case ${i} differs:\n  Restful      ${JSON.stringify(rest).slice(0, 1500)}\n  SimplexCore  ${JSON.stringify(core).slice(0, 1500)}`);
  }
}
console.log(`${social.length} Social cases: ${social.length - socialDiffs} identical, ${socialDiffs} different (score, every check's state, points and words, the mix, the best posts).`);

if (write) {
  const out = join(HERE, '..', 'test', 'fixtures', 'presence-parity.json');
  writeFileSync(out, `${JSON.stringify({ about: 'Restful\'s Presence Score on the seeded corpus (scripts/presence-parity.mjs). Do not edit by hand.', restful: hashOf([R.PRESENCE_RUBRIC_VERSION, R.PRESENCE_CHECKS]), rubric: R.PRESENCE_RUBRIC_VERSION, cases: rows, searches, socialRubric: RS.SOCIAL_RUBRIC_VERSION, social }, null, 0)}\n`);
  console.log(`Wrote ${out}.`);
}
process.exit(diffs || searchDiffs || socialDiffs ? 1 : 0);
