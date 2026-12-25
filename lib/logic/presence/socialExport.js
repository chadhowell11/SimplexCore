// @ts-check
// Reading a Facebook Page's posts from a Meta Business Suite export (D14; Restful's lib/logic/socialExport.js, D338/D341,
// unchanged but for these lines). PURE: the file's
// text in, the posts out. Meta names its columns differently from one export to the next and changes them, so each
// field is found by a list of names it has gone by, and the result says which column was used for what. A field the
// file doesn't have is unknown, never zero: an export without comments leaves comments out of the score.
//
// Nothing here keeps the file. The posts carry only what the Social score needs.

/** The columns each field has been called (lower case, compared after trimming and folding spaces). */
export const EXPORT_COLUMNS = Object.freeze({
  date: ['publish time', 'published', 'post date', 'date', 'created time', 'created', 'posted'],
  text: ['description', 'post text', 'message', 'text', 'title', 'post message', 'caption'],
  type: ['post type', 'type', 'content type', 'media type', 'format'],
  link: ['permalink', 'post link', 'link', 'url', 'post url'],
  reactions: ['reactions', 'likes and reactions', 'likes & reactions', 'reactions, comments and shares', 'likes'],
  comments: ['comments'],
  shares: ['shares'],
  reach: ['reach', 'post reach', 'accounts reached', 'people reached'],
});

/**
 * Every column that can hold a post's words, in the order they are tried for each post.
 * @param {string[]} header @param {Record<string, number | null>} at
 */
function textColumns(header, at) {
  const taken = new Set(Object.entries(at).filter(([k]) => k !== 'text').map(([, n]) => n));
  const names = header.map(fold);
  const all = EXPORT_COLUMNS.text.flatMap((a) => names.flatMap((n, i) => (n === a && !taken.has(i) ? [i] : [])));
  if (at.text !== null) all.push(at.text);
  return [...new Set(all)];
}

/** The longest a kept post's words may be (enough for the AI to read it, short enough to keep). */
export const POST_TEXT_MAX = 600;
/** How far back the deep-dive looks. */
export const WINDOW_DAYS = 90;

/**
 * Parse CSV text (RFC 4180: quoted fields, doubled quotes, newlines inside quotes; a leading byte-order mark and CRLF
 * are fine). Returns the rows as arrays of strings.
 * @param {string} text
 * @returns {string[][]}
 */
export function parseCsv(text) {
  const s = String(text || '').replace(/^﻿/, '');
  /** @type {string[][]} */ const rows = [];
  /** @type {string[]} */ let row = [];
  let field = ''; let quoted = false; let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i += 1; continue;
      }
      field += ch; i += 1; continue;
    }
    if (ch === '"' && field === '') { quoted = true; i += 1; continue; }
    if (ch === ',') { row.push(field); field = ''; i += 1; continue; }
    if (ch === '\r' || ch === '\n') {
      row.push(field); field = '';
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      i += ch === '\r' && s[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    field += ch; i += 1;
  }
  row.push(field);
  if (row.some((v) => v !== '')) rows.push(row);
  return rows;
}

const fold = (/** @type {string} */ h) => String(h || '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Which column holds each field. Exact names first, then a column that starts with one (Meta adds " (lifetime)" and
 * the like). A column is used for one field only.
 * @param {string[]} header
 * @returns {Record<keyof typeof EXPORT_COLUMNS, number | null>}
 */
export function mapColumns(header) {
  const names = header.map(fold);
  /** @type {Set<number>} */ const used = new Set();
  /** @type {any} */ const out = {};
  for (const [field, aliases] of Object.entries(EXPORT_COLUMNS)) {
    let at = -1;
    for (const a of aliases) { at = names.findIndex((n, i) => !used.has(i) && n === a); if (at !== -1) break; }
    if (at === -1) for (const a of aliases) { at = names.findIndex((n, i) => !used.has(i) && (n.startsWith(`${a} `) || n.startsWith(`${a}(`))); if (at !== -1) break; }
    out[field] = at === -1 ? null : at;
    if (at !== -1) used.add(at);
  }
  return out;
}

/** A count as Meta writes it ("1,204", "3", "" for none shown). null when it isn't a count. @param {string | undefined} v */
export function countOf(v) {
  const t = String(v ?? '').trim().replace(/,/g, '');
  if (!/^\d+$/.test(t)) return null;
  return Number(t);
}

