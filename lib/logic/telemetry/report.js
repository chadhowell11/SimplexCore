// @ts-check
// Turns daily counts into what a person reads (docs/TELEMETRY-DESIGN.md §5b, §6, §9). Pure: `now` is an input.
//
// Only finished ("closed") days are reported. A closed day with no counts is a true zero; a day that never closed is
// "couldn't tell", and a period holding one is never compared with another. The first closed day is when counting
// started, usually part-way through, so full days start the day after.
import { ACTIVE_SOURCES, DEVICES, SEARCH_SOURCES, SOURCES, UNCOUNTED, labelled, siteNames, namesFor } from './names.js';
import { addDays, daysBetween } from './rows.js';

export const DAY_CHOICES = Object.freeze([7, 28, 30, 90]);
export const RESULTS_DAYS = 28;
export const FULL_DAYS = 28;        // full days of counting before any comparison
export const RATE_VISITS = 200;     // visits a period needs before follow-through is shown
export const CHANGE_OUTCOMES = 30;  // outcomes in each period before the rate is called up or down
export const STALE_MS = 48 * 3600_000;
export const VIEWS_TO_JUDGE = 20;   // an item's views before it can be called "rarely ordered"
export const LOW_FOLLOW_THROUGH = 1; // outcomes per 100 visits under which Results points at the site itself

/**
 * @typedef {{ day: string, event: string, page?: string, action?: string, item?: string, source?: string, device?: string, n: number, units?: number }} Count
 * @typedef {{ day: string, closed_at: string | Date, totals?: Record<string, number> }} Closed
 */

/** The windows to load: enough days for the period and the one before. @param {number} days */
export const daysToLoad = (days) => 2 * days + 40;

const pct = (/** @type {number} */ now, /** @type {number} */ before) => (before > 0 ? Math.round((100 * (now - before)) / before) : null);
const round1 = (/** @type {number} */ x) => Math.round(x * 10) / 10;
/** @param {string} from @param {string} to */
function daysIn(from, to) { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; }

/** Where a tenant's counting stands. @param {{ closed: Closed[], anyCounts: boolean, since: string | null, now: Date }} o */
export function trackingState({ closed, anyCounts, since, now }) {
  const last = closed.reduce((/** @type {Closed | null} */ a, c) => (!a || c.day > a.day ? c : a), null);
  if (!last || !since) return { state: anyCounts ? 'too_little' : 'not_started', since: null, closed_through: null, full_days: 0 };
  const today = now.toISOString().slice(0, 10);
  const silent = now.getTime() - new Date(last.closed_at).getTime() > STALE_MS || daysBetween(last.day, today) > 4;
  const full = Math.max(0, daysBetween(since, last.day));
  return { state: silent ? 'stale' : full < FULL_DAYS ? 'too_little' : 'ok', since, closed_through: last.day, full_days: full };
}

/** Is the change in follow-through more than chance? Two Poisson rates, 95%. @param {number} a @param {number} va @param {number} b @param {number} vb */
export function rateMoved(a, va, b, vb) {
  const ra = a / va, rb = b / vb;
  return Math.abs(ra - rb) / Math.sqrt(a / va ** 2 + b / vb ** 2) >= 1.96;
}

/**
 * Items looked at and ordered, side by side, never as a conversion rate: a simple dish goes into the cart unopened.
 * @param {Count[]} rows @param {Array<{ item: string, name: string, unorderable_on?: string | null }>} names @param {string} from
 */
export function itemsReport(rows, names, from) {
  /** @type {Map<string, { views: number, orders: number, units: number }>} */ const m = new Map();
  for (const r of rows) {
    if (!r.item || (r.event !== 'item_view' && r.event !== 'item_ordered')) continue;
    const e = m.get(r.item) || { views: 0, orders: 0, units: 0 };
    if (r.event === 'item_view') e.views += r.n; else { e.orders += r.n; e.units += r.units || 0; }
    m.set(r.item, e);
  }
  const by = new Map(names.map((n) => [n.item, n]));
  const list = [...m].map(([item, e]) => {
    const known = by.get(item);
    const orderable = !(known && known.unorderable_on && known.unorderable_on >= from);
    return { item, name: item === '(other)' ? 'Everything else' : known ? known.name : null, ...e, orderable, group: /** @type {string | null} */ (null) };
  });
  const judged = list.filter((x) => x.item !== '(other)' && x.orderable && x.views >= VIEWS_TO_JUDGE);
  const rate = (/** @type {{ views: number, orders: number }} */ x) => x.orders / x.views;
  const sorted = judged.map(rate).sort((a, b) => a - b);
  // The lowest quarter means something only among several items, and only below the middle one.
  const cut = sorted.length >= 4 ? sorted[Math.floor(sorted.length / 4) - 1] : null;
  const middle = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  for (const x of list) {
    if (x.item === '(other)') continue;
    if (x.orders > x.views) x.group = 'ordered_without_a_look';
    else if (cut !== null && judged.includes(x) && rate(x) <= cut && rate(x) < middle) x.group = 'looked_at_rarely_ordered';
    else if (x.views < VIEWS_TO_JUDGE) x.group = 'rarely_seen';
  }
  return list.sort((a, b) => b.views + b.orders - (a.views + a.orders) || a.item.localeCompare(b.item));
}

