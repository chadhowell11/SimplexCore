// @ts-check
// Checks what a platform sends the collector (docs/TELEMETRY-DESIGN.md §4b). Pure: `today` is an input.
// A malformed envelope is the platform's mistake (400). One bad row in a good batch is refused and named, and the rest
// are kept, so a bug in one event never loses the others. Dimensions a row must not carry are dropped here as well as on
// the platform: an item view never keeps its source or device, so rare combinations can't describe one person's visit.
import { DEVICES, EVENTS, SOURCES, SURFACES, UNCOUNTED, OTHER } from './names.js';

export const MAX_ROWS = 2000;
export const MAX_ROWS_PER_TENANT_DAY = 2000;
export const COUNT_DAYS_BACK = 3;
export const CLOSE_DAYS_BACK = 35;
const MAX_N = 1_000_000;
const NAME = /^[a-z][a-z0-9_-]{0,39}$/;
const ITEM = /^[A-Za-z0-9_-]{1,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whole days from a to b (YYYY-MM-DD). @param {string} a @param {string} b */
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** @param {string} day @param {number} n */
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** @param {unknown} v @returns {v is string} */
export function isDay(v) {
  return typeof v === 'string' && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && addDays(v, 0) === v;
}
const isTenant = (/** @type {unknown} */ v) => typeof v === 'string' && v.length >= 1 && v.length <= 200 && v.trim() === v && !/[\u0000-\u001f]/.test(v);
const isCount = (/** @type {unknown} */ v) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= MAX_N;

/**
 * @typedef {{ tenant: string, surface: string, day: string, event: string, page: string, action: string, item: string,
 *   source: string, device: string, role: string, n: number, units: number }} Row
 */

/** One row, cleaned, or why it is refused. @param {any} r @param {string} today @returns {{ row: Row } | { why: string }} */
export function cleanRow(r, today) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { why: 'not an object' };
  if (!isTenant(r.tenant)) return { why: 'tenant is missing or too long' };
  if (!SURFACES.includes(r.surface)) return { why: `surface must be ${SURFACES.join(' or ')}` };
  if (!EVENTS.includes(r.event)) return { why: `event must be one of ${EVENTS.join(', ')}` };
  if (!isDay(r.day)) return { why: 'day must be a date, YYYY-MM-DD' };
  const back = daysBetween(r.day, today);
  if (back > COUNT_DAYS_BACK || back < -1) return { why: `day must be from ${COUNT_DAYS_BACK} days ago to tomorrow` };
  if (!isCount(r.n) || r.n < 1) return { why: `n must be a whole number from 1 to ${MAX_N}` };
  const admin = r.surface === 'admin';
  if (admin && r.event !== 'page_view' && r.event !== 'action') return { why: 'admin counts are page_view and action only' };
  /** @type {Row} */
  const row = { tenant: r.tenant, surface: r.surface, day: r.day, event: r.event, page: '', action: '', item: '', source: '', device: '', role: '', n: r.n, units: 0 };
  // Refused values are never repeated back or logged: a mistake on a platform could have put anything there.
  if (r.page != null && r.page !== '') { if (!NAME.test(String(r.page))) return { why: 'page is not a page type' }; row.page = r.page; }
  if (r.event === 'page_view' && !row.page) return { why: 'page_view needs a page' };
  if (r.event === 'action') { if (!NAME.test(String(r.action || ''))) return { why: 'action is not an action name' }; row.action = r.action; }
  if (r.event === 'item_view' || r.event === 'item_ordered') {
    if (typeof r.item !== 'string' || !ITEM.test(r.item)) return { why: 'item is not an item id' };
    row.item = r.item;
  }
  if (r.event === 'item_ordered') {
    row.page = '';
    const u = r.units == null ? r.n : r.units;
    if (!isCount(u)) return { why: 'units must be a whole number' };
    row.units = u;
  }
  if (admin) {
    if (!NAME.test(String(r.role || ''))) return { why: 'admin counts need a role' };
    row.role = r.role;
    return { row };
  }
  if (r.event === 'visit') {
    row.source = Object.hasOwn(SOURCES, String(r.source)) ? r.source : 'unknown';
    row.device = Object.hasOwn(DEVICES, String(r.device)) ? r.device : 'unknown';
  } else if (r.event === 'page_view') {
    row.device = Object.hasOwn(DEVICES, String(r.device)) ? r.device : 'unknown';
  } else if (r.event === 'action' && r.source === UNCOUNTED) row.source = UNCOUNTED;
  return { row };
}

