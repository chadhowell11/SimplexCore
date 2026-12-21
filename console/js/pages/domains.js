import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { ago, day, domainChip } from '../format.js';
import { productTabs, readNotices } from './_filters.js';

let body, setTabs;
try { ({ body, setTabs } = await initPage('domains')); } catch { /* signing in */ }
let product = new URLSearchParams(location.search).get('product');
let products = [];
const results = h('div');

async function load() {
  const d = await apiFetch(`/api/domains${product ? `?product=${product}` : ''}`);
  const notices = readNotices(products, d.runs, product);
  const anyRead = d.runs.some((r) => r.last_ok_at && (!product || r.product_key === product));
  const content = d.domains.length
    ? h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Address', 'Tenant', 'Platform', 'State', 'Verified', 'Last check'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, d.domains.map((x) => h('tr', {},
          h('td', {}, h('span', { class: 'mono' }, x.host), x.is_primary ? h('div', { class: 'small muted' }, 'Primary address') : null),
          h('td', {}, x.tenant_name || ''), h('td', {}, x.product_name),
          h('td', {}, domainChip(x.state), x.last_check_error ? h('div', { class: 'small muted' }, x.last_check_error) : null),
          h('td', {}, day(x.verified_at)), h('td', {}, x.last_check_at ? ago(x.last_check_at) : ''))))))
    : h('div', { class: 'panel empty' }, anyRead ? 'Read successfully: there are no domains here.' : 'No domains have been read yet. See the notes above.');
  results.replaceChildren(...notices, content);
}

if (body) {
  try {
    products = (await apiFetch('/api/overview')).products;
    setTabs(productTabs(products.filter((p) => p.data_scope === 'directory'), product, (k) => {
      product = k;
      document.querySelectorAll('.page-tabs .tabs a').forEach((a) => a.setAttribute('aria-selected', String(a.getAttribute('href') === (k ? `?product=${k}` : '?'))));
      load().catch((e) => showLoadError(results, e));
    }));
    body.replaceChildren(results);
    await load();
  } catch (e) { showLoadError(body, e); }
}
