// List or panels (UI-UX-STANDARD §2.5): one switch, at the top right above the content, remembered per page on this
// device. The page gives its key and its first view and redraws from `value` when it changes.
import { h } from './dom.js';
import { icon } from './icons.js';

const VIEWS = [['panels', 'Panels'], ['list', 'List']];
/** @param {string} page @param {'panels'|'list'} first @param {(view: string) => void} onChange */
export function viewToggle(page, first, onChange) {
  const key = `sxc-view-${page}`;
  let value = first;
  try { const kept = localStorage.getItem(key); if (VIEWS.some(([v]) => v === kept)) value = kept; } catch { /* this page only */ }
  const buttons = VIEWS.map(([v, label]) => {
    const b = h('button', { type: 'button', 'data-view-as': v, 'aria-pressed': String(v === value) }, icon(v), label);
    b.addEventListener('click', () => {
      if (v === value) return;
      value = v;
      try { localStorage.setItem(key, v); } catch { /* this page only */ }
      buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      onChange(v);
    });
    return b;
  });
  return { el: h('div', { class: 'seg', role: 'group', 'aria-label': 'Show as' }, buttons), get value() { return value; } };
}
