// initPage(key): checks the sign-in, builds the sidebar and the page header from nav.js, and returns the main area.
import { NAV } from './nav.js';
import { h } from './dom.js';
import { icon, brandTile } from './icons.js';
import { apiFetch } from './api.js';
import { withBtn } from './btn.js';
import { alertDialog, confirmDialog } from './dialog.js';

const THEME_KEY = 'sxc-theme';
export function applyTheme() { document.documentElement.dataset.theme = localStorage.getItem(THEME_KEY) || 'dark'; }
applyTheme();

const SIDE_KEY = 'sxc-side';
const FOLDED = 'side-folded';

// The frame (UI-UX-STANDARD §2.3, §2.4, §2.6), built from the page's nav entry:
// - the sidebar's head row: the mark, the name and what this is, with the fold button at its right;
// - the nav: each link is its icon and its name, the name in its own span so the folded rail can hide it and keep the
//   icon, with the name as the link's title (the tooltip and, in the rail, its accessible name);
// - the page header: a band on the panel surface with a border under it, the page's own nav icon in a tinted tile to
//   the left of the title, the one-line description under it, the page's actions on the right, and a slot along its
//   bottom edge for the page's tabs.
export async function initPage(key, ...actions) {
  const entry = NAV.find((n) => n.key === key);
  const { operator } = await apiFetch('/api/auth/me');
  document.title = `${entry.label} · SimplexCore`;
  const labelled = (ico, text, attrs) => h('button', { class: 'btn ghost', type: 'button', title: text, ...attrs }, icon(ico), h('span', { class: 'label' }, text));
  const fold = h('button', { class: 'side-fold', type: 'button', 'aria-controls': 'console-nav' });
  const brand = h('a', { class: 'brand', href: '/', title: 'SimplexCore' }, brandTile(),
    h('span', { class: 'brand-text' }, h('b', {}, 'SimplexCore'), h('small', {}, 'Operator console')));
  const who = operator.name || operator.email;
  const whoEl = h('span', { class: 'who' }, who);
  const side = h('nav', { class: 'side', 'aria-label': 'Console' },
    h('div', { class: 'side-head' }, brand, fold),
    h('div', { class: 'nav' }, NAV.map((n, i) => [n.group && n.group !== (NAV[i - 1] || {}).group ? h('p', { class: 'nav-group' }, h('span', { class: 'label' }, n.group)) : null,
      h('a', { href: n.href, title: n.label, 'aria-current': n.key === key ? 'page' : null }, icon(n.icon), h('span', { class: 'label' }, n.label))])),
    h('div', { class: 'side-foot' },
      whoEl,
      labelled('theme', 'Switch theme', { onclick: () => {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        localStorage.setItem(THEME_KEY, next); applyTheme();
      } }),
      labelled('key', 'Change password', { onclick: () => changePassword() }),
      labelled('shield', 'Sign-in settings', { onclick: () => signInSettings() }),
      labelled('signout', 'Sign out', { onclick: (e) => withBtn(e.currentTarget, 'Signing out…', async () => {
        await apiFetch('/api/auth/logout', { method: 'POST' }); location.assign('/login');
      }) })));
  // Fold to a rail of icons (§2.6): desktop only, remembered per browser; head.js applies it before the first paint.
  const showFold = (folded) => {
    const label = folded ? 'Expand the menu' : 'Collapse the menu';
    fold.replaceChildren(icon(folded ? 'sideUnfold' : 'sideFold'));
    fold.setAttribute('aria-label', label); fold.title = label;
    fold.setAttribute('aria-expanded', String(!folded));
    // In the rail the operator's name is hidden; it moves to the tooltip.
    if (folded) whoEl.title = who; else whoEl.removeAttribute('title');
  };
  showFold(document.documentElement.classList.contains(FOLDED));
  fold.addEventListener('click', () => {
    const folded = document.documentElement.classList.toggle(FOLDED);
    try { if (folded) localStorage.setItem(SIDE_KEY, 'folded'); else localStorage.removeItem(SIDE_KEY); } catch { /* this page only */ }
    showFold(folded);
  });

  const tabs = h('div', { class: 'page-tabs', hidden: true });
  const head = h('header', { class: 'page-head' },
    h('div', { class: 'page-head-row' },
      h('span', { class: 'page-icon' }, icon(entry.icon)),
      h('div', { class: 'page-title' }, h('h1', {}, entry.label), h('p', {}, entry.desc)),
      actions.length ? h('div', { class: 'page-actions' }, actions) : null),
    tabs);
  const body = h('div', { class: 'stack' });
  const main = h('main', { class: 'main', id: 'main' }, body);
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
    h('span', { class: 'brand-mini' }, brandTile(), 'SimplexCore'), menuBtn);
  document.body.replaceChildren(h('div', { class: 'layout' }, side, scrim, h('div', { class: 'app-col' }, top, head, main)));
  // setTabs(node): the page's tabs go along the bottom of the header band, on its border (§2.5).
  const setTabs = (node) => { tabs.replaceChildren(node); tabs.hidden = !node; head.classList.toggle('has-tabs', !!node); };
  return { body, operator, setTabs };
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

