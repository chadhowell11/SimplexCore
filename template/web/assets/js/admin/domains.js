import { alertDialog, confirmDialog, h, icon, promptDialog, withBtn } from '/kit/js/index.js';
import { adminPage, apiFetch } from '../frame.js';
const TONE = { active: 'good', degraded: 'bad', failed: 'bad', pending_dns: 'warn', pending_tls: 'warn' };
let redraw = async () => {};
const act = (btn, busy, path, method, body) => withBtn(btn, busy, async () => { try { await apiFetch(path, { method, body }); await redraw(); } catch (e) { await alertDialog("That didn't work", e.message); } });
async function add(btn) {
  const host = await promptDialog('Add your domain', 'Domain', { required: true, ok: 'Add', hint: 'For example www.example.com. You keep it where you bought it.' });
  if (host) await act(btn, 'Adding…', '/api/admin/domains', 'POST', { host });
}
const card = (d) => h('section', { class: 'panel' },
  h('div', { class: 'line' }, h('h2', {}, d.host), h('span', { class: `chip ${TONE[d.status]}` }, d.words), d.is_primary ? h('span', { class: 'chip' }, 'Main address') : null),
  d.records.length ? [h('p', {}, 'Add these records where you bought the domain. It can take a few hours to be noticed; we keep checking.'), h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Type'), h('th', {}, 'Name'), h('th', {}, 'Value'), h('th', {}, 'Why'))), h('tbody', {}, d.records.map((r) => h('tr', {}, h('td', {}, r.type), h('td', {}, h('code', {}, r.name)), h('td', {}, h('code', {}, r.value)), h('td', {}, r.purpose, r.note ? h('div', { class: 'muted' }, r.note) : null))))))] : null,
  d.last_check_error && d.status !== 'active' ? h('p', { class: 'muted' }, `Last check: ${d.last_check_error}`) : null,
  h('div', { class: 'record-foot' }, d.status === 'active' && !d.is_primary ? h('button', { class: 'btn', type: 'button', onclick: (e) => act(e.currentTarget, 'Saving…', `/api/admin/domains/${d.id}/primary`, 'POST') }, 'Make it the main address') : null,
    h('button', { class: 'btn ghost', type: 'button', onclick: async (e) => { const b = e.currentTarget; if (await confirmDialog(`Remove ${d.host}?`, 'Visitors to it will no longer see your site.', { confirm: 'Remove', danger: true })) act(b, 'Removing…', `/api/admin/domains/${d.id}`, 'DELETE'); } }, 'Remove')));
adminPage('domains', async (body, _me, again) => {
  redraw = again;
  const { ready, instant, domains } = await apiFetch('/api/admin/domains');
  body.replaceChildren(...[h('div', { class: 'panel' }, h('h2', {}, 'Your address here'), h('p', {}, instant), h('p', { class: 'muted' }, 'This always works, with or without your own domain.')),
    ready ? null : h('p', { class: 'notice warn' }, "Adding your own domain isn't set up on this platform yet."), ...domains.map(card),
    ready ? h('div', { class: 'record-foot' }, h('button', { class: 'btn primary', type: 'button', onclick: (e) => add(e.currentTarget) }, icon('plus'), 'Add your domain'), domains.length ? h('button', { class: 'btn', type: 'button', onclick: (e) => act(e.currentTarget, 'Checking…', '/api/admin/domains/check', 'POST') }, 'Check now') : null) : null].filter(Boolean));
});