const KEYS = /** @type {const} */ (['tenant', 'surface', 'day', 'event', 'page', 'action', 'item', 'source', 'device', 'role']);
export const rowKey = (/** @type {Row} */ r) => KEYS.map((k) => r[k]).join('\u0001');
/** Add up rows that say the same thing. @param {Row[]} rows */
export function mergeRows(rows) {
  /** @type {Map<string, Row>} */ const m = new Map();
  for (const r of rows) {
    const k = rowKey(r); const have = m.get(k);
    if (have) { have.n += r.n; have.units += r.units; } else m.set(k, { ...r });
  }
  return [...m.values()];
}

/**
 * @param {any} body @param {string} today YYYY-MM-DD (UTC)
 * @returns {{ error: string } | { batch: string, rows: Row[], refused: Array<{ index: number, why: string }> }}
 */
export function parseBatch(body, today) {
  if (!body || typeof body !== 'object' || body.v !== 1) return { error: 'The batch must be JSON with v: 1.' };
  if (typeof body.batch !== 'string' || !UUID.test(body.batch)) return { error: 'batch must be a UUID; send the same one when you retry.' };
  if (!Array.isArray(body.rows) || !body.rows.length) return { error: 'rows must be a list with at least one row.' };
  if (body.rows.length > MAX_ROWS) return { error: `A batch is at most ${MAX_ROWS} rows.` };
  /** @type {Row[]} */ const rows = []; const refused = [];
  body.rows.forEach((/** @type {any} */ r, /** @type {number} */ index) => {
    const c = cleanRow(r, today);
    if ('row' in c) rows.push(c.row); else refused.push({ index, why: c.why });
  });
  return { batch: body.batch.toLowerCase(), rows: mergeRows(rows), refused };
}

/** The same row, added to "everything else". What it was is dropped; what kind of thing it was is kept. @param {Row} r @returns {Row} */
export const foldRow = (r) => ({ ...r, page: r.page && OTHER, action: r.action && OTHER, item: r.item && OTHER });

/**
 * @param {any} body @param {string} day @param {string} today
 * @returns {{ error: string } | { tenants: Array<{ tenant: string, totals: Record<string, number>, items: Array<{ id: string, name: string, orderable: boolean }> }> }}
 */
export function parseClose(body, day, today) {
  if (!isDay(day)) return { error: 'The day must be a date, YYYY-MM-DD.' };
  const back = daysBetween(day, today);
  if (back < 0 || back > CLOSE_DAYS_BACK) return { error: `A day can be closed once it is over, up to ${CLOSE_DAYS_BACK} days later.` };
  if (!body || typeof body !== 'object' || body.v !== 1 || !Array.isArray(body.tenants) || !body.tenants.length) return { error: 'Send v: 1 and tenants, a list naming every tracked tenant.' };
  if (body.tenants.length > MAX_ROWS) return { error: `At most ${MAX_ROWS} tenants in one call.` };
  const seen = new Set(); const tenants = [];
  for (const [i, t] of body.tenants.entries()) {
    const at = `tenants[${i}]`;
    if (!t || !isTenant(t.tenant)) return { error: `${at}: tenant is missing or too long.` };
    if (seen.has(t.tenant)) return { error: `${at}: this tenant is listed twice.` };
    seen.add(t.tenant);
    const raw = t.totals ?? {};
    if (typeof raw !== 'object' || Array.isArray(raw)) return { error: `${at}: totals must be an object of counts.` };
    /** @type {Record<string, number>} */ const totals = {};
    for (const [k, v] of Object.entries(raw)) {
      if (!NAME.test(k) || !isCount(v)) return { error: `${at}: every total needs a name and a whole number.` };
      totals[k] = Number(v);
    }
    if (Object.keys(totals).length > 50) return { error: `${at}: at most 50 totals.` };
    const list = t.items ?? [];
    if (!Array.isArray(list) || list.length > MAX_ROWS) return { error: `${at}: items must be a list of at most ${MAX_ROWS}.` };
    const items = new Map();
    for (const it of list) {
      const name = typeof it?.name === 'string' ? it.name.trim().slice(0, 200) : '';
      if (typeof it?.id !== 'string' || !ITEM.test(it.id) || !name) return { error: `${at}: every item needs an id and a name.` };
      items.set(it.id, { id: it.id, name, orderable: it.orderable !== false });
    }
    tenants.push({ tenant: t.tenant, totals, items: [...items.values()] });
  }
  return { tenants };
}
