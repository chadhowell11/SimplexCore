// h(tag, attrs, ...children): build elements without innerHTML, so text from a platform is never parsed as HTML.
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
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
export const clear = (el) => { el.replaceChildren(); return el; };

// On a phone a table stacks into one card per row; each cell carries its column's name to show beside it.
function labelCells(table) {
  const names = [...table.querySelectorAll('thead th')].map((th) => th.textContent);
  for (const row of table.querySelectorAll('tbody tr:not(.group-row)')) { // a group's heading row belongs to no column
    [...row.children].forEach((td, i) => {
      if (!names[i]) return;
      td.setAttribute('data-label', names[i]);
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.append(...td.childNodes);
      td.append(cell);
    });
  }
}
