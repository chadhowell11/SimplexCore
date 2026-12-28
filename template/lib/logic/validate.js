// @ts-check
// What a person typed, checked. Pure. Each throws a 400 whose message says what to fix; the field is named for the page.
import { invalid } from '../errors.js';

/** @param {unknown} v @param {string} field @param {string} label @param {{ max?: number, required?: boolean }} [o] */
export function text(v, field, label, { max = 200, required = true } = {}) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s && required) throw invalid(`${label} is needed.`, field);
  if (s.length > max) throw invalid(`${label} can be ${max} characters at most.`, field);
  return s;
}
/** @param {unknown} v @param {string} [field] */
export function email(v, field = 'email') {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (s.length > 254 || !/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(s)) throw invalid('Enter an email address like name@example.com.', field);
  return s;
}
/** The message lists the values allowed, from the list itself. @param {unknown} v @param {readonly string[]} list @param {string} field @param {string} label */
export function oneOf(v, list, field, label) {
  if (typeof v !== 'string' || !list.includes(v)) throw invalid(`${label} must be one of: ${list.join(', ')}.`, field);
  return v;
}
/** @param {unknown} v @param {string} field @param {string} label */
export function bool(v, field, label) { if (typeof v !== 'boolean') throw invalid(`${label} must be on or off.`, field); return v; }
/** @param {unknown} v @param {string} [field] */
export function timezone(v, field = 'timezone') {
  try { return new Intl.DateTimeFormat('en-US', { timeZone: String(v || 'x') }).resolvedOptions().timeZone; } catch { throw invalid('Choose a time zone like America/New_York.', field); }
}
/** @param {unknown} v @param {string} [field] */
export function colour(v, field = 'accent') {
  if (v == null || v === '') return null;
  const s = String(v).toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(s)) throw invalid('A color looks like #0b6e77.', field);
  return s;
}
/** @param {unknown} v */
export function id(v) { if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(v))) throw invalid('That is not a record id.'); return String(v); }
