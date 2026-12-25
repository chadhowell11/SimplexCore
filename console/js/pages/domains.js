// Domains, under the tenant each belongs to (D42): a panel per tenant, or one table with a heading row per tenant.
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { ago, day, domainChip, num, tenantChip } from '../format.js';
import { groupDomains, needsLook } from '../domain-groups.js';
import { loadLogos, platformLogo } from '../logos.js';
import { siteLink, tenantId } from '../parts.js';
import { viewToggle } from '../view-toggle.js';
import { productTabs, readNotices } from './_filters.js';

let body, setTabs;
try { ({ body, setTabs } = await initPage('domains')); } catch { /* signing in */ }
const qs = new URLSearchParams(location.search);
let product = qs.get('product');
let attention = qs.get('attention') === '1';
let search = '';
let products = [];
let data = { domains: [], runs: [] };
const results = h('div', { class: 'stack' });
const toggle = viewToggle('domains', 'list', () => draw());

const remember = () => {
  const p = new URLSearchParams();
  if (product) p.set('product', product);
  if (attention) p.set('attention', '1');
  history.replaceState(null, '', p.size ? `?${p}` : location.pathname);
};
const count = (n, one) => `${num(n)} ${one}${n === 1 ? '' : 's'}`;
const lookChip = (g) => (g.look ? h('span', { class: 'chip warn' }, `${num(g.look)} to look at`) : null);
const state = (x) => [domainChip(x.state), x.last_check_error ? h('div', { class: 'small muted' }, x.last_check_error) : null];
const head = (g, tag) => (g.tenant_id
  ? tenantId(g, { sub: [g.product_name, ` · ${count(g.domains.length, 'domain')}`], tag })
  : h('div', { class: 'ident' }, platformLogo(g.product_key, g.product_name), h('div', { class: 'ident-text' }, h(tag, { class: 'ident-name' }, 'No tenant'),
    h('div', { class: 'small muted' }, `${g.product_name} · ${count(g.domains.length, 'domain')} the platform hasn't tied to a tenant`))));

const panel = (g) => h('article', { class: 'card' },
  h('div', { class: 'card-top' }, head(g, 'h3'), h('div', { class: 'chips' }, tenantChip(g.status), lookChip(g))),
  h('ul', { class: 'rows' }, g.domains.map((x) => h('li', {}, h('div', { class: 'grow-text' }, siteLink(x.host),
    h('div', { class: 'small muted' }, [x.is_primary ? 'Primary address' : null, x.verified_at ? `Verified ${day(x.verified_at)}` : 'Not verified yet'].filter(Boolean).join(' · '))),
  h('div', { class: 'end' }, state(x))))));

const list = (groups) => h('div', { class: 'table-wrap' }, h('table', { class: 'grouped' },
  h('thead', {}, h('tr', {}, ['Address', 'State', 'Verified', 'Last check'].map((t) => h('th', { scope: 'col' }, t)))),
  groups.map((g) => h('tbody', {},
    h('tr', { class: 'group-row' }, h('th', { scope: 'rowgroup', colspan: 4 }, h('div', { class: 'group-head' }, head(g, 'strong'), h('div', { class: 'chips' }, tenantChip(g.status), lookChip(g))))),
    g.domains.map((x) => h('tr', {},
      h('td', {}, siteLink(x.host), x.is_primary ? h('div', { class: 'small muted' }, 'Primary address') : null),
      h('td', {}, state(x)), h('td', {}, day(x.verified_at) || 'Not yet'), h('td', {}, x.last_check_at ? ago(x.last_check_at) : '')))))));

function draw() {
  const { domains, runs } = data;
  const notices = readNotices(products, runs, product);
  const anyRead = runs.some((r) => r.last_ok_at && (!product || r.product_key === product));
  const groups = groupDomains(domains, { search, attention });
  const shown = groups.reduce((n, g) => n + g.domains.length, 0);
  const tenants = groups.filter((g) => g.tenant_id).length;
  const empty = !domains.length ? (anyRead ? 'Read successfully: there are no domains here.' : 'No domains have been read yet. See the notes above.')
    : search ? `No address or tenant matches "${search}"${attention ? ' among the ones that need attention' : ''}.` : 'Every address here is working.';
  results.replaceChildren(...notices,
    domains.length ? h('p', { class: 'muted small' }, `${count(shown, 'domain')} across ${count(tenants, 'tenant')}. ${domains.some(needsLook) ? `${num(domains.filter(needsLook).length)} of ${num(domains.length)} not working yet.` : 'All working.'}`) : '',
    !groups.length ? h('div', { class: 'panel empty' }, empty) : toggle.value === 'panels' ? h('div', { class: 'grid wide' }, groups.map(panel)) : list(groups));
}

let seq = 0;
async function load() {
  const my = ++seq;
  try {
    const d = await apiFetch(`/api/domains${product ? `?product=${encodeURIComponent(product)}` : ''}`);
    if (my !== seq) return;
    data = d; draw();
  } catch (e) { if (my === seq) showLoadError(results, e); }
}

if (body) {
  try {
    [{ products }] = await Promise.all([apiFetch('/api/overview'), loadLogos()]);
    const box = h('input', { type: 'search', placeholder: 'Search by address or tenant', 'aria-label': 'Search domains' });
    box.addEventListener('input', () => { search = box.value.trim(); draw(); });
    const only = h('input', { type: 'checkbox', checked: attention });
    only.addEventListener('change', () => { attention = only.checked; remember(); draw(); });
    setTabs(productTabs(products.filter((p) => p.data_scope === 'directory'), product, (k) => { product = k; remember(); load(); }));
    body.replaceChildren(h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, box), h('label', { class: 'check' }, only, 'Needs attention'), toggle.el), results);
    await load();
  } catch (e) { showLoadError(body, e); }
}
