// The account area at the foot of the sidebar (UI-UX-STANDARD §2.12): who is signed in, and one button that opens a
// list of everything about their account. The same file is in the console (console/js) and the Core Kit
// (packages/admin-ui/js); test/static/ui-standard.test.js holds the two equal.
//   accountMenu({ name, sub, items: [{ icon, label, value?, onclick, keepOpen?, separate? }] })
//     value: () => string    a setting's current value, shown at the right ("Dark")
//     keepOpen: true         the list stays open after a press (a switch, or work with its own busy state)
//     separate: true         a line above it (Sign out)
import { h } from './dom.js';
import { icon } from './icons.js';

/** One or two letters for the avatar: "Sam Example" is SE, "sam.example@x.y" is SE, "Sam" is S. */
export function accountLetters(name) {
  const words = String(name || '').split('@')[0].split(/[\s._-]+/).filter(Boolean);
  return ((words[0] || '?')[0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
}

export function accountMenu({ name, sub = '', items }) {
  const values = [];
  const buttons = items.map((it) => {
    const value = it.value ? h('span', { class: 'acct-value' }) : null;
    if (value) values.push(() => { value.textContent = it.value(); });
    return h('button', { class: `acct-item${it.separate ? ' separate' : ''}`, type: 'button', role: 'menuitem', tabindex: '-1', onclick: async (e) => {
      const button = e.currentTarget;
      // Closing first puts the focus on the account button, so a window opened from here gives it back there.
      if (!it.keepOpen) setOpen(false, true);
      await it.onclick(button);
      values.forEach((show) => show());
    } }, icon(it.icon), h('span', { class: 'acct-label' }, it.label), value);
  });
  const list = h('div', { class: 'acct-pop', id: 'account-menu', role: 'menu', 'aria-label': 'Account', hidden: true }, buttons);
  const button = h('button', { class: 'acct-btn', type: 'button', title: name, 'aria-label': `${name}: account menu`, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': 'account-menu' },
    h('span', { class: 'acct-avatar', 'aria-hidden': 'true' }, accountLetters(name)),
    h('span', { class: 'acct-who' }, h('b', {}, name), sub ? h('small', {}, sub) : null),
    icon('upDown', 'icon acct-chevron'));
  const el = h('div', { class: 'acct' }, list, button);

  function setOpen(open, focusButton = false) {
    list.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) values.forEach((show) => show());
    if (focusButton) button.focus();
  }
  button.addEventListener('click', () => { const open = list.hidden; setOpen(open); if (open) buttons[0].focus(); });
  el.addEventListener('keydown', (e) => {
    if (list.hidden) {
      if (e.target === button && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); setOpen(true); buttons[e.key === 'ArrowUp' ? buttons.length - 1 : 0].focus(); }
      return;
    }
    const at = buttons.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? buttons.length - 1 : at - 1, Home: 0, End: buttons.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); buttons[(to + buttons.length) % buttons.length].focus(); }
    // Only this list closes: the phone's menu drawer around it listens for Escape too.
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false, true); }
    else if (e.key === 'Tab') setOpen(false);
  });
  document.addEventListener('pointerdown', (e) => { if (!list.hidden && !el.contains(e.target)) setOpen(false); });
  return el;
}
