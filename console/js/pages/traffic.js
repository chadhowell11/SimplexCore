// Traffic (D27): visits to tenants' websites and what came of them, and which admin pages get used. Counts only: nobody
// is named, here or in what the platforms send. A website that isn't counted yet is said so, never shown as zero.
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { num } from '../format.js';
import { loadLogos } from '../logos.js';
import { facts, table, tenantId } from '../parts.js';
import { viewToggle } from '../view-toggle.js';
import { change, dayBars, followWords, plainDay, stateChip, stateNote } from './traffic-parts.js';

let body, setTabs;
try { ({ body, setTabs } = await initPage('traffic')); } catch { /* signing in */ }
const qs = new URLSearchParams(location.search);
let view = qs.get('view') === 'admin' ? 'admin' : 'websites';
let product = qs.get('product') || '';
let days = ['7', '28', '90'].includes(qs.get('days')) ? qs.get('days') : '28';
const tenant = qs.get('tenant');
const results = h('div', { class: 'stack' });

let shown = null; // the websites last read, to redraw them as panels or a list
const toggle = viewToggle('traffic', 'list', () => { if (shown && view === 'websites') results.replaceChildren(...drawWebsites(shown)); });
const daysSelect = (onPick) => {
  const el = h('select', { 'aria-label': 'Period' }, [['7', 'Last 7 days'], ['28', 'Last 28 days'], ['90', 'Last 90 days']].map(([v, t]) => h('option', { value: v, selected: v === days }, t)));
  el.addEventListener('change', () => { days = el.value; onPick(); });
  return el;
};
const remember = () => {
  const p = new URLSearchParams();
  if (tenant) p.set('tenant', tenant);
  if (view === 'admin' && !tenant) p.set('view', 'admin');
  if (product) p.set('product', product);
  if (days !== '28') p.set('days', days);
  history.replaceState(null, '', p.size ? `?${p}` : location.pathname);
};
// Only the newest request may draw, so a slow answer never replaces a later one.
let seq = 0;
const draw = async (fn) => {
  const my = ++seq; remember();
  try { const nodes = await fn(); if (my === seq) results.replaceChildren(...nodes.flat().filter(Boolean)); }
  catch (e) { if (my === seq) showLoadError(results, e); }
};

/* ---------------- Websites ---------------- */

function setupNotices(d) {
  if (!d.on) return [h('div', { class: 'notice warn' }, h('strong', {}, 'Telemetry is switched off '), '(SXC_TELEMETRY=off). Platforms\' counts are being refused; what was saved before is below.')];
  const shown = d.products.filter((p) => !product || p.key === product);
  const short = shown.filter((p) => p.key_state === 'too_short');
  const missing = shown.filter((p) => p.key_state === 'not_set');
  return [short.length ? h('div', { class: 'notice bad' }, `${short.map((p) => p.key_env).join(', ')} must be at least 32 characters. Until then its platform's counts are refused.`) : null,
    missing.length ? h('div', { class: 'notice note' }, h('strong', {}, 'Not connected yet: '), `${missing.map((p) => p.name).join(', ')}. Each one starts when its platform adds the counting and its key is set here (Owner steps, section 7).`) : null];
}

const siteHref = (w) => `?product=${encodeURIComponent(w.product_key)}&tenant=${encodeURIComponent(w.tenant_id)}`;
const site = (w) => ({ ...w, name: w.tenant_name });
const outside = (w) => (w.in_directory ? null : h('div', { class: 'small muted' }, 'Not in the tenant list'));
const visits = (w) => [num(w.visits.n), w.visits.change_pct != null ? h('div', { class: 'small muted' }, `${w.visits.change_pct > 0 ? '+' : ''}${num(w.visits.change_pct)}%`) : null];
const counting = (w) => [w.since ? h('div', { class: 'small muted' }, w.state === 'stale' ? `Nothing since ${plainDay(w.closed_through)}` : `Since ${plainDay(w.since)}`) : null,
  w.missing ? h('div', { class: 'small warn-text' }, `${w.missing} day${w.missing === 1 ? '' : 's'} missing`) : null];
