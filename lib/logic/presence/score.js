// @ts-check
// The Presence Score (D11): how easily customers find a business online, trust what they see, choose it, and see it's
// alive. PURE: lib/presence.js gathers the facts (the home page, Google's listing, Google's speed test, where the
// business shows in local searches, the AI design grade) and this turns them into a score out of 100 that a person can
// check line by line, for one industry profile (profiles.js).
//
// Ported from Restful (rest-platform lib/logic/presenceScore.js, rubric 3), whose rules it keeps:
//   - Every check names what it looked at, why it matters and how to fix it.
//   - A check we couldn't make ("unknown") or that doesn't apply ("na") is left out of the total, never counted as a
//     fail. The result says how many points could be checked; below MIN_SCORED_POINTS there is no score, only why.
//   - The rubric has a version and so does the profile; a scan keeps both, so a trend never jumps because the ruler changed.
//   - No dollar figure. A miss is named concretely.
// Points are written as fractions of each check's weight (`part(n, d)`), so the restaurant profile, whose weights are
// Restful's, gives Restful's points exactly, and a profile that weighs a check differently scales it.
import { mentions } from './site.js';
import { ELSEWHERE } from './profiles.js';

export const RUBRIC_VERSION = 1;
/** Below this many checkable points out of 100 there's too little to score honestly. */
export const MIN_SCORED_POINTS = 40;
export const PILLAR_KEYS = Object.freeze(['found', 'trusted', 'chosen', 'active']);
export const PILLAR_LABELS = Object.freeze({ found: 'Found', trusted: 'Trusted', chosen: 'Chosen', active: 'Active' });
export const DESIGN_RATINGS = Object.freeze(['good', 'fair', 'poor']);

/**
 * Every check, in the order the report lists them; its weight and words come from the profile. `source` says which fact
 * it reads: website, google (the listing), speed (Google's test), search (local searches), design (the AI grade),
 * platform (the business's own records on a SimplexIT platform, once it is on one).
 */
export const CHECKS = Object.freeze([
  ['maps_rank', 'found', 'search'], ['title', 'found', 'website'], ['description', 'found', 'website'], ['h1', 'found', 'website'],
  ['schema', 'found', 'website'], ['own_domain', 'found', 'website'], ['indexable', 'found', 'website'], ['alt_text', 'found', 'website'],
  ['rating', 'trusted', 'google'], ['review_count', 'trusted', 'google'], ['google_hours', 'trusted', 'google'], ['google_website', 'trusted', 'google'],
  ['google_photos', 'trusted', 'google'], ['service_options', 'trusted', 'google'], ['phone_match', 'trusted', 'google'],
  ['offer', 'chosen', 'website'], ['key_action', 'chosen', 'website'], ['design', 'chosen', 'design'], ['speed', 'chosen', 'speed'],
  ['phone_quality', 'chosen', 'speed'], ['mobile', 'chosen', 'website'], ['hours_on_site', 'chosen', 'website'], ['contact', 'chosen', 'website'],
  ['sharing', 'chosen', 'website'],
  ['recent_review', 'active', 'google'], ['site_updated', 'active', 'website'], ['coming_up', 'active', 'website'],
  ['review_replies', 'active', 'platform'], ['recent_posts', 'active', 'platform'], ['fresh_content', 'active', 'platform'],
].map(([key, pillar, source]) => Object.freeze({ key, pillar, source })));

/** The source states that mean a fact couldn't be read, and how each is said. A source with none of these was read. */
const SOURCE_WORDS = Object.freeze({
  website: Object.freeze({ none: 'No website to check.', unreachable: 'Couldn\'t read the website', not_html: 'The website address isn\'t a web page' }),
  google: Object.freeze({ not_configured: 'Not checked: Google isn\'t connected on this server.', off: 'Not checked: Google checks are switched off.', none: 'Not checked: no Google listing was chosen.', not_found: 'Not checked: no Google listing matched.', unreachable: 'Couldn\'t read Google' }),
  speed: Object.freeze({ not_configured: 'Not checked: the speed test isn\'t connected on this server.', off: 'Not checked: the speed test is switched off.', none: 'No website to test.', unreachable: 'Couldn\'t run Google\'s speed test' }),
  search: Object.freeze({ not_configured: 'Not checked: Google isn\'t connected on this server.', off: 'Not checked: Google checks are switched off.', none: 'Not checked: no Google listing to look for.', no_town: 'Not checked: the website doesn\'t say which town it is in.', unreachable: 'Couldn\'t run the searches' }),
  design: Object.freeze({ not_configured: 'Not checked: AI design grading isn\'t set up on this server.', off: 'Not checked: AI design grading is switched off.', budget_small: 'Not checked: the monthly design-grading budget is set lower than one grade can cost.', budget: 'Not checked: this month\'s design-grading budget is used up.', none: 'No screenshot of the website to grade.', unreachable: 'Couldn\'t grade the design', refused: 'Not graded: the AI declined to grade this page.', bad: 'Not counted: the design grade came back unreadable.' }),
  platform: Object.freeze({ none: 'Checked once the business is on a SimplexIT platform.' }),
});