/**
 * The day a post went out, as YYYY-MM-DD in the business's own reckoning. Meta writes "12/05/2026 18:30",
 * "2026-12-05T18:30:00-0600" or "2026-12-05 18:30". A US-style date is month first. null when it can't be read.
 * @param {string | undefined} v
 */
export function dayOf(v) {
  const t = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(t);
  if (m) return valid(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2]);
  return null;
}
/** @param {number} y @param {number} mo @param {number} d */
function valid(y, mo, d) {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** Days from a to b (both YYYY-MM-DD). @param {string} a @param {string} b */
export const daysFrom = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** A post's kind as Meta names it, folded to ours. @param {string | undefined} v */
export function kindOf(v) {
  const t = fold(v || '');
  if (!t) return null;
  if (/video|reel|live/.test(t)) return 'video';
  if (/photo|image|picture|carousel|album/.test(t)) return 'photo';
  if (/link|share/.test(t)) return 'link';
  if (/text|status/.test(t)) return 'text';
  return 'other';
}

/**
 * @typedef {{ i: number, day: string, text: string, kind: string | null, link: string | null,
 *   reactions: number | null, comments: number | null, shares: number | null, reach: number | null }} ExportPost
 */

/**
 * The posts of the last WINDOW_DAYS days from an export, newest first, with which columns were used and why a file
 * couldn't be used. `problem` is set (and posts empty) when the file isn't a post export: no header row, no date
 * column, or neither words nor links to tell posts apart.
 * @param {string} text the file's text
 * @param {{ today: string }} o today: YYYY-MM-DD, the day of the deep-dive
 * @returns {{ posts: ExportPost[], columns: Record<string, string | null>, problem: string | null, skipped: number, older: number, later: number, firstDay: string | null }}
 *   later: dated posts after `today`, which a reading that stops at an earlier day leaves out (also in skipped, as in Restful)
 */
export function readExport(text, o) {
  const rows = parseCsv(text);
  const none = (/** @type {string} */ problem) => ({ posts: [], columns: {}, problem, skipped: 0, older: 0, later: 0, firstDay: null });
  if (rows.length < 2) return none('The file has no posts in it. Export the posts list from Meta Business Suite → Insights → Content as a CSV file.');
  const header = rows[0];
  const at = mapColumns(header);
  /** @type {Record<string, string | null>} */ const columns = {};
  for (const k of Object.keys(EXPORT_COLUMNS)) { const n = /** @type {any} */ (at)[k]; columns[k] = n === null ? null : header[n].trim(); }
  if (at.date === null) return { ...none('The file has no column with the day each post went out (like "Publish time"). Export the posts list from Meta Business Suite → Insights → Content.'), columns };
  if (at.text === null && at.link === null) return { ...none('The file has neither the posts\' words nor their links, so the posts can\'t be told apart. Export the posts list, not a summary chart.'), columns };
  const cell = (/** @type {string[]} */ r, /** @type {number | null} */ n) => (n === null ? undefined : r[n]);
  // An export can keep one post's words under Title and another's under Description (D41).
  const wordsAt = textColumns(header, at);
  /** @type {ExportPost[]} */ const posts = [];
  let skipped = 0; let older = 0; let later = 0;
  for (const r of rows.slice(1)) {
    const day = dayOf(cell(r, at.date));
    if (!day) { skipped += 1; continue; }
    const age = daysFrom(day, o.today);
    if (age < 0) { skipped += 1; later += 1; continue; }
    if (age >= WINDOW_DAYS) { older += 1; continue; }
    const words = wordsAt.map((n) => String(r[n] ?? '').replace(/\s+/g, ' ').trim()).find(Boolean) || '';
    const link = String(cell(r, at.link) ?? '').trim();
    posts.push({
      i: 0, day, text: words.slice(0, POST_TEXT_MAX), kind: kindOf(cell(r, at.type)),
      link: /^https:\/\/(www\.|m\.)?(facebook\.com|fb\.com|fb\.watch)\//i.test(link) ? link.slice(0, 300) : null,
      reactions: countOf(cell(r, at.reactions)), comments: countOf(cell(r, at.comments)), shares: countOf(cell(r, at.shares)), reach: countOf(cell(r, at.reach)),
    });
  }
  posts.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  posts.forEach((p, k) => { p.i = k + 1; });
  const firstDay = posts.length ? posts[posts.length - 1].day : null;
  return { posts, columns, problem: null, skipped, older, later, firstDay };
}
