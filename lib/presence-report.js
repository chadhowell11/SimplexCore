// @ts-check
// The printed Presence reports (D24), after Restful's one-pager (presence-report, D330, D335, D342, D343) and kickoff
// report (presence-kickoff, D338, D341): what a business owner is handed, in the brand of the platform selling to it
// (lib/logic/presence/sellers.js). Read-only: assembled from the scans and social readings already kept, with nothing
// new fetched and nothing written. A draft prints too (an operator may print before approving); the page says so on
// screen and never on paper.
import { corePool } from './db.js';
import { HttpError } from './errors.js';
import { getScan } from './presence-store.js';
import { getSocial } from './presence-social.js';
import { profileFor, DEFAULT_PROFILE } from './logic/presence/profiles.js';
import { SCORE_SCALE } from './logic/presence/score.js';
import { SOCIAL_PARTS, MIN_SOCIAL_POINTS } from './logic/presence/social.js';
import { WINDOW_DAYS } from './logic/presence/socialExport.js';
import { SELLER_KEYS, sellerFor, defaultSeller, pointsFor, sellerBrand } from './logic/presence/sellers.js';

const q = (/** @type {string} */ sql, /** @type {any[]} */ params = []) => corePool().query(sql, params).then((r) => r.rows);
const iso = (/** @type {any} */ d) => (d instanceof Date ? d.toISOString() : d);
const isId = (/** @type {unknown} */ v) => /^\d{1,18}$/.test(String(v));

/** How many opportunities a one-pager lists (Restful's report lists the scan's top five). */
export const REPORT_FIXES = 5;

/** The groups of the social mix, in words. */
export const SOCIAL_GROUP_WORDS = Object.freeze({ invites: 'Invite people in', shows: 'Show the business' });

/**
 * The seller a report wears: the one asked for, or the default for this business. 400 for one that doesn't exist.
 * @param {unknown} asked @param {string} profileKey @param {string[]} linkedProducts
 */
function pickSeller(asked, profileKey, linkedProducts) {
  if (asked != null && asked !== '') {
    const s = sellerFor(asked);
    if (!s) throw new HttpError(400, 'VALIDATION', `Unknown brand "${String(asked)}". Brands: ${SELLER_KEYS.join(', ')}.`);
    return s;
  }
  return /** @type {import('./logic/presence/sellers.js').Seller} */ (sellerFor(defaultSeller({ profileKey, linkedProducts })));
}

/** Every brand, for the picker: whether it has points for this industry. @param {'presence' | 'social'} kind @param {string} profileKey */
const brandChoices = (kind, profileKey) => SELLER_KEYS.map((k) => {
  const s = /** @type {import('./logic/presence/sellers.js').Seller} */ (sellerFor(k));
  return { key: s.key, name: s.name, helps: Boolean(s[kind][profileKey] && s[kind][profileKey].length) };
});

/** The words a report uses for this industry. @param {string} profileKey */
function industryWords(profileKey) {
  const P = profileFor(profileKey) || profileFor(DEFAULT_PROFILE);
  return { key: /** @type {any} */ (P).key, label: /** @type {any} */ (P).label, noun: /** @type {any} */ (P).noun, people: /** @type {any} */ (P).people };
}

/**
 * One scan as its one-pager: the score and its place on the scale, the four areas, the local searches, the biggest
 * opportunities, the design grade, how the seller helps (when it has points for this industry) and how we score.
 * @param {string} id @param {unknown} brand
 */
