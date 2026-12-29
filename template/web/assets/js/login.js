import { createApi, h, withBtn } from '/kit/js/index.js';
const { apiFetch } = createApi({ product: window.__BRAND__.name });
const home = document.title && window.__BRAND__ && location.hostname.startsWith('console.') ? '/' : '/admin';
// Only a path on this site: never another site's address.
const next = new URLSearchParams(location.search).get('redirect') || '';
const to = /^\/(?![/\\])/.test(next) ? next : home;
const err = h('p', { class: 'err', role: 'alert', hidden: true }), note = h('p', { class: 'notice good', role: 'status', hidden: true });
const email = h('input', { type: 'email', name: 'email', autocomplete: 'username', required: true }), password = h('input', { type: 'password', name: 'password', autocomplete: 'current-password' });
const go = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
const say = (e) => { err.textContent = e.message; err.hidden = false; };
const post = (path, body) => apiFetch(path, { method: 'POST', body, redirectOn401: false });
const form = h('form', { class: 'panel', novalidate: true, onsubmit: (e) => { e.preventDefault(); withBtn(go, 'Signing in…', async () => { err.hidden = note.hidden = true; try { await post('/api/auth/login', { email: email.value, password: password.value }); location.assign(to); await new Promise(() => {}); } catch (x) { say(x); } }); } },
  h('h1', {}, `Sign in to ${window.__BRAND__.name}`), h('label', { class: 'field' }, 'Email', email), h('label', { class: 'field' }, 'Password', password), err, note, go,
  h('button', { class: 'btn ghost', type: 'button', onclick: (e) => withBtn(e.currentTarget, 'Sending…', async () => { err.hidden = note.hidden = true; try { await post('/api/auth/forgot', { email: email.value }); note.textContent = 'If that address can sign in here, an email with a link is on its way.'; note.hidden = false; } catch (x) { say(x); } }) }, 'Forgot your password?'));
document.body.replaceChildren(h('main', { class: 'alone' }, form));
email.focus();