/**
 * @typedef {{ state: string, why?: string | null }} SourceState
 * @typedef {{
 *   terms?: { what?: string[] | null, area?: string[] | null } | null,
 *   website?: SourceState & { url?: string | null, signals?: import('./site.js').SiteSignals | null } | null,
 *   google?: SourceState & { place?: { id: string, name?: string, address?: string | null, rating?: number | null, reviews?: number | null, website?: string | null,
 *     phone?: string | null, hours?: boolean, photos?: number | null, serviceOptions?: boolean | null, newestReviewDays?: number | null } | null } | null,
 *   speed?: SourceState & { mobile?: number | null, accessibility?: number | null, cls?: number | null } | null,
 *   design?: SourceState & { items?: { key: string, rating: string, reason: string }[] | null, summary?: string | null } | null,
 *   checkedOn?: string | null,
 *   search?: SourceState & { queries?: { q: string, rank: number | null }[], ahead?: { id: string, name?: string }[] } | null,
 *   platform?: { state: string, postsLast14?: number | null, freshContent?: boolean | null, replies?: { answered: number, total: number } | null } | null,
 * }} PresenceFacts
 * `website.state` 'absent' means known to have no website of its own (a miss); 'none' means none given (unknown).
 * `terms.what` is what the business is or offers ("pizza", "karate", "plumber"); `area` where it is.
 * @typedef {{ key: string, pillar: string, label: string, why: string, fix: string, source: string, max: number,
 *   state: 'pass' | 'partial' | 'fail' | 'unknown' | 'na', points: number, detail: string,
 *   items?: { key: string, label: string, rating: string, reason: string }[] }} CheckResult
 */

/** @param {number} n @param {string} one @param {string} [many] */
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Why a source's facts can't be used, or null when they can. @param {string} source @param {SourceState | null | undefined} s */
export function sourceGap(source, s) {
  const words = /** @type {Record<string, string>} */ (/** @type {any} */ (SOURCE_WORDS)[source] || {});
  if (!s || !s.state) return words.none || 'Not checked.';
  if (s.state === 'read') return null;
  const w = words[s.state] || `Couldn't check (${s.state})`;
  return s.why && /^Couldn't/.test(w) ? `${w}: ${s.why}` : w.endsWith('.') ? w : `${w}.`;
}

/** @param {CheckResult['state']} state @param {number} points @param {string} detail */
const r = (state, points, detail) => ({ state, points, detail });

/**
 * One check's result from the facts. Pure.
 * @param {{ key: string, source: string, max: number }} c @param {PresenceFacts} f @param {import('./profiles.js').Profile} P
 * @returns {{ state: CheckResult['state'], points: number, detail: string, items?: any[] }}
 */
