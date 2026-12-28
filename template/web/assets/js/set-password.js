// The emailed link carries its token after the #, which a browser never sends to a server or a log. Opening the page uses
// nothing up; only the button does, so a mail scanner that follows links can't spend it.
import { createApi, h, withBtn } from '/kit/js/index.js';
const { apiFetch } = createApi({ product: window.__BRAND__.name });
const token = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
const err = h('p', { class: 'err', role: 'alert', hidden: true });
const password = h('input', { type: 'password', autocomplete: 'new-password', id: 'new-password' });
const go = h('button', { class: 'btn primary', type: 'submit' }, 'Save password');
const form = h('form', { class: 'panel', novalidate: true, onsubmit: (e) => { e.preventDefault(); withBtn(go, 'Saving…', async () => {
  err.hidden = true;
  try { await apiFetch('/api/auth/set-password', { method: 'POST', body: { token, password: password.value }, redirectOn401: false }); location.assign(location.hostname.startsWith('console.') ? '/' : '/admin'); await new Promise(() => {}); } catch (x) { err.textContent = x.message; err.hidden = false; }
}); } }, h('h1', {}, 'Choose a password'), h('label', { class: 'field' }, 'New password', password, h('span', { class: 'hint' }, 'At least 12 characters.')), err, go);
document.body.replaceChildren(h('main', { class: 'alone' }, token ? form : h('div', { class: 'panel' }, h('h1', {}, 'This link is not complete'), h('p', {}, 'Open the link from your email again, or ask for a new one.'), h('a', { class: 'btn', href: '/login' }, 'Go to sign in'))));
