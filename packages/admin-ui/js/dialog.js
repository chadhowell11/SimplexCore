// Branded dialogs on <dialog>. Native alert, confirm and prompt are banned (@simplexit/guards noNativeDialogs).
//   await alertDialog('Saved', 'Your changes are live.')
//   if (await confirmDialog('Remove domain?', 'Visitors to it will see nothing.', { confirm: 'Remove', danger: true })) …
//   const name = await promptDialog('Rename', 'New name', { value: 'Old', required: true })   // null when cancelled
import { h } from './dom.js';

let seq = 0;
function open(title, body, buttons, { onOpen, read } = {}) {
  return new Promise((resolve) => {
    const id = `kit-dlg-${++seq}`;
    let settled = false;
    const done = (v) => { if (settled) return; settled = true; dlg.close(); resolve(v); };
    const form = h('form', { method: 'dialog' },
      h('h2', { id }, title),
      body,
      h('div', { class: 'actions' }, buttons.map((b) => h('button', {
        class: `btn${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}`, type: b.submit ? 'submit' : 'button', value: b.submit ? 'ok' : null,
        onclick: b.submit ? null : () => done(b.value),
      }, b.label))));
    form.addEventListener('submit', (e) => { e.preventDefault(); const v = read ? read() : true; if (v !== undefined) done(v); });
    const dlg = h('dialog', { 'aria-labelledby': id, class: 'kit-dialog' }, form);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(read ? null : false); });
    dlg.addEventListener('close', () => { if (!settled) { settled = true; resolve(read ? null : false); } dlg.remove(); });
    document.body.append(dlg);
    dlg.showModal();
    if (onOpen) onOpen(dlg);
  });
}

const para = (m) => (m == null ? null : m instanceof Node ? m : h('p', {}, m));

export const alertDialog = (title, message, { ok = 'OK' } = {}) => open(title, para(message), [{ label: ok, primary: true, submit: true }]);

export const confirmDialog = (title, message, { confirm = 'Confirm', cancel = 'Cancel', danger = false } = {}) =>
  open(title, para(message), [{ label: cancel, value: false }, { label: confirm, primary: !danger, danger, submit: true }]);

export function promptDialog(title, label, { value = '', ok = 'Save', cancel = 'Cancel', required = false, type = 'text', hint = null } = {}) {
  const input = h('input', { type, value, required, autocomplete: 'off' });
  const err = h('p', { class: 'err', role: 'alert', hidden: true }, 'This is needed.');
  const body = h('label', { class: 'field' }, label, input, hint ? h('span', { class: 'hint' }, hint) : null, err);
  return open(title, body, [{ label: cancel, value: null }, { label: ok, primary: true, submit: true }], {
    onOpen: () => { input.focus(); input.select(); },
    read: () => { const v = input.value.trim(); if (required && !v) { err.hidden = false; input.focus(); return undefined; } return v; },
  });
}
