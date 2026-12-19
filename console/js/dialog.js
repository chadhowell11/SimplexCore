// Branded dialogs. Native alert, confirm and prompt are banned (test/static/no-native-dialogs.test.js).
import { h } from './dom.js';
function open(title, message, buttons) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { 'aria-labelledby': 'dlg-title' },
      h('h2', { id: 'dlg-title' }, title),
      h('p', {}, message),
      h('div', { class: 'actions' }, buttons.map((b) => h('button', { class: `btn ${b.primary ? 'primary' : ''}`, type: 'button', onclick: () => { dlg.close(); resolve(b.value); } }, b.label))));
    dlg.addEventListener('cancel', () => resolve(false));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  });
}
export const alertDialog = (title, message) => open(title, message, [{ label: 'OK', value: true, primary: true }]);
export const confirmDialog = (title, message, confirmLabel = 'Confirm') =>
  open(title, message, [{ label: 'Cancel', value: false }, { label: confirmLabel, value: true, primary: true }]);
