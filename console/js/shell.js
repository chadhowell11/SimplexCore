// initPage(key): checks the sign-in, builds the sidebar and the page header from nav.js, and returns the main area.
import { NAV } from './nav.js';
import { h } from './dom.js';
import { icon } from './icons.js';
import { apiFetch } from './api.js';
import { withBtn } from './btn.js';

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
      h('button', { class: 'btn ghost', type: 'button', onclick: (e) => withBtn(e.currentTarget, 'Signing out…', async () => {
        await apiFetch('/api/auth/logout', { method: 'POST' }); location.assign('/login');
      }) }, icon('signout'), 'Sign out')));
  const main = h('main', { class: 'main', id: 'main' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, entry.label), h('p', {}, entry.desc)), h('div', { class: 'toolbar' }, actions)));
  const body = h('div', { class: 'stack' });
  main.append(body);
  const top = h('div', { class: 'topbar' },
    h('button', { class: 'btn ghost', type: 'button', 'aria-label': 'Open menu', onclick: () => side.classList.toggle('open') }, icon('menu')),
    h('strong', {}, 'SimplexCore'));
  document.body.replaceChildren(h('div', { class: 'layout' }, side, h('div', {}, top, main)));
  document.addEventListener('click', (e) => { if (side.classList.contains('open') && !side.contains(e.target) && !top.contains(e.target)) side.classList.remove('open'); });
  return { body, operator };
}

// A page whose load fails shows why, in the page, instead of a blank screen.
export function showLoadError(body, err) {
  body.replaceChildren(h('div', { class: 'notice bad', role: 'alert' }, h('strong', {}, "Couldn't load this page. "), err.message));
}
