import { h, withBtn } from '/kit/js/index.js';
import { adminPage, apiFetch } from '../frame.js';
import { buildForm } from '../form.js';
adminPage('settings', async (body) => {
  const s = await apiFetch('/api/admin/settings');
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  const form = buildForm([{ key: 'name', label: 'Name', value: s.name, max: 120 }, { key: 'timezone', label: 'Time zone', value: s.timezone, list: zones }, { key: 'accent', label: 'Color', value: s.accent, max: 7, hint: 'Used on buttons, for example #0b6e77. Leave it empty for the standard one.' }, { key: 'reply_to', label: 'Reply address', type: 'email', value: s.reply_to, hint: 'Where answers go when someone replies to an email from you.' }]);
  const done = h('p', { class: 'notice good', role: 'status', hidden: true }, 'Saved.');
  const save = h('button', { class: 'btn primary', type: 'submit' }, 'Save changes');
  addEventListener('beforeunload', (e) => { if (form.dirty()) e.preventDefault(); });
  body.replaceChildren(h('form', { class: 'panel record', novalidate: true, oninput: () => { done.hidden = true; }, onsubmit: (e) => { e.preventDefault(); withBtn(save, 'Saving…', async () => { form.clear(); try { await apiFetch('/api/admin/settings', { method: 'PATCH', body: form.values() }); form.saved(); done.hidden = false; } catch (x) { form.show(x); } }); } }, form.rows, form.other, done, h('div', { class: 'record-foot' }, save)));
});
