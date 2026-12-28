// What every signed-in page starts with: adminPage('<key>', draw) or consolePage('<key>', draw). It builds the frame from
// the nav registry, then calls draw(body, me). A load that fails says why, on the page.
import { createApi, createShell, h, icon, withBtn } from '/kit/js/index.js';
import './icons.js';
import { GROUPS, NAV } from './nav.js';
import { CONSOLE_NAV } from './console-nav.js';
import { openAsk } from './ask.js';

export const { apiFetch } = createApi({ product: window.__BRAND__.name });
const RANK = { staff: 1, manager: 2, owner: 3 };
export const may = (me, least) => RANK[me.role] >= RANK[least || 'staff'];
const cap = (s) => s.slice(0, 1).toUpperCase() + s.slice(1);
const signOut = () => apiFetch('/api/auth/logout', { method: 'POST' });

async function start({ key, nav, groups, me, shown, footer, actions, draw }) {
  const shell = createShell({ nav, groups, brand: window.__BRAND__, themeKey: 'exampleco-theme', me: async () => shown, signOut, footer });
  const { body } = await shell.initPage(key, ...actions);
  const run = async () => { try { await draw(body, me, run); } catch (e) { shell.showLoadError(body, e); } };
  await run();
}
/** Before the frame exists: a person with no access here, or a server that can't be reached. */
function cannotOpen(e) {
  if (e.status === 401) return; // on the way to sign-in
  document.body.replaceChildren(h('main', { class: 'alone' }, h('div', { class: 'panel' }, h('h1', {}, "This page can't be opened"), h('p', {}, e.message),
    e.status === 403 ? h('button', { class: 'btn', type: 'button', onclick: (ev) => withBtn(ev.currentTarget, 'Signing out…', async () => { await signOut(); location.assign('/login'); }) }, 'Sign in as someone else') : null)));
}

export async function adminPage(key, draw, { actions = () => [] } = {}) {
  let me;
  try { me = await apiFetch('/api/admin/me'); } catch (e) { return cannotOpen(e); }
  const nav = NAV.filter((n) => (!n.feature || me.features[n.feature]) && may(me, n.roles));
  if (!nav.some((n) => n.key === key)) return cannotOpen({ message: 'This page is switched off, or your role does not include it.' });
  apiFetch('/api/admin/opened', { method: 'POST', body: { page: key }, redirectOn401: false }).catch(() => {});
  const ask = () => (may(me, 'manager') ? [h('button', { class: 'btn ghost ask-btn', type: 'button', onclick: () => openAsk(me) }, icon('ask'), `Ask ${me.platform}`)] : []);
  await start({ key, nav, groups: GROUPS, me, shown: { name: me.name || me.email, role: cap(me.role) }, footer: ask, actions: actions(me), draw });
}

export async function consolePage(key, draw, { actions = () => [] } = {}) {
  let me;
  try { me = await apiFetch('/api/console/me'); } catch (e) { return cannotOpen(e); }
  await start({ key, nav: CONSOLE_NAV.map((n) => (n.key === 'requests' && me.open_requests ? { ...n, label: `Requests (${me.open_requests})` } : n)), groups: [], me, shown: { name: me.email, role: me.role }, footer: () => [], actions: actions(me), draw });
}
export const when = (iso) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
