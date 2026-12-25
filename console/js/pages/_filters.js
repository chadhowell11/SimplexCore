// The product tabs shared by the Tenants and Domains pages. The open tab is in the URL (?product=).
import { h } from '../dom.js';
import { readState } from '../format.js';
import { platformLogo } from '../logos.js';

export function productTabs(products, current, onPick) {
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const all = [{ key: '', name: 'All platforms' }, ...products];
  for (const p of all) {
    const a = h('a', { href: p.key ? `?product=${p.key}` : '?', role: 'tab', 'aria-selected': String((current || '') === p.key) }, p.key ? platformLogo(p.key, p.name, 'sm') : null, p.name);
    a.addEventListener('click', (e) => {
      e.preventDefault();
      history.replaceState(null, '', p.key ? `?product=${p.key}` : location.pathname);
      tabs.querySelectorAll('a').forEach((x) => x.setAttribute('aria-selected', String(x === a)));
      onPick(p.key || null);
    });
    tabs.append(a);
  }
  return tabs;
}

// One line per platform whose directory read isn't fresh: not connected, or could not read (showing the last good read).
export function readNotices(products, runs, current) {
  return products.filter((p) => p.data_scope === 'directory' && (!current || p.key === current)).map((p) => {
    const s = readState(runs.find((r) => r.product_key === p.key));
    if (s.kind === 'ok') return null;
    return h('div', { class: `notice ${s.kind === 'failed' ? 'warn' : 'note'}` }, h('strong', {}, `${p.name}: `), s.text);
  }).filter(Boolean);
}
