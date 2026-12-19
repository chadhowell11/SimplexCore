// h(tag, attrs, ...children): build elements without innerHTML, so text from a tenant or a platform is never parsed as
// HTML. `on<event>` attributes with a function become listeners; null, undefined and false attributes are left out.
// A <table> built with h() labels each cell with its column's name, so it can stack into one card per row on a phone.
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset' && typeof v === 'object') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  if (tag === 'table') labelCells(el);
  return el;
}

/** Empty an element and return it. */
export const clear = (el) => { el.replaceChildren(); return el; };

function labelCells(table) {
  const names = [...table.querySelectorAll('thead th')].map((th) => th.textContent);
  for (const row of table.querySelectorAll('tbody tr')) {
    [...row.children].forEach((td, i) => { if (names[i] && !td.hasAttribute('data-label')) td.setAttribute('data-label', names[i]); });
  }
}
