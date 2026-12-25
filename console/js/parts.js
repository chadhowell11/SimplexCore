// Pieces the pages share: a table, a tenant's cell (logo, name, a line under it), a panel's head, a number tile.
import { h } from './dom.js';
import { icon } from './icons.js';
import { tenantLogo } from './logos.js';

/** @param {string[]} cols @param {any[]} rows */
export const table = (cols, rows) => h('div', { class: 'table-wrap' }, h('table', {},
  h('thead', {}, h('tr', {}, cols.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, rows)));

/** The panel about one tenant, on the Tenants page. Every tenant's name links here unless the page has its own detail. */
export const tenantHref = (product, tenant) => `/tenants?open=${encodeURIComponent(`${product}/${tenant}`)}`;

/** Logo, name and a small line: the same in a table cell and at the top of a panel. @param {any} t @param {{ href?: string|null, sub?: any, size?: ''|'sm'|'lg', tag?: string }} [o] */
export function tenantId(t, { href = tenantHref(t.product_key, t.tenant_id), sub = null, size = '', tag = 'strong' } = {}) {
  const name = t.name || t.tenant_id || '';
  return h('div', { class: 'ident' }, tenantLogo(t, size),
    h('div', { class: 'ident-text' }, h(tag, { class: 'ident-name' }, href ? h('a', { href }, name) : name), sub ? h('div', { class: 'small muted' }, sub) : null));
}
/** An address as a link that opens the site in its own tab. @param {string} host */
export const siteLink = (host) => h('a', { class: 'mono site-link', href: `https://${host}`, target: '_blank', rel: 'noopener noreferrer' }, host, icon('external', 'icon ext'));

export const facts = (list) => h('dl', { class: 'kv' }, list.filter(Boolean).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', { class: 'small' }, v || '–'))));
export const statTile = ({ href, ico, label, value, note, tone }) => h('a', { class: `stat ${tone || ''}`, href },
  h('span', { class: 'stat-ico' }, icon(ico)), h('span', { class: 'stat-text' }, h('span', { class: 'stat-label' }, label), h('b', { class: 'stat-value' }, value), h('span', { class: 'small muted' }, note)));