/**
 * One tenant's website report for the last `days` finished days.
 * @param {{ product: string, tenant: string, days: number, rows: Count[], closed: Closed[], since: string | null,
 *   items?: Array<{ item: string, name: string, unorderable_on?: string | null }>, now: Date }} o site rows only
 */
export function siteReport({ product, tenant, days, rows, closed, since, items = [], now }) {
  const names = siteNames(product, tenant);
  const t = trackingState({ closed, anyCounts: rows.length > 0, since, now });
  const head = { product, tenant, days, ...t };
  if (!t.closed_through || !t.since) {
    return { ...head, from: null, to: null, missing: [], comparable: false, no_compare: 'too_new', visits: { n: 0, before: null, change_pct: null }, sources: [], devices: [], pages: [], outcomes: [], taps: [],
      follow_through: { per_100: null, before_per_100: null, verdict: null, why: 'no_days' }, search_visits: 0, active_visits: 0, daily: [], items: { label: names.items, list: [] }, gaps: [] };
  }
  const to = t.closed_through;
  const wanted = addDays(to, -(days - 1));
  const from = wanted < t.since ? t.since : wanted;
  const bTo = addDays(wanted, -1), bFrom = addDays(wanted, -days);
  const closedDays = new Map(closed.map((c) => [c.day, c]));
  const missing = daysIn(from, to).filter((d) => !closedDays.has(d));
  const fullBoth = bFrom > t.since && daysIn(bFrom, bTo).every((d) => closedDays.has(d)) && !missing.length;
  const comparable = fullBoth && t.full_days >= FULL_DAYS;
  // Why there is no comparison: counting is too new, or a day in either period never closed.
  const no_compare = comparable ? null : bFrom > t.since ? 'missing_days' : 'too_new';
  const cur = rows.filter((r) => r.day >= from && r.day <= to && closedDays.has(r.day));
  const old = rows.filter((r) => r.day >= bFrom && r.day <= bTo && closedDays.has(r.day));

  const sum = (/** @type {Count[]} */ rs, /** @type {(r: Count) => boolean} */ f) => rs.reduce((a, r) => a + (f(r) ? r.n : 0), 0);
  const isVisit = (/** @type {Count} */ r) => r.event === 'visit';
  const by = (/** @type {'source' | 'device' | 'page' | 'action'} */ k, /** @type {(r: Count) => boolean} */ f, /** @type {Record<string, string>} */ map) => {
    /** @type {Map<string, number>} */ const m = new Map();
    for (const r of cur) if (f(r)) m.set(r[k] || '', (m.get(r[k] || '') || 0) + r.n);
    return [...m].map(([key, n]) => ({ ...labelled(map, key), n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
  };
  const visits = sum(cur, isVisit), visitsBefore = sum(old, isVisit);

  const serverSide = { ...names.outcomes, ...names.reported };
  const outcomes = Object.keys(serverSide).map((key) => {
    const f = (/** @type {Count} */ r) => r.event === 'action' && r.action === key;
    return { key, label: serverSide[key], n: sum(cur, f), before: comparable ? sum(old, f) : null, counts_in_rate: Object.hasOwn(names.outcomes, key) };
  });
  const inRate = (/** @type {Count} */ r) => r.event === 'action' && Object.hasOwn(names.outcomes, r.action || '') && r.source !== UNCOUNTED;
  const done = sum(cur, inRate), doneBefore = sum(old, inRate);
  const enough = visits >= RATE_VISITS, enoughBefore = comparable && visitsBefore >= RATE_VISITS;
  /** @type {'up' | 'down' | 'same' | null} */ let verdict = null;
  if (enough && enoughBefore && done >= CHANGE_OUTCOMES && doneBefore >= CHANGE_OUTCOMES) {
    verdict = !rateMoved(done, visits, doneBefore, visitsBefore) ? 'same' : done / visits > doneBefore / visitsBefore ? 'up' : 'down';
  }
  const why = !enough ? 'few_visits' : verdict ? null : !comparable ? no_compare : 'few_outcomes';

  // Each closed day's own database totals against what was counted. A difference is shown, never hidden.
  const gaps = [];
  for (const d of daysIn(from, to)) {
    const c = closedDays.get(d);
    for (const [key, theirs] of Object.entries((c && c.totals) || {})) {
      const ours = key === 'item_ordered' ? sum(cur, (r) => r.day === d && r.event === 'item_ordered') : sum(cur, (r) => r.day === d && r.event === 'action' && r.action === key);
      if (ours !== theirs) gaps.push({ day: d, ...labelled({ ...serverSide, item_ordered: 'Items ordered' }, key), counted: ours, platform: theirs });
    }
  }
  /** @type {Map<string, number>} */ const perDay = new Map();
  for (const r of cur) if (isVisit(r)) perDay.set(r.day, (perDay.get(r.day) || 0) + r.n);

  return {
    ...head, from, to, missing, comparable, no_compare,
    visits: { n: visits, before: comparable ? visitsBefore : null, change_pct: comparable ? pct(visits, visitsBefore) : null },
    search_visits: sum(cur, (r) => isVisit(r) && SEARCH_SOURCES.includes(r.source || '')),
    active_visits: sum(cur, (r) => isVisit(r) && ACTIVE_SOURCES.includes(r.source || '')),
    sources: by('source', isVisit, SOURCES), devices: by('device', isVisit, DEVICES),
    pages: by('page', (r) => r.event === 'page_view', names.pages),
    outcomes, taps: by('action', (r) => r.event === 'action' && !Object.hasOwn(serverSide, r.action || ''), names.taps),
    follow_through: { per_100: enough ? round1((100 * done) / visits) : null, before_per_100: enoughBefore ? round1((100 * doneBefore) / visitsBefore) : null, verdict, why },
    // null = that day never closed, so its count can't be told from zero.
    daily: daysIn(from, to).map((day) => ({ day, visits: closedDays.has(day) ? perDay.get(day) || 0 : null })),
    items: { label: names.items, list: itemsReport(cur, items, from) }, gaps,
  };
}

/**
 * What Results says beside the Presence Score (§9b): which part of the score to work on first. A suggestion only when
 * there is a finished 28 days to go on; the score, its points and its order of fixes never change.
 * @param {ReturnType<typeof siteReport>} r
 */
export function startHere(r) {
  if (r.state !== 'ok' || r.missing.length) return null;
  if (r.visits.n < RATE_VISITS) return { pillar: 'found', text: `Few people reach the site (${r.visits.n} visits in ${r.days} days). Start with the fixes that help people find it.` };
  if (r.follow_through.per_100 !== null && r.follow_through.per_100 < LOW_FOLLOW_THROUGH && r.outcomes.some((o) => o.counts_in_rate)) {
    return { pillar: 'chosen', text: `People reach the site but few act (${r.follow_through.per_100} per 100 visits). Start with the fixes that help them choose.` };
  }
  return null;
}

/**
 * Admin use across a platform's tenants, or one tenant's: by page and by action, with the role split. No person is in
 * the counts, so none can be here. A page the platform has but nobody opened is listed with 0, only when the platform
 * is sending admin counts at all.
 * @param {string} product @param {Array<{ event: string, page: string, action: string, role: string, n: number, tenants: number }>} rows
 */
export function adminReport(product, rows) {
  const names = namesFor(product);
  const group = (/** @type {'page' | 'action'} */ k, /** @type {string} */ event, /** @type {Record<string, string>} */ map) => {
    /** @type {Map<string, { n: number, roles: Record<string, number>, tenants: number }>} */ const m = new Map();
    for (const r of rows) {
      if (r.event !== event) continue;
      const e = m.get(r[k]) || { n: 0, roles: {}, tenants: 0 };
      e.n += r.n; e.roles[r.role] = (e.roles[r.role] || 0) + r.n; e.tenants = Math.max(e.tenants, r.tenants);
      m.set(r[k], e);
    }
    if (rows.length && event === 'page_view') for (const key of Object.keys(map)) if (!m.has(key)) m.set(key, { n: 0, roles: {}, tenants: 0 });
    return [...m].map(([key, e]) => ({ ...labelled(map, key), ...e })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
  };
  return { sending: rows.length > 0, pages: group('page', 'page_view', names.adminPages), actions: group('action', 'action', names.adminActions) };
}
