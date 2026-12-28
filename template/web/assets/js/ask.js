// Ask <platform> (UI-UX-STANDARD §2.13): always in the menu for managers and owners. It opens on an empty new message;
// what was sent before is on its own tab, which has no Send button.
import { alertDialog, h, tabs, withBtn } from '/kit/js/index.js';
import { openDrawer } from './drawer.js';
import { buildForm } from './form.js';
import { apiFetch, when } from './frame.js';

const STATUS = { sent: ['Sent', 'warn'], answered: ['Answered', 'good'], closed: ['Closed', ''] };

export function openAsk(me) {
  const form = buildForm([
    { key: 'kind', label: 'What is it?', type: 'select', value: 'question', options: [{ value: 'question', label: 'Question' }, { value: 'request', label: 'Request' }, { value: 'problem', label: "Something isn't working" }] },
    { key: 'message', label: 'Message', type: 'textarea', value: '', max: 4000 },
    { key: 'reply_to', label: 'Reply to', type: 'email', value: me.email },
  ]);
  const d = openDrawer({ title: `Ask ${me.platform}`, from: document.querySelector('h1').textContent, dirty: form.dirty });
  const send = h('button', { class: 'btn primary', type: 'submit' }, 'Send');
  const write = h('form', { class: 'record', novalidate: true, onsubmit: (e) => { e.preventDefault(); withBtn(send, 'Sending…', async () => {
    form.clear();
    try { await apiFetch('/api/admin/ask', { method: 'POST', body: { ...form.values(), page: location.pathname } }); } catch (err) { form.show(err); return; }
    d.close();
    await alertDialog('Sent', `The ${me.platform} team will reply by email.`);
  }); } }, h('p', { class: 'muted' }, `This goes to the ${me.platform} team. It is never published.`), form.rows, form.other, h('div', { class: 'record-foot' }, send));
  const panel = h('div', {}, write);
  async function history() {
    panel.replaceChildren(h('p', { class: 'muted' }, 'Reading your messages…'));
    try {
      const { requests } = await apiFetch('/api/admin/ask');
      panel.replaceChildren(requests.length ? h('ul', { class: 'plain' }, requests.map((r) => h('li', { class: 'panel' }, h('div', { class: 'line' }, h('span', { class: `chip ${STATUS[r.status][1]}` }, STATUS[r.status][0]), h('span', { class: 'muted' }, `${r.asker_name}, ${when(r.created_at)}`)), h('p', { class: 'words' }, r.message)))) : h('p', { class: 'empty' }, 'Nothing sent yet.'));
    } catch (e) { panel.replaceChildren(h('p', { class: 'notice bad', role: 'alert' }, `Your messages couldn't be read. ${e.message}`)); }
  }
  const t = tabs({ items: [{ key: 'new', label: 'New message' }, { key: 'history', label: 'History' }], label: 'Ask', url: false, onChange: (k) => (k === 'new' ? panel.replaceChildren(write) : history()) });
  d.body.append(t.el, panel);
}