function evaluate(c, f, P) {
  const W = P.words;
  const absent = Boolean(f.website && f.website.state === 'absent');
  if (absent && (c.source === 'website' || c.source === 'speed' || c.source === 'design')) return r('fail', 0, (f.website && f.website.why) || W.noSite);
  const gap = sourceGap(c.source, /** @type {any} */ (f)[c.source]);
  if (gap) return r('unknown', 0, gap);
  const s = /** @type {import('./site.js').SiteSignals} */ (f.website && f.website.signals);
  const p = f.google && f.google.place;
  const what = f.terms && f.terms.what && f.terms.what.length ? f.terms.what : null;
  const area = f.terms && f.terms.area && f.terms.area.length ? f.terms.area : null;
  if (c.source === 'website' && !s) return r('unknown', 0, 'Couldn\'t read the website.');
  if (c.source === 'google' && !p) return r('unknown', 0, 'Not checked: no Google listing was chosen.');
  /** n points out of d at Restful's weight, scaled to this profile's: part(3, 5) is 3 of 5 when the check is worth 5. @param {number} n @param {number} d */
  const part = (n, d) => Math.round((c.max * n) / d);
  /** Points from a 0–1 share of the way. @param {number} share */
  const scaled = (share) => Math.round(c.max * share);
  /** @param {number} pts @param {string} detail */
  const by = (pts, detail) => r(pts >= c.max ? 'pass' : pts > 0 ? 'partial' : 'fail', pts, detail);
  /** @param {boolean} ok @param {string} yes @param {string} no */
  const passFail = (ok, yes, no) => (ok ? r('pass', c.max, yes) : r('fail', 0, no));
  switch (c.key) {
    case 'maps_rank': {
      const q = (f.search && f.search.queries) || [];
      if (!q.length) return r('unknown', 0, 'No local searches could be made.');
      const top = q.filter((x) => x.rank !== null && x.rank <= 3).length;
      return by(scaled(top / q.length), `In the top 3 for ${top} of ${plural(q.length, 'search', 'searches')}.`);
    }
    case 'title': {
      if (!what && !area) return r('unknown', 0, `Not checked: we don't know the ${P.noun}'s ${P.key === 'restaurant' ? 'food' : 'line of business'} or area.`);
      if (!s.title) return r('fail', 0, 'The page has no title.');
      const hits = [what && mentions(s.title, what) ? `"${what[0]}"` : null, area && mentions(s.title, area) ? area[0] : null].filter(Boolean);
      const asked = [what, area].filter(Boolean).length;
      const pts = hits.length === asked ? c.max : hits.length ? part(1, 2) : 0;
      return by(pts, hits.length ? `The title ("${s.title}") names ${hits.join(' and ')}.` : `The title ("${s.title}") names neither ${[what && `"${what[0]}"`, area && area[0]].filter(Boolean).join(' nor ')}.`);
    }
    case 'description': {
      const n = (s.description || '').length;
      if (!n) return r('fail', 0, 'The page has no search description.');
      return passFail(n >= 70 && n <= 320, `A ${n}-character description.`, `The description is ${n} characters; 70 to 320 reads best.`);
    }
    case 'h1': {
      if (!s.h1.length) return r('fail', 0, 'The page has no main heading (H1).');
      if (!what && !area) return passFail(true, `Main heading: "${s.h1[0]}".`, '');
      const hit = s.h1.some((h) => mentions(h, what) || mentions(h, area));
      return passFail(hit, `Main heading: "${s.h1[0]}".`, `The main heading ("${s.h1[0]}") names neither ${[what && `"${what[0]}"`, area && area[0]].filter(Boolean).join(' nor ')}.`);
    }
    case 'schema': return passFail(s.businessSchema, `schema.org ${s.schemaTypes.find((t) => t !== 'WebSite') || P.site.schemaTypes[0]} data.`, s.schemaTypes.length ? `schema.org data, but not for a ${P.noun} (${s.schemaTypes.slice(0, 3).join(', ')}).` : 'No schema.org data.');
    case 'own_domain':
      if (s.ownDomain && s.https) return r('pass', c.max, `${s.host}, on https.`);
      if (s.ownDomain) return by(part(1, 2), `${s.host} isn't on https; browsers mark it "Not secure".`);
      return r('fail', 0, `The website is a page on ${s.host}, not the ${P.noun}'s own domain.`);
    case 'indexable': return passFail(!s.noindex, 'Search engines may list it.', 'The page tells search engines not to list it (noindex).');
    case 'alt_text': {
      if (!s.images) return r('na', 0, 'No pictures on the page.');
      const share = s.imagesWithAlt / s.images;
      return by(share >= 0.8 ? c.max : share >= 0.5 ? part(1, 2) : 0, `${s.imagesWithAlt} of ${plural(s.images, 'picture')} described.`);
    }
    case 'rating': {
      const v = p.rating;
      if (v === null || v === undefined || !p.reviews) return r('fail', 0, 'No Google rating yet.');
      return by(v >= 4.5 ? c.max : v >= 4.2 ? part(3, 5) : v >= 3.8 ? part(1, 5) : 0, `${v.toFixed(1)} stars.`);
    }
    case 'review_count': {
      const n = Number(p.reviews || 0);
      return by(n >= 200 ? c.max : n >= 100 ? part(4, 5) : n >= 50 ? part(3, 5) : n >= 20 ? part(2, 5) : n >= 5 ? part(1, 5) : 0, `${plural(n, 'review')}.`);
    }
    case 'google_hours': return passFail(Boolean(p.hours), 'Hours are listed.', 'No hours on the Google listing.');
    case 'google_website': {
      if (!p.website) return r('fail', 0, 'The Google listing has no website.');
      let host = '';
      try { host = new URL(p.website).hostname.toLowerCase().replace(/^www\./, ''); } catch { return r('fail', 0, `The Google listing's website (${p.website}) isn't a valid address.`); }
      const elsewhere = Object.keys(P.site.marketplaces).concat(ELSEWHERE).find((d) => host === d || host.endsWith(`.${d}`));
      return passFail(!elsewhere, `Links to ${host}.`, `Links to ${host}, ${W.notOwnSite}.`);
    }
    case 'google_photos': {
      const n = Number(p.photos || 0);
      // Google hands back at most ten photos, so ten means "ten or more".
      return n >= 10 ? r('pass', c.max, '10 or more photos.') : n >= 3 ? by(part(1, 2), `${n} photos.`) : r('fail', 0, n ? `Only ${plural(n, 'photo')}.` : 'No photos.');
    }
    case 'service_options': return p.serviceOptions === null || p.serviceOptions === undefined ? r('unknown', 0, 'Google didn\'t say.') : passFail(p.serviceOptions, 'Listed.', 'Not filled in.');
    case 'phone_match': {
      const g = String(p.phone || '').replace(/\D/g, '').slice(-10);
      if (!g) return r('fail', 0, 'No phone number on the Google listing.');
      if (absent) return r('fail', 0, 'No website to show the number on.');
      if (!s) return r('unknown', 0, 'Couldn\'t read the website to compare.');
      if (!s.phones.length) return r('fail', 0, 'No phone number found on the website.');
      return passFail(s.phones.includes(g), 'The numbers match.', 'The number on the website isn\'t the one on Google.');
    }
    case 'offer': return s.offer === 'page' ? r('pass', c.max, W.offerPage) : s.offer === 'pdf' ? by(part(1, 8), W.offerPdf) : s.offer === 'image' ? by(part(1, 8), W.offerImage) : r('fail', 0, W.noOffer);
    case 'key_action': {
      const d = s.action.direct; const b = s.action.booking; const m = s.action.marketplaces;
      if (d.length || b.length) return r('pass', c.max, [d.length ? `${W.directLabel}: ${d.join(', ')}` : null, b.length ? `${W.bookLabel}: ${b.join(', ')}` : null].filter(Boolean).join('. ') + '.');
      if (m.length) return by(part(W.partialAction, 6), W.marketplaceOnly.replace('{list}', m.join(', ')));
      return r('fail', 0, W.noAction);
    }
    case 'design': {
      const g = designGrade(f.design, P);
      if (!g) return r('unknown', 0, SOURCE_WORDS.design.bad);
      const res = by(scaled(g.share), g.summary || `${g.good} of ${g.items.length} rated good.`);
      return { ...res, items: g.items };
    }
    case 'speed': {
      const v = f.speed && typeof f.speed.mobile === 'number' ? f.speed.mobile : null;
      if (v === null) return r('unknown', 0, 'The speed test gave no score.');
      return by(v >= 90 ? c.max : v >= 70 ? part(3, 4) : v >= 50 ? part(2, 4) : v >= 30 ? part(1, 4) : 0, `${v} out of 100 on Google's phone speed test.`);
    }
    case 'phone_quality': {
      const a = f.speed && typeof f.speed.accessibility === 'number' ? f.speed.accessibility : null;
      const cls = f.speed && typeof f.speed.cls === 'number' ? f.speed.cls : null;
      if (a === null && cls === null) return r('unknown', 0, 'Google\'s test gave no usability results.');
      const pa = a === null ? null : a >= 90 ? 2 : a >= 75 ? 1 : 0;
      const pc = cls === null ? null : cls <= 0.1 ? 2 : cls <= 0.25 ? 1 : 0;
      const parts = [a === null ? null : `${a} out of 100 on Google's accessibility test`, cls === null ? null : (cls <= 0.1 ? 'the page holds still as it loads' : 'the page jumps as it loads')].filter(Boolean);
      const got = (pa || 0) + (pc || 0); const of = (pa === null ? 0 : 2) + (pc === null ? 0 : 2);
      return by(Math.round((c.max * got) / of), `${parts.join('; ').replace(/^./, (x) => x.toUpperCase())}.`);
    }
    case 'mobile': return passFail(s.viewport, 'Fits a phone screen.', 'The page isn\'t set up for phones (no mobile viewport).');
    case 'hours_on_site': return passFail(s.hoursOnPage, 'Hours are on the home page.', 'No hours found on the home page.');
    case 'contact': {
      const call = s.telLinks.length > 0;
      const pts = part((s.addressOnPage ? 1 : 0) + (call ? 1 : 0), 2);
      return by(pts, [s.addressOnPage ? 'The address is on the home page' : 'No street address on the home page', call ? 'the phone number can be tapped' : s.phones.length ? 'the phone number can\'t be tapped' : 'no phone number to tap'].join('; ') + '.');
    }
    case 'sharing': {
      const pts = part((s.ogImage ? 1 : 0) + (s.social.length ? 1 : 0), 2);
      return by(pts, [s.ogImage ? 'A share image is set' : 'No share image', s.social.length ? `links to ${s.social.join(', ')}` : 'no links to social pages'].join('; ') + '.');
    }
    case 'recent_review': {
      const d = p.newestReviewDays;
      // Google shows only a handful of reviews, chosen by relevance; not seeing a recent one isn't proof there isn't one.
      if (d === null || d === undefined) return r('unknown', 0, 'Google showed no dated reviews.');
      return d <= 60 ? r('pass', c.max, `The newest review we saw is ${d === 0 ? 'from today' : `${plural(d, 'day')} old`}.`) : r('unknown', 0, `The newest of the few reviews Google showed is ${plural(d, 'day')} old.`);
    }
    case 'site_updated': {
      if (!s.lastModified) return r('unknown', 0, 'The website doesn\'t say when it last changed.');
      const days = daysBetween(s.lastModified, f.checkedOn);
      if (days === null) return r('unknown', 0, 'Not checked: no scan date.');
      return by(days <= 60 ? c.max : days <= 180 ? part(2, 5) : 0, `Last changed ${monthDay(s.lastModified)} (${plural(Math.max(0, days), 'day')} ago).`);
    }
    case 'coming_up': {
      const today = f.checkedOn;
      if (!today) return r('unknown', 0, 'Not checked: no scan date.');
      const dates = s.dates || [];
      if (!dates.length) return by(part(1, 4), `Nothing on the home page has a date: no ${P.key === 'restaurant' ? 'specials or events' : 'events or offers'} with a day.`);
      const soon = dates.find((d) => upcoming(d, today));
      if (soon) return r('pass', c.max, `Coming up: ${MONTH_NAMES[soon.m - 1]} ${soon.d}.`);
      return r('fail', 0, `Every date on the home page has passed (the latest, ${latestLabel(dates, today)}).`);
    }
    case 'review_replies': {
      const x = f.platform && f.platform.replies;
      if (!x || !x.total) return r('na', 0, 'No reviews to answer yet.');
      const share = x.answered / x.total;
      return by(share >= 0.9 ? c.max : share >= 0.5 ? part(1, 3) : 0, `${x.answered} of ${plural(x.total, 'review')} answered.`);
    }
    case 'recent_posts': {
      const n = f.platform && typeof f.platform.postsLast14 === 'number' ? f.platform.postsLast14 : null;
      if (n === null) return r('unknown', 0, 'Couldn\'t count the posts.');
      return n >= 4 ? r('pass', c.max, `${plural(n, 'post')} in two weeks.`) : n >= 1 ? by(part(1, 3), `${plural(n, 'post')} in two weeks.`) : r('fail', 0, 'Nothing posted in two weeks.');
    }
    case 'fresh_content': {
      const v = f.platform ? f.platform.freshContent : null;
      if (v === null || v === undefined) return r('unknown', 0, `Couldn't read ${P.key === 'restaurant' ? 'specials and events' : 'news and offers'}.`);
      return passFail(v, `${P.key === 'restaurant' ? 'A special or event' : 'Something new'} was added or changed this month.`, `No ${P.key === 'restaurant' ? 'special or event' : 'news or offer'} changed this month.`);
    }
    default: return r('unknown', 0, 'Not checked.');
  }
}

