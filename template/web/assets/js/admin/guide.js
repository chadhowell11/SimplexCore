import { h } from '/kit/js/index.js';
import { adminPage, apiFetch } from '../frame.js';
const block = (b) => (b.type === 'h' ? h('h3', {}, b.text) : b.type === 'p' ? h('p', {}, b.text) : h(b.type, {}, b.items.map((i) => h('li', {}, i))));
adminPage('guide', async (body) => {
  const { articles } = await apiFetch('/api/admin/guide');
  body.replaceChildren(h('nav', { class: 'panel', 'aria-label': 'Articles' }, h('ul', { class: 'links' }, articles.map((a) => h('li', {}, h('a', { href: `#${a.key}` }, a.title))))), ...articles.map((a) => h('article', { class: 'panel', id: a.key }, h('h2', {}, a.title), a.blocks.map(block))));
});
