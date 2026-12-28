import { h } from '/kit/js/index.js';
import { adminPage, apiFetch } from '../frame.js';
const tile = (n, label) => h('div', { class: 'panel tile' }, h('strong', {}, String(n)), h('span', { class: 'muted' }, label));
adminPage('home', async (body, me) => {
  const o = await apiFetch('/api/admin/overview');
  body.replaceChildren(...[
    o.status === 'setup' ? h('p', { class: 'notice warn' }, 'Your site is still being set up, so search engines are asked not to list it yet.') : null,
    h('div', { class: 'tiles' }, me.features.updates ? tile(o.published, o.published === 1 ? 'update on your site' : 'updates on your site') : null, me.features.updates ? tile(o.updates - o.published, 'not published') : null, tile(o.people, o.people === 1 ? 'person can sign in' : 'people can sign in')),
    h('div', { class: 'panel' }, h('h2', {}, 'Your site'), h('a', { href: o.address }, o.address))].filter(Boolean));
});
