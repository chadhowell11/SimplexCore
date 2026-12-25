// A Restful baseline brought in (D37): its score, date and every check are kept as Restful had them; only renamed keys
// change, and a row that doesn't add up is refused. scripts/presence-parity.mjs checks 1,500 real Restful results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restfulRow } from '../helpers/restful-row.js';
import { fromRestful, RESTFUL_RUBRIC, RESTFUL_PROFILE_VERSION } from '../../lib/logic/presence/import.js';
import { PROFILES } from '../../lib/logic/presence/profiles.js';
import { readFileSync } from 'node:fs';

test('import: a Restful result reads as one scored here, renamed checks and design items included', () => {
  const { row, result } = restfulRow();
  assert.ok(row.checks.some((c) => c.key === 'menu') && !row.checks.some((c) => c.key === 'offer'), 'control: the row speaks Restful');
  const got = fromRestful(row);
  assert.equal(got.problem, null);
  assert.deepEqual(got.result, result);
  assert.deepEqual(got.facts.terms, { what: row.facts.terms.cuisine, area: row.facts.terms.area });
  assert.ok(got.facts.design.items.some((i) => i.key === 'offer_easy') && !('restful' in got.facts));
});

test('import: refused when the rules differ, a check is missing, or the points don\'t add up', () => {
  const { row } = restfulRow();
  assert.match(fromRestful({ ...row, rubric_version: 2 }).problem, /rules version 2/);
  assert.match(fromRestful({ ...row, checks: row.checks.slice(1) }).problem, /list of checks/);
  assert.match(fromRestful({ ...row, score: row.score + 1 }).problem, /add up to/);
  assert.match(fromRestful({ ...row, checked_points: row.checked_points - 1 }).problem, /add up to/);
});

test('import: the rubric it accepts is the one the restaurant profile is held equal to', () => {
  const fix = JSON.parse(readFileSync(new URL('../fixtures/presence-parity.json', import.meta.url), 'utf8'));
  assert.equal(RESTFUL_RUBRIC, fix.rubric);
  assert.equal(RESTFUL_PROFILE_VERSION, PROFILES.restaurant.version);
});
