// Activity: counts of accounts and sign-ins per platform, with the 30-day trend of "signed in within 7 days".
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { num, day, readState } from '../format.js';
import { platformLogo } from '../logos.js';
import { table } from '../parts.js';
import { viewToggle } from '../view-toggle.js';

let body;
try { ({ body } = await initPage('activity')); } catch { /* signing in */ }
const SVG = 'http://www.w3.org/2000/svg';
const s = (tag, attrs) => { const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); return el; };

function spark(points) {
  const W = 300, H = 64, pad = 4;
  const svg = s('svg', { class: 'spark', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Signed in within 7 days, last 30 days' });
  svg.append(s('line', { class: 'base', x1: 0, x2: W, y1: H - pad, y2: H - pad }));
  if (points.length < 2) return svg;
  const max = Math.max(1, ...points);
  const xy = points.map((v, i) => [(i / (points.length - 1)) * W, H - pad - (v / max) * (H - 2 * pad)]);
  const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  svg.append(s('path', { class: 'area', d: `${d} L${W} ${H - pad} L0 ${H - pad} Z` }), s('path', { class: 'line', d }));
  return svg;
}

const COLS = [['Accounts', 'users_total'], ['New, 30 days', 'new_30d'], ['Signed in, 1 day', 'active_1d'], ['Signed in, 7 days', 'active_7d'], ['Signed in, 30 days', 'active_30d']];
const why = (st) => (st.kind === 'not_configured' ? 'Not connected yet.' : st.kind === 'failed' ? 'Could not read yet.' : 'No reading yet.');
const ident = (p, sub, tag) => h('div', { class: 'ident' }, platformLogo(p.key, p.name), h('div', { class: 'ident-text' }, h(tag, { class: 'ident-name' }, p.name), h('div', { class: 'small muted' }, sub)));
const trend = (rows) => (rows.length > 1 ? spark(rows.map((r) => r.active_7d)) : null);

const panel = ({ p, rows, last, st }) => h('article', { class: 'card' }, ident(p, last ? `As of ${day(last.taken_at)}` : why(st), 'h3'),
  last ? h('dl', { class: 'kv' }, COLS.map(([k, f]) => h('div', {}, h('dt', {}, k), h('dd', {}, num(last[f]))))) : null,
  rows.length > 1 ? h('div', {}, h('p', { class: 'small muted' }, 'Signed in within 7 days, by day'), trend(rows)) : null,
  st.kind === 'failed' ? h('div', { class: 'notice warn' }, st.text) : null);
const list = (all) => table(['Platform', ...COLS.map(([k]) => k), 'Last 30 days'], all.map(({ p, rows, last, st }) => h('tr', {},
  h('td', {}, ident(p, last ? `As of ${day(last.taken_at)}` : why(st), 'strong'), st.kind === 'failed' ? h('div', { class: 'small warn-text' }, st.text) : null),
  COLS.map(([, f]) => h('td', { class: 'num' }, last ? num(last[f]) : '–')), h('td', { class: 'spark-cell' }, trend(rows)))));

if (body) {
  try {
    const [{ products }, d] = await Promise.all([apiFetch('/api/overview'), apiFetch('/api/activity?days=30')]);
    const all = products.filter((p) => p.data_scope === 'directory' || p.data_scope === 'activity_only').map((p) => {
      const rows = d.activity.filter((a) => a.product_key === p.key);
      return { p, rows, last: rows.at(-1), st: readState(d.runs.find((r) => r.product_key === p.key)) };
    });
    const out = h('div');
    const draw = (view) => out.replaceChildren(view === 'panels' ? h('div', { class: 'grid' }, all.map(panel)) : list(all));
    const toggle = viewToggle('activity', 'panels', draw);
    draw(toggle.value);
    body.replaceChildren(h('div', { class: 'toolbar end-only' }, toggle.el), out,
      h('p', { class: 'muted small' }, 'Counts only: SimplexCore never receives who signed in. "Signed in" means a fresh sign-in, so people who stay signed in for weeks are undercounted. OwnHealth counts any signed-in visit, and SimplexCore reads nothing else from it (counts only, no health or lab data).'));
  } catch (e) { showLoadError(body, e); }
}