export async function scanReport(id, brand) {
  const d = await getScan(id);
  const s = d.scan; const r = s.result || {}; const f = s.facts || {};
  const seller = pickSeller(brand, s.profile_key, d.links.map((/** @type {any} */ l) => l.product_key));
  const design = f.design && f.design.state === 'read' && Array.isArray(f.design.items) ? f.design : null;
  const checks = (r.checks || []).map((/** @type {any} */ c) => (c.key === 'design' && design ? { ...c, items: design.items } : c));
  const place = f.google && f.google.place;
  const search = f.search && f.search.state === 'read' && Array.isArray(f.search.queries) && f.search.queries.length
    ? { queries: f.search.queries.map((/** @type {any} */ x) => ({ q: x.q, rank: x.rank ?? null })), no_listing: f.search.by === 'website', ahead: (f.search.ahead || []).map((/** @type {any} */ a) => ({ name: a.name || null })) }
    : null;
  return {
    scan: {
      id: String(s.id), status: s.status, created_at: iso(s.created_at), name: s.company_name, website: s.company_website || null,
      address: (place && place.address) || null, score: s.score, level: r.level || null, band: r.band || null,
      checked_points: r.checkedPoints ?? null, pillars: r.pillars || [], checks, fixes: (r.fixes || []).slice(0, REPORT_FIXES),
      search, design: design ? { summary: design.summary || null, count: design.items.length } : null,
      rubric_version: s.rubric_version, profile_version: s.profile_version,
    },
    industry: industryWords(s.profile_key),
    rubric: d.rubric ? { scale: d.rubric.scale, pillars: d.rubric.pillars } : { scale: SCORE_SCALE, pillars: [] },
    seller: sellerBrand(seller), brands: brandChoices('presence', s.profile_key),
    strategy: pointsFor(seller, 'presence', s.profile_key, r.checks || []),
  };
}

/**
 * One business's kickoff report: its Presence Score baseline (else its latest scan) beside its latest Social score,
 * with the social parts, the mix, the best posts, the biggest opportunities and how the seller starts. Withdrawn
 * scans and readings are never used. 404 for no such business.
 * @param {string} companyId @param {unknown} brand
 */
export async function kickoffReport(companyId, brand) {
  if (!isId(companyId)) throw new HttpError(404, 'NO_SUCH_COMPANY', 'There is no such business.');
  const company = (await q('select id, name, website, industry from core.companies where id = $1', [companyId]))[0];
  if (!company) throw new HttpError(404, 'NO_SUCH_COMPANY', 'There is no such business.');
  const base = (await q(`select id, created_at, score, result, is_baseline, status from core.presence_scans
    where company_id = $1 and status <> 'withdrawn' order by is_baseline desc, created_at desc, id desc limit 1`, [companyId]))[0] || null;
  const latestId = (await q(`select id from core.presence_social where company_id = $1 and status <> 'withdrawn'
    order by created_at desc, id desc limit 1`, [companyId]))[0];
  const social = latestId ? await getSocial(String(latestId.id)) : null;
  const runs = (await q(`select id, created_at, kind, score, status from core.presence_social where company_id = $1 and status <> 'withdrawn'
    order by created_at desc, id desc limit 20`, [companyId])).map((x) => ({ id: String(x.id), created_at: iso(x.created_at), kind: x.kind, score: x.score, status: x.status }));
  const linked = (await q('select product_key from core.company_links where company_id = $1', [companyId])).map((x) => x.product_key);
  const profileKey = social ? social.profile : company.industry;
  const seller = pickSeller(brand, profileKey, linked);
  return {
    company: { id: String(company.id), name: company.name, website: company.website || null },
    industry: industryWords(profileKey),
    baseline: base ? { id: String(base.id), created_at: iso(base.created_at), score: base.score, level: (base.result && base.result.level) || null,
      band: (base.result && base.result.band) || null, is_baseline: base.is_baseline, status: base.status } : null,
    social: social ? { ...social, fixes: social.fixes } : null,
    runs,
    meta: { parts: SOCIAL_PARTS, scale: SCORE_SCALE, groups: SOCIAL_GROUP_WORDS, window_days: WINDOW_DAYS, min_points: MIN_SOCIAL_POINTS },
    seller: sellerBrand(seller), brands: brandChoices('social', profileKey),
    strategy: social ? pointsFor(seller, 'social', profileKey, social.checks) : [],
  };
}