const siteRow = (w) => {
  const f = followWords(w.follow_through), has = !!w.closed_through;
  return h('tr', {}, h('td', {}, tenantId(site(w), { href: siteHref(w), sub: outside(w) })), h('td', {}, w.product_name),
    h('td', { class: 'num' }, has ? visits(w) : '–'), h('td', { class: 'num' }, has ? num(w.search_visits) : '–'),
    h('td', {}, f.value, h('div', { class: 'small muted' }, f.note)), h('td', {}, stateChip(w.state), counting(w)));
};
const sitePanel = (w) => {
  const f = followWords(w.follow_through), has = !!w.closed_through;
  return h('article', { class: 'card' }, h('div', { class: 'card-top' }, tenantId(site(w), { href: siteHref(w), sub: [w.product_name, outside(w)], tag: 'h3' }), h('div', { class: 'chips' }, stateChip(w.state))),
    has && w.daily && w.daily.length ? dayBars(w.daily) : null,
    has ? facts([['Visits', visits(w)], ['From search', num(w.search_visits)], ['Follow-through', [f.value, h('div', { class: 'small muted' }, f.note)]]]) : h('p', { class: 'small muted' }, 'The first numbers appear once a full day is finished.'),
    h('div', {}, counting(w)));
};
function drawWebsites(d) {
  if (!d.websites.length) return [setupNotices(d), h('div', { class: 'panel empty' }, 'No website is being counted yet.')].flat().filter(Boolean);
  return [setupNotices(d), toggle.value === 'panels' ? h('div', { class: 'grid' }, d.websites.map(sitePanel)) : table(['Website', 'Platform', 'Visits', 'From search', 'Follow-through', 'Counting'], d.websites.map(siteRow)),
    h('p', { class: 'muted small' }, 'Finished days only. A visit is someone arriving, not a person: the same person coming back counts again. Follow-through is orders, requests and the like per 100 visits.')].flat().filter(Boolean);
}
async function websites() {
  shown = await apiFetch(`/api/traffic?days=${days}${product ? `&product=${encodeURIComponent(product)}` : ''}`);
  return drawWebsites(shown);
}

/* ---------------- one website ---------------- */

const GROUP = { looked_at_rarely_ordered: ['warn', 'Looked at, rarely ordered'], ordered_without_a_look: ['good', 'Ordered without a look'], rarely_seen: ['plain', 'Rarely seen'] };
const listPanel = (title, rows, total, empty) => h('div', { class: 'panel' }, h('h2', {}, title), rows.length
  ? h('ul', { class: 'share' }, rows.map((x) => h('li', {}, h('span', {}, x.label), h('span', { class: 'meter', 'aria-hidden': 'true' }, h('span', { class: 'fill', 'data-pct': total ? Math.round((100 * x.n) / total) : 0 })), h('b', { class: 'num' }, num(x.n)))))
  : h('p', { class: 'muted' }, empty));

async function oneWebsite() {
  const d = await apiFetch(`/api/traffic/tenant/${encodeURIComponent(product)}/${encodeURIComponent(tenant)}?days=${days}`);
  const r = d.report, note = stateNote(r), f = followWords(r.follow_through);
  const head = h('div', { class: 'panel' }, h('div', { class: 'card-top' }, tenantId({ product_key: product, tenant_id: tenant, name: d.tenant_name }, { href: null, sub: d.product_name, size: 'lg', tag: 'h2' }), h('div', { class: 'chips' }, stateChip(r.state))),
    note ? h('p', { class: r.state === 'stale' ? 'small warn-text' : 'small muted' }, note) : null,
    r.from ? h('div', { class: 'stack-s' }, h('dl', { class: 'kv kv-4' },
      h('div', {}, h('dt', {}, 'Visits'), h('dd', {}, num(r.visits.n)), h('div', { class: 'small muted' }, change(r.visits))),
      h('div', {}, h('dt', {}, 'Follow-through'), h('dd', {}, f.value), h('div', { class: 'small muted' }, f.note)),
      r.outcomes.map((o) => h('div', {}, h('dt', {}, o.label), h('dd', {}, num(o.n)), o.before == null ? null : h('div', { class: 'small muted' }, `${num(o.before)} before`)))),
    dayBars(r.daily), h('p', { class: 'small muted' }, `Visits a day, ${plainDay(r.from)} to ${plainDay(r.to)}.${r.missing.length ? ' A tall pale bar is a day that couldn\'t be told.' : ''}`)) : null);
  const back = h('p', {}, h('a', { href: product ? `/traffic?product=${encodeURIComponent(product)}` : '/traffic' }, 'All websites'));
  const out = [back, head];
  if (r.from) {
    if (r.gaps.length) out.push(h('div', { class: 'notice warn' }, h('strong', {}, 'The counts and the platform\'s own totals differ. '),
      r.gaps.slice(0, 5).map((g) => `${plainDay(g.day)}: ${g.label.toLowerCase()} counted ${num(g.counted)}, platform says ${num(g.platform)}.`).join(' '), r.gaps.length > 5 ? ` And ${r.gaps.length - 5} more.` : ''));
    const sum = (l) => l.reduce((a, x) => a + x.n, 0);
    const pages = r.pages.slice(0, 10);
    out.push(h('div', { class: 'grid' }, listPanel('Where visits came from', r.sources, r.visits.n, 'No visits in this period.'),
      listPanel('Pages opened', pages, sum(r.pages), 'No pages opened in this period.'), listPanel('Devices', r.devices, r.visits.n, 'No visits in this period.'),
      r.taps.length ? listPanel('Taps', r.taps, sum(r.taps), '') : null));
    if (r.items.label) out.push(h('section', { 'aria-labelledby': 'items-title' }, h('h2', { class: 'section-title', id: 'items-title' }, `${r.items.label}: looked at and ordered online`), r.items.list.length
      ? table(['Name', 'Looked at', 'Orders', 'Plates', 'What it suggests'], r.items.list.slice(0, 100).map((x) => h('tr', {}, h('td', {}, x.name || h('span', { class: 'mono' }, x.item)),
        h('td', { class: 'num' }, num(x.views)), h('td', { class: 'num' }, num(x.orders)), h('td', { class: 'num' }, num(x.units)),
        h('td', {}, x.orderable ? (x.group ? h('span', { class: `chip ${GROUP[x.group][0]}` }, GROUP[x.group][1]) : '') : h('span', { class: 'small muted' }, 'Couldn\'t be ordered online for some of this time')))))
      : h('div', { class: 'panel empty' }, 'None looked at or ordered in this period.'),
    h('p', { class: 'small muted' }, 'Side by side, not a rate: something simple can go straight into the cart without being opened.')));
  }
  out.push(h('section', { 'aria-labelledby': 'use-title' }, h('h2', { class: 'section-title', id: 'use-title' }, 'Admin use'), adminTables(d.admin, false)));
  return out;
}

