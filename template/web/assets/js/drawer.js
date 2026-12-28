// The one side drawer. On a desk it has a close button; on a phone it opens under the top bar with a Back button that
// names the page it returns to (UI-UX-STANDARD §2.8). Esc and the scrim close it, focus goes back where it was, and a
// form with unsaved edits asks first (§4.4).
import { h } from '/kit/js/index.js';
import { icon } from '/kit/js/index.js';
import { confirmDialog } from '/kit/js/index.js';

/** @param {{ title: string, from: string, dirty?: () => boolean, onClose?: () => void }} o */
export function openDrawer({ title, from, dirty = () => false, onClose }) {
  const back = document.activeElement;
  const body = h('div', { class: 'drawer-body' });
  const scrim = h('div', { class: 'scrim drawer-scrim' });
  let asking = false;
  const close = () => { scrim.remove(); el.remove(); document.removeEventListener('keydown', onKey); document.body.classList.remove('drawer-open'); if (back && back.isConnected) back.focus(); if (onClose) onClose(); };
  const leave = async () => {
    if (asking) return;
    if (dirty()) { asking = true; const go = await confirmDialog('Leave without saving?', 'Your changes here haven\'t been saved.', { confirm: 'Leave' }); asking = false; if (!go) return; }
    close();
  };
  const onKey = (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') { e.preventDefault(); leave(); } // or the same key press would close the question it opens
    if (e.key !== 'Tab') return;
    const all = [...el.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled), select, textarea')].filter((x) => x.offsetParent !== null);
    if (!all.length) return;
    const out = !el.contains(document.activeElement);
    if (e.shiftKey && (out || document.activeElement === all[0])) { e.preventDefault(); all.at(-1).focus(); }
    else if (!e.shiftKey && (out || document.activeElement === all.at(-1))) { e.preventDefault(); all[0].focus(); }
  };
  const x = h('button', { class: 'btn ghost drawer-x', type: 'button', 'aria-label': 'Close', onclick: leave }, icon('close'));
  const phoneBack = h('button', { class: 'btn ghost drawer-back', type: 'button', onclick: leave }, icon('back'), from);
  const el = h('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, phoneBack, h('div', { class: 'drawer-head' }, h('h2', {}, title), x), body);
  scrim.addEventListener('click', leave);
  document.addEventListener('keydown', onKey);
  document.body.append(scrim, el);
  document.body.classList.add('drawer-open');
  (x.offsetParent ? x : phoneBack).focus();
  return { body, close };
}
