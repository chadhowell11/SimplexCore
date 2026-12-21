import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { day, num } from '../format.js';
import { productTabs, readNotices } from './_filters.js';

let body, setTabs;
try { ({ body, setTabs } = await initPage('tenants')); } catch { /* signing in */ }
let product = new URLSearchParams(location.search).get('product');
let search = '';
let showGone = false;
let products = [];

const results = h('div');
async function load() {
  const qs = new URLSearchParams();
  if (product) qs.set('product', product);
  if (search) qs.set('q', search);
  if (showGone) qs.set('include_gone', '1');
  const d = await apiFetch(`/api/tenants?${qs}`);
  const notices = readNotices(products, d.runs, product);
  const anyRead = d.runs.some((r) => r.last_ok_at && (!product || r.product_key === product));
  let content;
  if (d.tenants.length) {
    content = h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Tenant', 'Platform', 'Address', 'Status', 'Plan', 'Domains', 'Created'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, d.tenants.map((t) => h('tr', {},
        h('td', {}, h('strong', {}, t.name), t.gone_at ? h('div', { class: 'small muted' }, `Removed from the platform ${day(t.gone_at)}`) : null),
        h('td', {}, t.product_name), h('td', { class: 'mono' }, t.slug || ''), h('td', {}, t.status || ''), h('td', {}, t.plan || ''),
        h('td', { class: 'num' }, num(t.domains)), h('td', {}, day(t.created_at)))))));
  } else if (!anyRead) {
    content = h('div', { class: 'panel empty' }, 'No tenants have been read yet. See the notes above.');
  } else {
    content = h('div', { class: 'panel empty' }, search ? `No tenant matches "${search}".` : 'Read successfully: there are no tenants here.');
  }
  results.replaceChildren(...notices, h('p', { class: 'muted small' }, `${num(d.tenants.length)} shown`), content);
}

if (body) {
  try {
    products = (await apiFetch('/api/overview')).products;
    const box = h('input', { type: 'search', placeholder: 'Search by name or address', 'aria-label': 'Search tenants' });
    let t;
    box.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { search = box.value.trim(); load().catch((e) => showLoadError(results, e)); }, 250); });
    const gone = h('input', { type: 'checkbox' });
    gone.addEventListener('change', () => { showGone = gone.checked; load().catch((e) => showLoadError(results, e)); });
    setTabs(productTabs(products.filter((p) => p.data_scope === 'directory'), product, (k) => { product = k; document.querySelectorAll('.page-tabs .tabs a').forEach((a) => a.setAttribute('aria-selected', String(a.getAttribute('href') === (k ? `?product=${k}` : '?')))); load().catch((e) => showLoadError(results, e)); }));
    body.replaceChildren(
      h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, box), h('label', { class: 'check' }, gone, 'Include removed tenants')),
      results);
    await load();
  } catch (e) { showLoadError(body, e); }
}
