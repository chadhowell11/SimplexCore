import { h } from '/kit/js/index.js';
import { apiFetch, consolePage, when } from '../frame.js';
const show = (v) => (v === null || v === undefined ? 'nothing' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const words = (d) => { const from = d.from || {}, to = d.to || {}; return [...new Set([...Object.keys(from), ...Object.keys(to)])].filter((k) => !['id', 'tenant_id', 'user_id', 'created_at'].includes(k)).map((k) => `${k}: ${k in from ? `${show(from[k])} → ` : ''}${show(to[k])}`).join('; ').slice(0, 300); };
consolePage('activity', async (body) => {
  const { entries } = await apiFetch('/api/console/activity');
  body.replaceChildren(entries.length ? h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['When', 'Who', 'Tenant', 'What', 'Change'].map((x) => h('th', {}, x)))),
    h('tbody', {}, entries.map((a) => h('tr', {}, h('td', {}, when(a.at)), h('td', {}, a.who || 'The system'), h('td', {}, a.tenant || 'None'), h('td', {}, `${a.action} (${a.table_name.split('.').pop()})`), h('td', { class: 'words' }, words(a.diff))))))) : h('div', { class: 'panel empty' }, 'Nothing has changed yet.'));
});
