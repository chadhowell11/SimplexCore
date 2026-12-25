// The admin frame (PLATFORM-STANDARD §9, UI-UX-STANDARD §2): a sidebar and a page header built from the nav registry,
// the theme toggle (dark by default, remembered), and on phones a top bar with the menu as a drawer beneath it. A page
// calls initPage('<key>', ...actions) and draws into the returned body; it never builds its own h1.
//   const shell = createShell({ nav: NAV, brand: { name: window.__BRAND__.name, mark: 'C' }, me: () => apiFetch('/api/me'),
//                               signOut: () => apiFetch('/api/auth/logout', { method: 'POST' }), themeKey: 'restful-theme' });
//   const { body } = await shell.initPage('orders', newButton);
import { h } from './dom.js';
import { icon } from './icons.js';
import { withBtn } from './busy.js';
import { accountMenu } from './account-menu.js';

export function applyTheme(themeKey) {
  let t = 'dark';
  try { t = localStorage.getItem(themeKey) === 'light' ? 'light' : 'dark'; } catch { /* private mode: dark */ }
  document.documentElement.dataset.theme = t;
}

/**
 * @param {{ nav: { key: string, href: string, label: string, icon: string, desc: string, group?: string, guide?: string }[],
 *   groups?: { key: string, label: string }[], brand: { name: string, mark?: string }, themeKey: string,
 *   me?: () => Promise<{ name?: string, email?: string, role?: string } | null>, signOut?: () => Promise<unknown>, loginPath?: string,
 *   helpHref?: (entry: any) => string | null, footer?: () => Node[],
 *   accountItems?: { icon: string, label: string, onclick: (btn: HTMLElement) => unknown, value?: () => string, keepOpen?: boolean, separate?: boolean }[] }} o
 */
export function createShell({ nav, groups = [], brand, themeKey, me = async () => null, signOut = null, loginPath = '/login', helpHref = null, footer = () => [], accountItems = [] }) {
  applyTheme(themeKey);
  const mark = () => h('span', { class: 'mark', 'aria-hidden': 'true' }, brand.mark || brand.name.slice(0, 1));

  function links(current) {
    const link = (n) => h('a', { href: n.href, 'aria-current': n.key === current ? 'page' : null }, icon(n.icon), h('span', {}, n.label));
    if (!groups.length) return nav.map(link);
    return groups.map((g) => {
      const items = nav.filter((n) => n.group === g.key);
      return items.length ? h('div', { class: 'nav-group' }, h('div', { class: 'nav-group-label' }, g.label), items.map(link)) : null;
    }).concat(nav.filter((n) => !n.group).map(link));
  }

  async function initPage(key, ...actions) {
    const entry = nav.find((n) => n.key === key);
    if (!entry) throw new Error(`initPage: "${key}" is not in the nav registry`);
    const user = await me();
    document.title = `${entry.label} · ${brand.name}`;
    const side = h('nav', { class: 'kit-side', id: 'kit-nav', 'aria-label': brand.name },
      h('div', { class: 'kit-brand' }, mark(), brand.name),
      h('div', { class: 'kit-nav' }, links(key)),
      h('div', { class: 'kit-side-foot' },
        footer(),
        accountMenu({ name: (user && (user.name || user.email)) || 'Account', sub: (user && (user.role || (user.name && user.email))) || '', items: [
          ...accountItems,
          { icon: 'theme', label: 'Theme', keepOpen: true, value: () => (document.documentElement.dataset.theme === 'dark' ? 'Dark' : 'Light'), onclick: () => {
            const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
            try { localStorage.setItem(themeKey, next); } catch { /* not remembered */ }
            applyTheme(themeKey);
            document.documentElement.dataset.theme = next;
          } },
          ...(signOut ? [{ icon: 'signout', label: 'Sign out', separate: true, keepOpen: true, onclick: (btn) => withBtn(btn, 'Signing out…', async () => { await signOut(); location.assign(loginPath); }) }] : []),
        ] })));
    const help = helpHref ? helpHref(entry) : null;
    const head = h('div', { class: 'kit-page-head' },
      h('div', {}, h('h1', {}, entry.label), h('p', {}, entry.desc)),
      h('div', { class: 'kit-actions' }, actions, help ? h('a', { class: 'btn ghost', href: help, 'aria-label': `Help: ${entry.label}` }, icon('help'), 'Help') : null));
    const body = h('div', { class: 'kit-stack' });
    const main = h('main', { class: 'kit-main', id: 'main' }, head, body);

    const menuBtn = h('button', { class: 'btn ghost kit-menu-btn', type: 'button', 'aria-label': 'Open menu', 'aria-expanded': 'false', 'aria-controls': 'kit-nav' }, icon('menu'));
    const scrim = h('div', { class: 'kit-scrim', hidden: true });
    const setOpen = (open) => {
      side.classList.toggle('open', open);
      scrim.hidden = !open;
      menuBtn.setAttribute('aria-expanded', String(open));
      menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      menuBtn.replaceChildren(icon(open ? 'close' : 'menu'));
    };
    menuBtn.addEventListener('click', () => setOpen(!side.classList.contains('open')));
    scrim.addEventListener('click', () => setOpen(false));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && side.classList.contains('open')) { setOpen(false); menuBtn.focus(); } });
    const top = h('div', { class: 'kit-topbar' }, h('span', { class: 'kit-brand-mini' }, mark(), brand.name), menuBtn);
    document.body.replaceChildren(h('div', { class: 'kit-layout' }, side, scrim, h('div', { class: 'kit-content' }, top, main)));
    return { body, user, entry };
  }

  /** A page whose load fails shows why, in the page: failure is never an empty page. */
  function showLoadError(body, err) {
    body.replaceChildren(h('div', { class: 'notice bad', role: 'alert' }, h('strong', {}, "Couldn't load this page. "), err && err.message ? err.message : String(err)));
  }
  return { initPage, showLoadError };
}
