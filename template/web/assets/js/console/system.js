import { h } from '/kit/js/index.js';
import { apiFetch, consolePage } from '../frame.js';
consolePage('system', async (body) => {
  const s = await apiFetch('/api/console/system');
  const waiting = s.outbox.find((x) => x.status === 'pending')?.n || 0, failed = s.outbox.find((x) => x.status === 'failed')?.n || 0;
  body.replaceChildren(h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Part', 'State', 'To set it up, in Render'].map((x) => h('th', {}, x)))),
    h('tbody', {}, s.parts.map((p) => h('tr', {}, h('td', {}, p.name), h('td', {}, h('span', { class: `chip ${p.on ? 'good' : ''}` }, p.on ? 'On' : 'Not set up')), h('td', { class: 'muted' }, p.on ? 'Nothing to do' : p.needs)))))),
    h('div', { class: 'panel' }, h('h2', {}, 'Right now'), h('p', {}, `Email: ${waiting} waiting, ${failed} failed.`), h('p', {}, `Tenant list: ${s.registry.tenants} loaded${s.registry.last_error ? `. The last refresh failed: ${s.registry.last_error}` : '.'}`), h('p', { class: 'muted' }, `Version: ${s.release ? s.release.slice(0, 7) : 'not a deployed one'}`)));
});
