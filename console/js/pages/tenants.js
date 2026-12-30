// Tenants: every one, as panels or a list, and a side drawer with everything SimplexCore knows about one (?open=, D42).
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { openDrawer } from '../drawer.js';
import { day, domainChip, num, tenantChip } from '../format.js';
import { loadLogos } from '../logos.js';
import { facts, siteLink, table, tenantHref, tenantId } from '../parts.js';
import { viewToggle } from '../view-toggle.js';
import { productTabs, readNotices } from './_filters.js';
import { change, followWords, stateChip, stateNote } from './traffic-parts.js';

let body, setTabs;
try { ({ body, setTabs } = await initPage('tenants')); } catch { /* signing in */ }
let product = new URLSearchParams(location.search).get('product');
let search = '';
let showGone = false;
let products = [];
let data = { tenants: [], runs: [] };
const results = h('div', { class: 'stack' });
const toggle = viewToggle('tenants', 'panels', () => draw());

const removed = (t) => (t.gone_at ? h('div', { class: 'small muted' }, `Removed from the platform ${day(t.gone_at)}`) : null);
const panel = (t) => h('article', { class: 'card' },
  h('div', { class: 'card-top' }, tenantId(t, { sub: t.product_name, size: 'lg', tag: 'h3' }), h('div', { class: 'chips' }, tenantChip(t.status))),
  removed(t),
  facts([['Address', t.slug ? h('span', { class: 'mono' }, t.slug) : null], ['Plan', t.plan], ['Domains', num(t.domains)], ['Created', day(t.created_at)]]));
const list = (tenants) => table(['Tenant', 'Platform', 'Address', 'Status', 'Plan', 'Domains', 'Created'], tenants.map((t) => h('tr', {},
  h('td', {}, tenantId(t), removed(t)), h('td', {}, t.product_name), h('td', { class: 'mono' }, t.slug || ''), h('td', {}, tenantChip(t.status)), h('td', {}, t.plan || ''),
  h('td', { class: 'num' }, num(t.domains)), h('td', {}, day(t.created_at)))));

function draw() {
  const { tenants, runs } = data;
  const anyRead = runs.some((r) => r.last_ok_at && (!product || r.product_key === product));
  results.replaceChildren(...readNotices(products, runs, product),
    h('p', { class: 'muted small' }, `${num(tenants.length)} shown`),
    tenants.length ? (toggle.value === 'panels' ? h('div', { class: 'grid' }, tenants.map(panel)) : list(tenants))
      : h('div', { class: 'panel empty' }, !anyRead ? 'No tenants have been read yet. See the notes above.' : search ? `No tenant matches "${search}".` : 'Read successfully: there are no tenants here.'));
}

let seq = 0;
async function load() {
  const my = ++seq;
  const qs = new URLSearchParams();
  if (product) qs.set('product', product);
  if (search) qs.set('q', search);
  if (showGone) qs.set('include_gone', '1');
  try {
    const d = await apiFetch(`/api/tenants?${qs}`);
    if (my !== seq) return;
    data = d; draw();
  } catch (e) { if (my === seq) showLoadError(results, e); }
}

/* ---------------- one tenant ---------------- */

const part = (title, link, ...inside) => h('section', { class: 'drawer-part' }, h('div', { class: 'part-head' }, h('h3', {}, title), link ? h('a', { class: 'small', href: link[0] }, link[1]) : null), ...inside);
const SCAN = { draft: ['note', 'Draft'], approved: ['good', 'Approved'] };
const GOOGLE = { connected: ['good', 'Connected'], choose_location: ['note', 'Profile not chosen'], reconnect: ['warn', 'Reconnect needed'] };
const META = { connected: ['good', 'Connected'], choose_page: ['note', 'Page not chosen'], reconnect: ['warn', 'Reconnect needed'] };
const chip = ([c, t]) => h('span', { class: `chip ${c}` }, t);