/* ---------------- dates (pure: the scan's date is an input) ---------------- */

const MONTH_NAMES = Object.freeze(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
/** Days from `a` to `b` (both YYYY-MM-DD), or null. @param {string} a @param {string | null | undefined} b */
const daysBetween = (a, b) => {
  const x = Date.parse(`${a}T00:00:00Z`); const y = b ? Date.parse(`${b}T00:00:00Z`) : NaN;
  return Number.isFinite(x) && Number.isFinite(y) ? Math.round((y - x) / 86_400_000) : null;
};
/** @param {string} iso */
const monthDay = (iso) => `${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
/** @param {number} y @param {number} m @param {number} d */
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
/** How far ahead a date still counts as coming up. */
export const COMING_UP_DAYS = 60;
/** @param {{ m: number, d: number, y: number | null }} dt @param {string} today */
const daysTo = (dt, today) => {
  const y0 = Number(today.slice(0, 4));
  if (dt.y) return /** @type {number} */ (daysBetween(today, iso(dt.y, dt.m, dt.d)));
  const thisYear = /** @type {number} */ (daysBetween(today, iso(y0, dt.m, dt.d)));
  if (thisYear >= 0) return thisYear;
  const nextYear = /** @type {number} */ (daysBetween(today, iso(y0 + 1, dt.m, dt.d)));
  return nextYear <= COMING_UP_DAYS ? nextYear : thisYear;
};
/** @param {{ m: number, d: number, y: number | null }} dt @param {string} today */
const upcoming = (dt, today) => { const n = daysTo(dt, today); return n >= 0 && n <= COMING_UP_DAYS; };
/** @param {{ m: number, d: number, y: number | null }[]} dates @param {string} today */
const latestLabel = (dates, today) => {
  const best = dates.reduce((a, b) => (daysTo(b, today) > daysTo(a, today) ? b : a));
  return `${MONTH_NAMES[best.m - 1]} ${best.d}${best.y ? `, ${best.y}` : ''}`;
};

/* ---------------- the AI design grade ---------------- */

/**
 * The design grade from the model's answer, or null when it isn't one we can count (a missing or repeated item, a
 * rating that isn't good/fair/poor): an unreadable answer is never scored. good = 1, fair = 1/2, poor = 0. Pure.
 * @param {PresenceFacts['design']} d @param {import('./profiles.js').Profile} P
 */
export function designGrade(d, P) {
  if (!d || d.state !== 'read' || !Array.isArray(d.items)) return null;
  const byKey = new Map();
  for (const it of d.items) {
    if (!it || typeof it.key !== 'string' || byKey.has(it.key) || !DESIGN_RATINGS.includes(it.rating)) return null;
    byKey.set(it.key, it);
  }
  if (byKey.size !== P.design.length || !P.design.every((x) => byKey.has(x.key))) return null;
  const items = P.design.map((x) => ({ key: x.key, label: x.label, rating: byKey.get(x.key).rating, reason: String(byKey.get(x.key).reason || '').slice(0, 240) }));
  const sum = items.reduce((a, it) => a + (it.rating === 'good' ? 2 : it.rating === 'fair' ? 1 : 0), 0);
  return { share: sum / (2 * items.length), good: items.filter((it) => it.rating === 'good').length, summary: d.summary ? String(d.summary).slice(0, 300) : null, items };
}

/** The score's scale: each range's name, where it starts, and what it means. */
export const SCORE_SCALE = Object.freeze([
  Object.freeze({ label: 'Excellent', from: 90, words: 'Easy to find, convincing and current: a website and listing that win the customer.' }),
  Object.freeze({ label: 'Strong', from: 80, words: 'Strong, with a few gaps a competitor could use.' }),
  Object.freeze({ label: 'Fair', from: 70, words: 'Works, but customers have to work for it; some lose interest on the way.' }),
  Object.freeze({ label: 'Weak', from: 60, words: 'Gaps that cost customers: they choose a better-presented business.' }),
  Object.freeze({ label: 'Poor', from: 0, words: 'Hard to find or hard to choose online.' }),
]);
/** @param {number | null} score */
export const scaleFor = (score) => (score === null ? null : SCORE_SCALE.find((g) => score >= g.from) || null);
/** good / fair / poor, for the gauge's color. @param {number | null} score */
export const presenceBand = (score) => (score === null ? null : score >= 80 ? 'good' : score >= 70 ? 'fair' : 'poor');

/** The checks a profile scores, with their weights and words (a check worth 0 in a profile isn't in it). @param {import('./profiles.js').Profile} P */
export function checksFor(P) {
  return CHECKS.filter((c) => P.checks[c.key] && P.checks[c.key].max > 0).map((c) => ({ ...c, ...P.checks[c.key] }));
}

/**
 * Score the facts for one profile. Pure.
 * @param {PresenceFacts} facts @param {import('./profiles.js').Profile} P
 */
export function scorePresence(facts, P) {
  const f = facts || {};
  const defs = checksFor(P);
  /** @type {CheckResult[]} */
  const checks = defs.map((c) => {
    const e = evaluate(c, f, P);
    return { key: c.key, pillar: c.pillar, label: c.label, why: c.why, fix: c.fix, source: c.source, max: c.max, ...e, points: Math.max(0, Math.min(c.max, e.points)) };
  });
  const counted = (/** @type {CheckResult} */ c) => c.state !== 'unknown' && c.state !== 'na';
  const pillars = PILLAR_KEYS.map((k) => {
    const mine = checks.filter((c) => c.pillar === k && counted(c));
    const pp = P.pillars[/** @type {'found'} */ (k)];
    return { key: k, label: /** @type {any} */ (PILLAR_LABELS)[k], question: pp.question, max: pp.max, checked: mine.reduce((a, c) => a + c.max, 0), earned: mine.reduce((a, c) => a + c.points, 0) };
  });
  const checkedPoints = pillars.reduce((a, p) => a + p.checked, 0);
  const earned = pillars.reduce((a, p) => a + p.earned, 0);
  const enough = checkedPoints >= MIN_SCORED_POINTS;
  const score = enough ? Math.round((100 * earned) / checkedPoints) : null;
  const order = (/** @type {string} */ k) => defs.findIndex((x) => x.key === k);
  const fixes = checks.filter((c) => counted(c) && c.points < c.max).sort((a, b) => (b.max - b.points) - (a.max - a.points) || order(a.key) - order(b.key));
  return {
    version: RUBRIC_VERSION, profile: P.key, profileVersion: P.version,
    score, band: presenceBand(score), level: score === null ? null : /** @type {any} */ (scaleFor(score)).label, checkedPoints,
    why: enough ? null : `Only ${checkedPoints} of 100 points could be checked, too few to score. ${[sourceGap('website', f.website), sourceGap('google', f.google)].filter(Boolean).join(' ')}`.trim(),
    pillars, checks, fixes,
  };
}

/** The rubric as the console explains it: the scale, the pillars and every check's weight, and what the design grade looks at. @param {import('./profiles.js').Profile} P */
export function rubricFor(P) {
  return {
    version: RUBRIC_VERSION, profile: P.key, profileVersion: P.version, label: P.label, general: Boolean(P.general), minScored: MIN_SCORED_POINTS,
    scale: SCORE_SCALE, pillars: PILLAR_KEYS.map((k) => ({ key: k, label: /** @type {any} */ (PILLAR_LABELS)[k], ...P.pillars[/** @type {'found'} */ (k)] })),
    checks: checksFor(P).map(({ key, pillar, source, max, label, why, fix }) => ({ key, pillar, source, max, label, why, fix })),
    design: P.design.map(({ key, label, ask }) => ({ key, label, ask })),
  };
}

/* ---------------- what to search for ---------------- */

/**
 * The words that say what a business is or offers, for its searches and the title check: [the search word, other words
 * that count]. From Google's types (a restaurant's cuisine), the name's own words (a school's art), or Google's own name
 * for the business type (the general profile). null when we can't tell.
 * @param {import('./profiles.js').Profile} P
 * @param {{ primaryType?: string | null, types?: string[], displayType?: string | null, name?: string | null }} o
 */
export function termsFor(P, { primaryType, types = [], displayType, name }) {
  const T = P.terms;
  for (const t of [primaryType, ...types]) {
    if (!t) continue;
    const n = T.nounTypes[t];
    if (n) return [...n];
    if (T.typeSuffix && t.endsWith(T.typeSuffix)) {
      const stem = t.slice(0, -T.typeSuffix.length);
      if (/^[a-z_]+$/.test(stem) && stem && !T.notSuffixes.includes(stem)) return [stem.replace(/_/g, ' ')];
    }
  }
  const lname = ` ${String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const word = T.nameWords.find((w) => lname.includes(` ${w} `));
  if (word) return [word];
  if (T.fromDisplayName && displayType && String(displayType).trim()) return [String(displayType).trim().toLowerCase()];
  return T.fallback ? [T.fallback] : null;
}

/** How many local searches every scan makes: enough to show where a business stands, not one lucky search. */
export const LOCAL_SEARCH_COUNT = 5;

/**
 * The local searches a customer would make, from what the business is and where: LOCAL_SEARCH_COUNT when its town is
 * known (none when it isn't, or when we don't know what it is and the profile has no fallback). The same business always
 * gets the same searches. Restaurant: Restful's localSearches (D343) exactly.
 * @param {import('./profiles.js').Profile} P @param {{ what?: string[] | null, area?: string | null, city?: string | null }} o
 */
export function localSearches(P, { what, area, city }) {
  const nouns = Object.values(P.terms.nounTypes);
  const noun = (/** @type {string} */ w) => (nouns.some((n) => n.includes(w)) || !P.terms.nounSuffix ? w : `${w}${P.terms.nounSuffix}`);
  const word = what && what[0] ? what[0] : null;
  const near = area || city;
  if (!near) return [];
  if (!word && !P.terms.nounSuffix) return [];
  const whatWord = word ? noun(word) : P.noun;
  const vars = { what: whatWord, near, city: city || '', second: what && what[1] ? noun(what[1]) : '' };
  /** @type {string[]} */ const qs = [];
  for (const t of P.searches) {
    if (typeof t !== 'string') {
      if (t.if === 'cityDiffers' && !(city && area && city !== area)) continue;
      if (t.if === 'second' && !(what && what[1])) continue;
      if (t.if === 'known' && !word) continue;
    }
    const q = typeof t === 'string' ? t : t.q;
    qs.push(q.replace(/\{(\w+)\}/g, (_, k) => /** @type {any} */ (vars)[k]));
  }
  return [...new Set(qs)].slice(0, LOCAL_SEARCH_COUNT);
}

/* ---------------- before and after ---------------- */

/**
 * What changed between two scans of the same business. Scans scored with a different rubric version or industry
 * profile (or profile version) aren't compared point for point (`comparable: false`). Pure.
 * @param {{ version: number, profile: string, profileVersion: number, score: number | null, checks: CheckResult[] }} before
 * @param {{ version: number, profile: string, profileVersion: number, score: number | null, checks: CheckResult[] }} after
 */
export function compareScans(before, after) {
  const comparable = before.version === after.version && before.profile === after.profile && before.profileVersion === after.profileVersion;
  const delta = before.score === null || after.score === null ? null : after.score - before.score;
  if (!comparable) return { comparable, delta, gained: [], lost: [] };
  const was = new Map(before.checks.map((c) => [c.key, c]));
  const gained = []; const lost = [];
  for (const c of after.checks) {
    const b = was.get(c.key);
    if (!b || b.state === 'unknown' || c.state === 'unknown' || b.state === 'na' || c.state === 'na') continue;
    if (c.points > b.points) gained.push({ key: c.key, label: c.label, points: c.points - b.points });
    else if (c.points < b.points) lost.push({ key: c.key, label: c.label, points: b.points - c.points });
  }
  return { comparable, delta, gained, lost };
}

/* ---------------- Google's details, after they may no longer be kept ---------------- */

/** Days a scan keeps Google's own details (rating, address, phone, names of places ahead) before they're dropped. */
export const GOOGLE_KEEP_DAYS = 30;

/**
 * A scan without Google's own details: the listing keeps only its id, the places ahead in the searches only theirs, and
 * each Google check keeps its state and points with its words replaced. Our own findings stay. Pure.
 * @param {{ checks: any[], facts: any }} scan @param {number} [days]
 */
export function withoutGoogleDetails({ checks, facts }, days = GOOGLE_KEEP_DAYS) {
  const f = JSON.parse(JSON.stringify(facts || {}));
  if (f.google && f.google.place) f.google.place = { id: f.google.place.id };
  if (f.search && Array.isArray(f.search.ahead)) f.search.ahead = f.search.ahead.map((/** @type {any} */ a) => ({ id: a.id }));
  const words = `Google's details are removed after ${days} days; the result stays.`;
  return { checks: (checks || []).map((c) => (c.source === 'google' && c.state !== 'unknown' ? { ...c, detail: words } : c)), facts: f };
}
