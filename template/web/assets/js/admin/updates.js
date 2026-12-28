import { h, icon } from '/kit/js/index.js';
import { adminPage, apiFetch, may, when } from '../frame.js';
import { recordDrawer } from '../form.js';
let redraw = async () => {};
function edit(me, u) {
  recordDrawer({
    title: u ? 'Edit update' : 'New update', from: 'Updates', saveLabel: u ? 'Save changes' : 'Add update', done: () => redraw(),
    fields: [{ key: 'title', label: 'Title', value: u?.title, max: 120 }, { key: 'body', label: 'Text', type: 'textarea', value: u?.body, max: 4000 }, { key: 'published', label: 'Show it on the site', type: 'check', value: u ? u.published : true }],
    save: (v) => apiFetch(u ? `/api/admin/updates/${u.id}` : '/api/admin/updates', { method: u ? 'PATCH' : 'POST', body: v }),
    remove: u && may(me, 'manager') ? { label: 'Delete', busy: 'Deleting…', question: 'Delete this update?', detail: 'It comes off the site and can’t be brought back.', run: () => apiFetch(`/api/admin/updates/${u.id}`, { method: 'DELETE' }) } : null,
  });
}
adminPage('updates', async (body, me, again) => {
  redraw = again;
  const { updates } = await apiFetch('/api/admin/updates');
  body.replaceChildren(updates.length ? h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Title'), h('th', {}, 'On the site'), h('th', {}, 'Added'))),
    h('tbody', {}, updates.map((u) => h('tr', {}, h('td', {}, h('button', { class: 'link', type: 'button', onclick: () => edit(me, u) }, u.title)), h('td', {}, h('span', { class: `chip ${u.published ? 'good' : ''}` }, u.published ? 'Published' : 'Not published')), h('td', {}, when(u.created_at)))))))
    : h('div', { class: 'panel empty' }, h('p', {}, 'No updates yet. The first one you add appears on the front page of your site.')));
}, { actions: (me) => [h('button', { class: 'btn primary', type: 'button', onclick: () => edit(me, null) }, icon('plus'), 'New update')] });