function logoLine(l) {
  if (!l) return 'Its logo is looked for on its website within the hour.';
  if (l.state === 'ok') return `Logo from ${l.host}, checked ${day(l.checked_at)}.`;
  return l.state === 'none' ? `No logo to show: ${l.why || 'its website names none'}.` : `Its logo couldn't be read ${day(l.checked_at)}: ${l.why || 'no detail'}.`;
}
function detail(d) {
  const t = d.tenant, v = d.traffic, f = followWords(v.follow_through), note = stateNote(v);
  const traffic = `/traffic?product=${encodeURIComponent(t.product_key)}&tenant=${encodeURIComponent(t.tenant_id)}`;
  return [
    h('div', { class: 'card-top' }, tenantId(t, { href: null, sub: t.product_name, size: 'lg' }), h('div', { class: 'chips' }, tenantChip(t.status))),
    removed(t),
    facts([['Address', t.slug ? h('span', { class: 'mono' }, t.slug) : null], ['Plan', t.plan], ['Created', day(t.created_at)], ['First seen here', day(t.first_seen_at)]]),
    part('Domains', [`/domains?product=${encodeURIComponent(t.product_key)}`, 'All domains'], d.domains.length
      ? h('ul', { class: 'rows' }, d.domains.map((x) => h('li', {}, h('div', { class: 'grow-text' }, siteLink(x.host), x.is_primary ? h('div', { class: 'small muted' }, 'Primary address') : null, x.last_check_error ? h('div', { class: 'small muted' }, x.last_check_error) : null), h('div', { class: 'end' }, domainChip(x.state)))))
      : h('p', { class: 'muted' }, 'No domains.')),
    part('Website visits, 28 days', v.closed_through ? [traffic, 'All of its traffic'] : null, h('p', {}, stateChip(v.state)),
      note ? h('p', { class: 'small muted' }, note) : null,
      v.closed_through ? facts([['Visits', [num(v.visits.n), change(v.visits) ? h('div', { class: 'small muted' }, change(v.visits)) : null]], ['Follow-through', [f.value, h('div', { class: 'small muted' }, f.note)]]]) : null),
    part('Presence Score', d.presence ? [`/presence?company=${encodeURIComponent(d.presence.company_id)}`, 'Open the report'] : ['/presence', 'Scan a business'],
      !d.presence ? h('p', { class: 'muted' }, 'Not linked to a scanned business.')
        : !d.presence.scan_id ? h('p', { class: 'muted' }, 'Linked, with no scan to show.')
          : h('p', {}, h('strong', { class: 'big' }, d.presence.score == null ? 'Too little to score' : String(d.presence.score)), ' ', chip(SCAN[d.presence.status] || ['plain', d.presence.status]), h('span', { class: 'small muted' }, ` Scanned ${day(d.presence.created_at)}`))),
    part('Facebook and Instagram', ['/meta', 'All connections'], d.meta
      ? h('div', {}, h('p', {}, chip(META[d.meta.state] || ['plain', d.meta.state])), h('p', { class: 'small muted' }, [d.meta.page_name, d.meta.ig_username ? `@${d.meta.ig_username}` : null, d.meta.problem].filter(Boolean).join(' · ')))
      : h('p', { class: 'muted' }, 'Not connected.')),
    part('Google Business Profile', ['/google', 'All connections'], d.google
      ? h('div', {}, h('p', {}, chip(GOOGLE[d.google.state] || ['plain', d.google.state])), h('p', { class: 'small muted' }, [d.google.title, d.google.address, d.google.problem].filter(Boolean).join(' · ')))
      : h('p', { class: 'muted' }, 'Not connected.')),
    h('p', { class: 'small muted' }, logoLine(d.logo)),
  ];
}

let open = null; // the drawer on screen, if any
const wanted = () => new URLSearchParams(location.search).get('open');
/** Show what the address asks for: the tenant in ?open=, or none. */
async function showOpen() {
  const id = wanted();
  if (open) { const o = open; open = null; o.close(); }
  if (!id) return;
  const cut = id.indexOf('/');
  const d = openDrawer({ title: 'Tenant', from: 'Tenants', onClose: () => {
    if (open !== d) return;
    open = null;
    if (history.state && history.state.drawer) history.back();
    else { const p = new URLSearchParams(location.search); p.delete('open'); history.replaceState(null, '', p.size ? `?${p}` : location.pathname); }
  } });
  open = d;
  d.body.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
  try { const r = await apiFetch(`/api/tenants/${encodeURIComponent(id.slice(0, cut))}/${encodeURIComponent(id.slice(cut + 1))}`); d.body.replaceChildren(...detail(r).filter(Boolean)); }
  catch (e) { showLoadError(d.body, e); }
}

if (body) {
  try {
    [{ products }] = await Promise.all([apiFetch('/api/overview'), loadLogos()]);
    const box = h('input', { type: 'search', placeholder: 'Search by name or address', 'aria-label': 'Search tenants' });
    let t;
    box.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { search = box.value.trim(); load(); }, 250); });
    const gone = h('input', { type: 'checkbox' });
    gone.addEventListener('change', () => { showGone = gone.checked; load(); });
    setTabs(productTabs(products.filter((p) => p.data_scope === 'directory'), product, (k) => { product = k; load(); }));
    body.replaceChildren(
      h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, box), h('label', { class: 'check' }, gone, 'Include removed tenants'), toggle.el),
      results);
    // A tenant's name opens it here, without leaving the list; a new tab still works from the link itself.
    const base = tenantHref('', '').split('=')[0];
    results.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a || !a.getAttribute('href').startsWith(base) || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      const p = new URLSearchParams(location.search); p.set('open', new URL(a.href).searchParams.get('open'));
      history.pushState({ drawer: true }, '', `?${p}`);
      showOpen();
    });
    window.addEventListener('popstate', showOpen);
    await load();
    await showOpen();
  } catch (e) { showLoadError(body, e); }
}
