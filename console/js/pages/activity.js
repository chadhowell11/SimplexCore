// Activity: counts of accounts and sign-ins per platform, with the 30-day trend of "signed in within 7 days".
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { num, day, readState } from '../format.js';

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

if (body) {
  try {
    const [{ products }, d] = await Promise.all([apiFetch('/api/overview'), apiFetch('/api/activity?days=30')]);
    const cards = products.filter((p) => p.data_scope === 'directory' || p.data_scope === 'activity_only').map((p) => {
      const rows = d.activity.filter((a) => a.product_key === p.key);
      const last = rows.at(-1);
      const st = readState(d.runs.find((r) => r.product_key === p.key));
      return h('article', { class: 'card' },
        h('div', { class: 'card-head' }, h('h3', {}, p.name), last ? h('span', { class: 'muted small' }, `as of ${day(last.taken_at)}`) : null),
        last ? h('dl', { class: 'kv' },
          [['Accounts', last.users_total], ['New, 30 days', last.new_30d], ['Signed in, 1 day', last.active_1d], ['Signed in, 7 days', last.active_7d], ['Signed in, 30 days', last.active_30d]]
            .map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, num(v)))))
          : h('p', { class: 'muted' }, st.kind === 'not_configured' ? 'Not connected yet.' : st.kind === 'failed' ? 'Could not read yet.' : 'No reading yet.'),
        rows.length > 1 ? h('div', {}, h('p', { class: 'small muted' }, 'Signed in within 7 days, by day'), spark(rows.map((r) => r.active_7d))) : null,
        st.kind === 'failed' ? h('div', { class: 'notice warn' }, st.text) : null);
    });
    body.replaceChildren(h('div', { class: 'grid' }, cards),
      h('p', { class: 'muted small' }, 'Counts only: SimplexCore never receives who signed in. "Signed in" means a fresh sign-in, so people who stay signed in for weeks are undercounted. OwnHealth counts any signed-in visit, and SimplexCore reads nothing else from it (counts only, no health or lab data).'));
  } catch (e) { showLoadError(body, e); }
}
