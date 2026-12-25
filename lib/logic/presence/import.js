// @ts-check
// A Restful baseline as a SimplexCore scan (D37). Pure. The score, each check's state, points and words, and the date
// are Restful's own, never worked out again: Restful's rubric 3 and the restaurant profile here give identical results
// (D12), so only the names that changed when the engine left restaurants behind are translated. A row that doesn't add
// up, or was scored by rules this profile doesn't match, is refused with why, never kept half right.
import { RUBRIC_VERSION, PILLAR_KEYS, PILLAR_LABELS, MIN_SCORED_POINTS, checksFor, presenceBand, scaleFor } from './score.js';
import { PROFILES } from './profiles.js';

/** The Restful rubric the restaurant profile, at the version below, is held equal to (scripts/presence-parity.mjs). */
export const RESTFUL_RUBRIC = 3;
export const RESTFUL_PROFILE_VERSION = 1;
const KEYS = /** @type {Record<string, string>} */ ({ menu: 'offer', direct_order: 'key_action' });
const DESIGN_KEYS = /** @type {Record<string, string>} */ ({ menu_easy: 'offer_easy' });
const designItems = (/** @type {any} */ items) => (Array.isArray(items) ? items.map((it) => (it && DESIGN_KEYS[it.key] ? { ...it, key: DESIGN_KEYS[it.key] } : it)) : items);

/**
 * @param {any} row one row of Restful's simplexcore.presence_baselines view (setup/restful.sql)
 * @returns {{ problem: string } | { problem: null, result: any, facts: any }}
 */
export function fromRestful(row) {
  const P = PROFILES.restaurant;
  if (row.rubric_version !== RESTFUL_RUBRIC || P.version !== RESTFUL_PROFILE_VERSION) {
    return { problem: `it was scored with Restful's rules version ${row.rubric_version}, which can't be compared with the rules here. Rescan the baseline in Restful first, or keep it there` };
  }
  const defs = checksFor(P);
  const given = new Map((Array.isArray(row.checks) ? row.checks : []).map((/** @type {any} */ c) => [KEYS[c.key] || c.key, c]));
  if (given.size !== defs.length || !defs.every((d) => given.has(d.key) && given.get(d.key).max === d.max)) return { problem: 'its list of checks isn\'t the one these rules have' };
  const checks = defs.map((d) => {
    const c = given.get(d.key);
    return { ...c, key: d.key, pillar: d.pillar, source: d.source, ...(c.items ? { items: designItems(c.items) } : {}) };
  });
  const counted = (/** @type {any} */ c) => c.state !== 'unknown' && c.state !== 'na';
  const pillars = PILLAR_KEYS.map((k) => {
    const mine = checks.filter((c) => c.pillar === k && counted(c));
    const pp = P.pillars[/** @type {'found'} */ (k)];
    return { key: k, label: /** @type {any} */ (PILLAR_LABELS)[k], question: pp.question, max: pp.max,
      checked: mine.reduce((a, c) => a + c.max, 0), earned: mine.reduce((a, c) => a + c.points, 0) };
  });
  const checkedPoints = pillars.reduce((a, p) => a + p.checked, 0);
  const earned = pillars.reduce((a, p) => a + p.earned, 0);
  const adds = checkedPoints >= MIN_SCORED_POINTS ? Math.round((100 * earned) / checkedPoints) : null;
  if (adds !== row.score || checkedPoints !== row.checked_points) return { problem: `its checks add up to ${adds ?? 'no score'} on ${checkedPoints} points, not the ${row.score ?? 'no score'} on ${row.checked_points} it says` };
  const order = (/** @type {string} */ k) => defs.findIndex((x) => x.key === k);
  const { restful, terms, ...rest } = row.facts || {};
  return {
    problem: null,
    result: { version: RUBRIC_VERSION, profile: P.key, profileVersion: P.version, score: row.score, band: presenceBand(row.score),
      level: row.score === null ? null : /** @type {any} */ (scaleFor(row.score)).label, checkedPoints,
      why: row.score === null ? `Only ${checkedPoints} of 100 points could be checked, too few to score.` : null, pillars, checks,
      fixes: checks.filter((c) => counted(c) && c.points < c.max).sort((a, b) => (b.max - b.points) - (a.max - a.points) || order(a.key) - order(b.key)) },
    // The website's signals stay as Restful read them; nothing here scores kept facts again.
    facts: { ...rest, terms: terms ? { what: terms.cuisine ?? null, area: terms.area ?? null } : null,
      ...(rest.design ? { design: { ...rest.design, items: designItems(rest.design.items) } } : {}), ...(restful ? { platform: restful } : {}) },
  };
}
