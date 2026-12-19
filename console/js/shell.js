// initPage(key): checks the sign-in, builds the sidebar and the page header from nav.js, and returns the main area.
import { NAV } from './nav.js';
import { h } from './dom.js';
import { icon } from './icons.js';
import { apiFetch } from './api.js';
import { withBtn } from './btn.js';
import { alertDialog } from './dialog.js';

const THEME_KEY = 'sxc-theme';
export function applyTheme() { document.documentElement.dataset.theme = localStorage.getItem(THEME_KEY) || 'dark'; }
applyTheme();

export async function initPage(key, ...actions) {
  const entry = NAV.find((n) => n.key === key);
  const { operator } = await apiFetch('/api/auth/me');
  document.title = `${entry.label} · SimplexCore`;
  const side = h('nav', { class: 'side', 'aria-label': 'Console' },
    h('div', { class: 'brand' }, h('span', { class: 'mark', 'aria-hidden': 'true' }, 'S'), 'SimplexCore'),
    h('div', { class: 'nav' }, NAV.map((n) => h('a', { href: n.href, 'aria-current': n.key === key ? 'page' : null }, icon(n.icon), n.label))),
    h('div', { class: 'side-foot' },
      h('span', { class: 'who' }, operator.name || operator.email),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        localStorage.setItem(THEME_KEY, next); applyTheme();
      } }, icon('theme'), 'Switch theme'),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => changePassword() }, icon('key'), 'Change password'),
      h('button', { class: 'btn ghost', type: 'button', onclick: (e) => withBtn(e.currentTarget, 'Signing out…', async () => {
        await apiFetch('/api/auth/logout', { method: 'POST' }); location.assign('/login');
      }) }, icon('signout'), 'Sign out')));
  const main = h('main', { class: 'main', id: 'main' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, entry.label), h('p', {}, entry.desc)), h('div', { class: 'toolbar' }, actions)));
  const body = h('div', { class: 'stack' });
  main.append(body);
  // Phones (UI-UX-STANDARD §2.7): mark and name on the left, the menu button on the right; it turns into a close
  // button while the drawer (under the bar) is open. The scrim, Esc and choosing a page close it.
  const menuBtn = h('button', { class: 'btn ghost menu-btn', type: 'button', 'aria-label': 'Open menu', 'aria-expanded': 'false', 'aria-controls': 'console-nav' }, icon('menu'));
  const scrim = h('div', { class: 'scrim', hidden: true });
  const setOpen = (open) => {
    side.classList.toggle('open', open);
    scrim.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    menuBtn.replaceChildren(icon(open ? 'close' : 'menu'));
  };
  side.id = 'console-nav';
  menuBtn.addEventListener('click', () => setOpen(!side.classList.contains('open')));
  scrim.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && side.classList.contains('open')) { setOpen(false); menuBtn.focus(); } });
  const top = h('div', { class: 'topbar' },
    h('span', { class: 'brand-mini' }, h('span', { class: 'mark', 'aria-hidden': 'true' }, 'S'), 'SimplexCore'), menuBtn);
  document.body.replaceChildren(h('div', { class: 'layout' }, side, scrim, h('div', {}, top, main)));
  return { body, operator };
}

// Change password: current, new, new again. Other devices are signed out; this one stays.
const MIN_PASSWORD = 12; // lib/auth/password.js; test/db/core.test.js holds the two equal
function changePassword() {
  const field = (label, name, hint) => h('label', { class: 'field' }, label,
    h('input', { type: 'password', name, required: true, autocomplete: name === 'current' ? 'current-password' : 'new-password', minlength: name === 'current' ? null : MIN_PASSWORD }),
    hint ? h('span', { class: 'hint' }, hint) : null);
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  const save = h('button', { class: 'btn primary', type: 'submit' }, 'Save password');
  const form = h('form', { class: 'form' },
    field('Current password', 'current'),
    field('New password', 'next', `At least ${MIN_PASSWORD} characters. A short phrase is easy to remember and hard to guess.`),
    field('New password again', 'again'),
    err,
    h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'), save));
  const dlg = h('dialog', { 'aria-labelledby': 'pw-title' }, h('h2', { id: 'pw-title' }, 'Change password'), form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form));
    err.hidden = true;
    if (v.next !== v.again) { err.textContent = "The two new passwords don't match."; err.hidden = false; return; }
    withBtn(save, 'Saving…', async () => {
      try {
        await apiFetch('/api/auth/password', { method: 'POST', body: { current: v.current, next: v.next }, redirectOn401: false });
        dlg.close();
        await alertDialog('Password changed', 'Use the new password next time you sign in. Any other device that was signed in has been signed out.');
      } catch (x) { err.textContent = x.message; err.hidden = false; }
    });
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// A page whose load fails shows why, in the page, instead of a blank screen.
export function showLoadError(body, err) {
  body.replaceChildren(h('div', { class: 'notice bad', role: 'alert' }, h('strong', {}, "Couldn't load this page. "), err.message));
}
