// Telemetry pieces two pages share (D27): the state words, a small daily chart, and Results beside a Presence scan.
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { num } from '../format.js';

const SVG = 'http://www.w3.org/2000/svg';
const s = (tag, attrs) => { const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); return el; };
/** A plain date (YYYY-MM-DD) is the tenant's own day: shown as written, never shifted by the viewer's time zone. */
export const plainDay = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' }) : '');

const STATE = { ok: ['good', 'Counting'], too_little: ['note', 'Just started'], stale: ['warn', 'Gone quiet'], not_started: ['plain', 'Not measured yet'] };
export const stateChip = (state) => { const [c, t] = STATE[state] || ['plain', state]; return h('span', { class: `chip ${c}` }, t); };

/** What the reader needs to know before trusting the numbers, or null. */
export function stateNote(r) {
  if (r.state === 'not_started') return 'Not measured yet: this website isn\'t sending counts.';
  if (r.state === 'stale') return `Couldn't tell since ${plainDay(r.closed_through)}: no day has been finished after that. These numbers end there.`;
  if (!r.since) return 'Counting has started. The first numbers appear once a full day is finished.';
  if (r.state === 'too_little') return `Measuring since ${plainDay(r.since)}. Comparisons start after 28 full days.`;
  if (r.missing && r.missing.length) return `${r.missing.length} day${r.missing.length === 1 ? '' : 's'} couldn't be told (${r.missing.slice(0, 3).map(plainDay).join(', ')}${r.missing.length > 3 ? '…' : ''}), so nothing is compared with the period before.`;
  return null;
}
export const change = (v) => (v.change_pct == null ? null : `${v.change_pct > 0 ? '+' : ''}${num(v.change_pct)}% on the ${num(v.before)} before`);
const VERDICT = { up: 'Up', down: 'Down', same: 'About the same' };
/** Follow-through as words: the rate, or why there isn't one. */
export function followWords(f) {
  if (f.per_100 == null) return { value: '–', note: f.why === 'few_visits' ? 'Too few visits for a rate (needs 200).' : 'No finished days yet.' };
  const was = f.before_per_100 == null ? '' : `, from ${f.before_per_100}`;
  return { value: `${f.per_100} per 100 visits`, note: f.verdict ? `${VERDICT[f.verdict]}${was}.` : f.why === 'few_outcomes' ? `Too few to call up or down${was}.` : f.why === 'missing_days' ? 'Not compared: a day is missing in this period or the one before.' : f.why === 'too_new' ? 'Nothing to compare with yet.' : `Too few visits before to compare${was}.` };
}

/** Visits a day as bars. A day that couldn't be told is a full-height tinted bar, never an empty bar. */
export function dayBars(daily, label = 'Visits a day') {
  const W = 600, H = 96, gap = daily.length > 40 ? 1 : 2, w = W / Math.max(1, daily.length);
  const max = Math.max(1, ...daily.map((d) => d.visits || 0));
  const unknown = daily.filter((d) => d.visits == null).length;
  const svg = s('svg', { class: 'day-bars', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img',
    'aria-label': `${label}, ${daily.length} days, most in a day ${max}${unknown ? `, ${unknown} not known` : ''}` });
  daily.forEach((d, i) => {
    const v = d.visits == null ? H - 2 : d.visits ? Math.max(2, (d.visits / max) * (H - 4)) : 0;
    const r = s('rect', { class: d.visits == null ? 'gap' : 'bar', x: (i * w + gap / 2).toFixed(2), y: (H - 1 - v).toFixed(2), width: Math.max(0.5, w - gap).toFixed(2), height: v.toFixed(2) });
    const t = s('title', {}); t.textContent = `${plainDay(d.day)}: ${d.visits == null ? 'couldn\'t tell' : `${num(d.visits)} visits`}`;
    r.append(t); svg.append(r);
  });
  svg.append(s('line', { class: 'base', x1: 0, x2: W, y1: H - 1, y2: H - 1 }));
  return svg;
}

/**
 * Results beside the Presence Score (docs/TELEMETRY-DESIGN.md §9): what visits came of it, never part of the 100 points.
 * null for a business that isn't linked to a tenant: a prospect's score is complete without it. A failed read says so.
 */
export async function resultsPanel(companyId) {
  let results;
  const panel = (...kids) => h('div', { class: 'panel', id: 'results', 'aria-labelledby': 'results-title' }, h('h2', { id: 'results-title' }, 'Results'), ...kids);
  try { ({ results } = await apiFetch(`/api/traffic/results/${encodeURIComponent(companyId)}`)); }
  catch (e) { return panel(h('p', { class: 'small warn-text' }, `Couldn't load the visits: ${e.message}`)); }
  if (!results.length) return null;
  return panel(h('p', { class: 'small muted' }, 'Visits to the website and what came of them, in the last 28 finished days. Shown beside the score, never counted in it.'),
    results.map((x) => {
      const r = x.results, note = stateNote(r), f = followWords(r.follow_through);
      return h('div', { class: 'stack-s' },
        h('p', {}, h('strong', {}, x.tenant_name), ` on ${x.product_name} `, stateChip(r.state)),
        note ? h('p', { class: 'small muted' }, note) : null,
        r.from ? h('dl', { class: 'kv kv-4' },
          h('div', {}, h('dt', {}, 'Visits'), h('dd', {}, num(r.visits.n)), h('div', { class: 'small muted' }, change(r.visits))),
          h('div', {}, h('dt', {}, 'From search (Found)'), h('dd', {}, num(r.search_visits))),
          h('div', {}, h('dt', {}, 'Follow-through (Chosen)'), h('dd', {}, f.value), h('div', { class: 'small muted' }, f.note)),
          h('div', {}, h('dt', {}, 'From social, email, QR (Active)'), h('dd', {}, num(r.active_visits)))) : null,
        x.start_here ? h('div', { class: 'notice note' }, h('strong', {}, 'Start here. '), x.start_here.text) : null,
        r.from ? h('p', { class: 'small' }, h('a', { href: `/traffic?tenant=${encodeURIComponent(x.tenant_id)}&product=${encodeURIComponent(x.product_key)}` }, 'All of its traffic')) : null);
    }));
}
