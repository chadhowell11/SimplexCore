// tabs(): the one way a page splits into views (PLATFORM-STANDARD §9, UI-UX-STANDARD §2.5). WAI-ARIA tabs with a roving
// tabindex (Left/Right/Home/End), and the open tab kept in the URL (?tab=… by default; a sub-level uses another param),
// so a refresh, a shared link or Back returns to it. Two levels at most: a page's tabs, then one level of sub-tabs.
//   const t = tabs({ items: [{ key: 'queue', label: 'Queue' }, { key: 'history', label: 'History', icon: 'clock' }],
//                    onChange: (key) => draw(key), label: 'Orders views' });
//   page.append(t.el, panel); draw(t.value);
import { h } from './dom.js';
import { icon } from './icons.js';

let seq = 0;

/** Which tab a URL names, or the first. Pure. @param {string} search @param {string} param @param {{ key: string }[]} items */
export function tabFromUrl(search, param, items) {
  const v = new URLSearchParams(search).get(param);
  return items.some((i) => i.key === v) ? v : items[0].key;
}

export function tabs({ items, value, onChange = () => {}, label, param = 'tab', level = 1, url = true }) {
  if (!items || !items.length) throw new Error('tabs needs at least one item');
  if (level > 2) throw new Error('two levels of tabs at most');
  const id = `kit-tabs-${++seq}`;
  let current = value && items.some((i) => i.key === value) ? value : url ? tabFromUrl(location.search, param, items) : items[0].key;
  const buttons = items.map((it) => h('button', { type: 'button', role: 'tab', id: `${id}-${it.key}`, dataset: { tab: it.key } },
    it.icon ? icon(it.icon) : null, h('span', {}, it.label), it.count != null ? h('span', { class: 'tab-count' }, String(it.count)) : null));
  const bar = h('div', { class: `kit-tabs level-${level}`, role: 'tablist', 'aria-label': label || null }, buttons);
  const paint = () => { for (const b of buttons) { const on = b.dataset.tab === current; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; } };
  const remember = () => {
    if (!url) return;
    const u = new URL(location.href);
    if (current === items[0].key) u.searchParams.delete(param); else u.searchParams.set(param, current);
    history.replaceState(history.state, '', u);
  };
  const choose = (key, focus) => {
    const changed = key !== current;
    current = key; paint(); remember();
    if (focus) buttons.find((b) => b.dataset.tab === key)?.focus();
    if (changed) onChange(key);
  };
  for (const b of buttons) b.addEventListener('click', () => choose(b.dataset.tab, false));
  bar.addEventListener('keydown', (e) => {
    const i = buttons.findIndex((b) => b.dataset.tab === current);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: buttons.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    choose(buttons[(to + buttons.length) % buttons.length].dataset.tab, true);
  });
  paint();
  return {
    el: bar,
    get value() { return current; },
    set(key) { if (items.some((i) => i.key === key)) { current = key; paint(); remember(); } },
    count(key, n) {
      const b = buttons.find((x) => x.dataset.tab === key); if (!b) return;
      let c = b.querySelector('.tab-count');
      if (n == null) { c?.remove(); return; }
      if (!c) { c = h('span', { class: 'tab-count' }); b.append(c); }
      c.textContent = String(n);
    },
  };
}