/* ---------------- Admin use ---------------- */

const roleWords = (roles) => Object.entries(roles).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${num(n)}`).join(' · ');
function adminTables(a, everyone) {
  if (!a.sending) return h('div', { class: 'panel empty' }, 'No admin use has been sent in this period.');
  const cols = (first) => [first, 'Times', ...(everyone ? ['Tenants'] : []), 'By role'];
  const row = (x) => h('tr', {}, h('td', {}, x.label), h('td', { class: 'num' }, num(x.n)), everyone ? h('td', { class: 'num' }, num(x.tenants)) : null, h('td', { class: 'small' }, roleWords(x.roles)));
  const opened = a.pages.filter((x) => x.n), never = a.pages.filter((x) => !x.n);
  return h('div', { class: 'stack' }, opened.length ? table(cols('Page opened'), opened.map(row)) : null,
    never.length ? h('div', { class: 'panel' }, h('h2', {}, 'Nobody opened'), h('p', {}, never.map((x) => x.label).join(', '))) : null, a.actions.length ? table(cols('Done'), a.actions.map(row)) : null);
}
async function adminUse(products) {
  if (!product) product = products[0].key;
  const a = await apiFetch(`/api/traffic/admin/${encodeURIComponent(product)}?days=${days}`);
  return [adminTables(a, true), h('p', { class: 'muted small' }, 'By page, action and role, never by person. Where a tenant has one owner, the owner\'s count is that person\'s, so this stays in the console and is never shown to a tenant.')];
}

if (body) {
  try {
    await loadLogos();
    if (tenant && product) {
      const go = () => draw(oneWebsite).then(fills);
      body.replaceChildren(h('div', { class: 'toolbar' }, daysSelect(go)), results);
      await go();
    } else {
      const products = (await apiFetch('/api/overview')).products.filter((p) => p.data_scope === 'directory');
      if (!products.some((p) => p.key === product)) product = '';
      const plat = h('select', { 'aria-label': 'Platform' });
      const fill = () => { plat.replaceChildren(...(view === 'websites' ? [h('option', { value: '' }, 'All platforms')] : []), ...products.map((p) => h('option', { value: p.key, selected: p.key === product }, p.name))); plat.value = product; };
      const load = () => { toggle.el.hidden = view === 'admin'; return draw(() => (view === 'admin' ? adminUse(products) : websites())); };
      plat.addEventListener('change', () => { product = plat.value; load(); });
      const tabs = h('div', { class: 'tabs', role: 'tablist' }, [['websites', 'Websites'], ['admin', 'Admin use']].map(([k, t]) => {
        const a = h('a', { href: k === 'admin' ? '?view=admin' : '?', role: 'tab', 'data-view': k, 'aria-selected': String(view === k) }, t);
        a.addEventListener('click', (e) => { e.preventDefault(); view = k; if (view === 'admin' && !product) product = products[0].key; tabs.querySelectorAll('a').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.view === k))); fill(); load(); });
        return a;
      }));
      if (view === 'admin' && !product) product = products[0].key;
      fill(); setTabs(tabs);
      body.replaceChildren(h('div', { class: 'toolbar' }, plat, daysSelect(load), h('span', { class: 'spacer' }), toggle.el), results);
      await load();
    }
  } catch (e) { showLoadError(body, e); }
}
function fills() { results.querySelectorAll('.meter .fill').forEach((el) => { el.style.width = `${el.dataset.pct}%`; }); }
