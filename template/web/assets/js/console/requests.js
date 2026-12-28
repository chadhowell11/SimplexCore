import { alertDialog, h, withBtn } from '/kit/js/index.js';
import { apiFetch, consolePage, when } from '../frame.js';
const KIND = { question: 'Question', request: 'Request', problem: "Something isn't working" }, STATUS = { sent: ['Needs an answer', 'warn'], answered: ['Answered', 'good'], closed: ['Closed', ''] };
consolePage('requests', async (body, _me, again) => {
  const { requests } = await apiFetch('/api/console/requests');
  const set = (btn, r, status) => withBtn(btn, 'Saving…', async () => { try { await apiFetch(`/api/console/requests/${r.id}`, { method: 'PATCH', body: { status } }); await again(); } catch (e) { await alertDialog("That wasn't saved", e.message); } });
  body.replaceChildren(...(requests.length ? requests.map((r) => h('article', { class: 'panel' },
    h('div', { class: 'line' }, h('h2', {}, `${r.tenant}: ${KIND[r.kind]}`), h('span', { class: `chip ${STATUS[r.status][1]}` }, STATUS[r.status][0]), r.email === 'sent' ? null : h('span', { class: 'chip warn' }, r.email === 'pending' ? 'Email waiting' : 'Not emailed')),
    h('p', { class: 'words' }, r.message), h('p', { class: 'muted' }, `${r.asker_name} (${r.asker_role}), ${when(r.created_at)}${r.page ? `, from ${r.page}` : ''}`),
    h('div', { class: 'record-foot' }, h('a', { class: 'btn', href: `mailto:${encodeURIComponent(r.reply_to)}` }, 'Reply by email'), r.status === 'sent' ? [h('button', { class: 'btn', type: 'button', onclick: (e) => set(e.currentTarget, r, 'answered') }, 'Mark answered'), h('button', { class: 'btn ghost', type: 'button', onclick: (e) => set(e.currentTarget, r, 'closed') }, 'Close')] : h('button', { class: 'btn ghost', type: 'button', onclick: (e) => set(e.currentTarget, r, 'sent') }, 'Open again')))) : [h('div', { class: 'panel empty' }, 'Nobody has asked anything yet.')]));
});
