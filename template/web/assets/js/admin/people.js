import { alertDialog, h, icon, withBtn } from '/kit/js/index.js';
import { adminPage, apiFetch } from '../frame.js';
import { recordDrawer } from '../form.js';
let redraw = async () => {};
const HINT = 'Staff do the day-to-day work. Managers also look after people, the web address and settings. Owners can do everything.';
const roles = (me) => [{ value: 'staff', label: 'Staff' }, { value: 'manager', label: 'Manager' }, ...(me.role === 'owner' ? [{ value: 'owner', label: 'Owner' }] : [])];
function add(me) {
  recordDrawer({
    title: 'Add a person', from: 'People', saveLabel: 'Add and send invite', done: () => redraw(),
    fields: [{ key: 'name', label: 'Name', max: 80 }, { key: 'email', label: 'Email', type: 'email' }, { key: 'role', label: 'Role', type: 'select', value: 'staff', options: roles(me), hint: HINT }],
    save: async (v) => { const r = await apiFetch('/api/admin/people', { method: 'POST', body: v }); if (!r.emailed) await alertDialog('Added, but not emailed', "They have access, but the invite couldn't be sent. Open their name and choose Send invite again."); },
  });
}
function edit(me, p) {
  const resend = h('button', { class: 'btn', type: 'button', onclick: (e) => withBtn(e.currentTarget, 'Sending…', async () => { try { await apiFetch(`/api/admin/people/${p.id}/invite`, { method: 'POST' }); await alertDialog('On its way', `A new invite is going to ${p.email}.`); } catch (x) { await alertDialog("The invite wasn't sent", x.message); } }) }, 'Send invite again');
  recordDrawer({
    title: p.name || p.email, from: 'People', done: () => redraw(), extra: [h('p', { class: 'muted' }, p.email), resend],
    fields: [{ key: 'role', label: 'Role', type: 'select', value: p.role, options: roles(me), hint: HINT }],
    save: (v) => apiFetch(`/api/admin/people/${p.id}`, { method: 'PATCH', body: v }),
    remove: { label: 'Remove', busy: 'Removing…', question: `Remove ${p.name || p.email}?`, detail: "They won't be able to sign in here any more.", run: () => apiFetch(`/api/admin/people/${p.id}`, { method: 'DELETE' }) },
  });
}
adminPage('people', async (body, me, again) => {
  redraw = again;
  const { people, email_ready: ready } = await apiFetch('/api/admin/people');
  const canEdit = (p) => p.role !== 'owner' || me.role === 'owner';
  body.replaceChildren(...[ready ? null : h('p', { class: 'notice warn' }, "Email isn't set up on this platform yet, so invites wait until it is."),
    h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Email'), h('th', {}, 'Role'))),
      h('tbody', {}, people.map((p) => h('tr', {}, h('td', {}, canEdit(p) ? h('button', { class: 'link', type: 'button', onclick: () => edit(me, p) }, p.name || p.email) : (p.name || p.email)), h('td', {}, p.email), h('td', {}, p.role.slice(0, 1).toUpperCase() + p.role.slice(1)))))))].filter(Boolean));
}, { actions: (me) => [h('button', { class: 'btn primary', type: 'button', onclick: () => add(me) }, icon('plus'), 'Add a person')] });