// Sign-in settings (D19): authenticator codes on or off for this operator, and remembered devices.
// Codes off needs the password and a current code; back on needs the password. Every change is audited.
function signInSettings() {
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  const showErr = (x) => { err.textContent = x ? x.message : ''; err.hidden = !x; };
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading…'));
  const dlg = h('dialog', { 'aria-labelledby': 'si-title' }, h('h2', { id: 'si-title' }, 'Sign-in settings'), body, err,
    h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Close')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();

  async function load() {
    showErr(null);
    let s;
    try { s = await apiFetch('/api/auth/security'); }
    catch (x) { body.replaceChildren(h('div', { class: 'notice bad', role: 'alert' }, h('strong', {}, "Couldn't load your settings. "), x.message)); return; }
    const off = s.codes === 'off';
    const pw = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true });
    const code = h('input', { type: 'text', name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxlength: '7', required: true });
    const go = h('button', { class: `btn ${off ? 'primary' : ''}`, type: 'submit' }, off ? 'Turn codes back on' : 'Turn codes off');
    const form = h('form', { class: 'form', novalidate: true },
      h('label', { class: 'field' }, 'Your password', pw),
      off ? null : h('label', { class: 'field' }, 'A current code from your authenticator', code),
      h('div', {}, go));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      showErr(null);
      withBtn(go, 'Saving…', async () => {
        try {
          await apiFetch('/api/auth/codes', { method: 'POST', body: { on: off, password: pw.value, ...(off ? {} : { code: code.value }) }, redirectOn401: false });
          await load();
        } catch (x) { showErr(x); }
      });
    });
    const forget = h('button', { class: 'btn', type: 'button', disabled: s.remembered_devices === 0 }, 'Forget all remembered devices');
    forget.addEventListener('click', async () => {
      if (!await confirmDialog('Forget remembered devices?', 'Every device, this one too, will ask for a code at its next sign-in. Anyone signed in now stays signed in.', 'Forget them')) return;
      withBtn(forget, 'Forgetting…', async () => {
        try { await apiFetch('/api/auth/devices/forget', { method: 'POST', body: {}, redirectOn401: false }); await load(); }
        catch (x) { showErr(x); }
      });
    });
    const n = s.remembered_devices;
    body.replaceChildren(
      h('section', {}, h('h3', { class: 'section-title' }, 'Authenticator codes'),
        h('p', {}, off
          ? h('span', {}, h('strong', {}, 'Off. '), 'Your password alone signs you in on any device.')
          : h('span', {}, h('strong', {}, 'On. '), 'A device that is not remembered asks for a code after your password.')),
        off ? h('p', { class: 'small muted' }, 'Your authenticator stays set up, so turning codes back on works straight away.')
          : h('p', { class: 'small muted' }, 'Turning codes off means anyone with your password can open the console. Remembering your own devices is usually enough.'),
        form),
      h('section', {}, h('h3', { class: 'section-title' }, 'Remembered devices'),
        h('p', {}, n === 0 ? 'No device is remembered.' : `${n} ${n === 1 ? 'device skips' : 'devices skip'} the code for 30 days from the sign-in that remembered ${n === 1 ? 'it' : 'them'}.`
          + (s.this_device_remembered ? ' This device is one of them.' : '')),
        h('p', { class: 'small muted' }, 'Tick "Remember this device" when you sign in. A remembered device stays signed in for up to 30 days, or until it goes 7 days unused. Changing your password forgets the others.'),
        forget));
    if (!off) pw.focus();
  }
  load();
}

// A page whose load fails shows why, in the page, instead of a blank screen.
export function showLoadError(body, err) {
  body.replaceChildren(h('div', { class: 'notice bad', role: 'alert' }, h('strong', {}, "Couldn't load this page. "), err.message));
}
