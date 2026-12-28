import { alertDialog, confirmDialog, h, icon, withBtn } from '/kit/js/index.js';
import { apiFetch, consolePage } from '../frame.js';
import { recordDrawer } from '../form.js';
let redraw = async () => {};
const TONE = { live: 'good', setup: 'warn', archived: '' };
const zones = () => (typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []);
function add() {
  recordDrawer({
    title: 'New tenant', from: 'Tenants', saveLabel: 'Create and invite the owner', done: () => redraw(),
    fields: [{ key: 'name', label: 'Name', max: 120 }, { key: 'slug', label: 'Short name', max: 40, hint: 'Their address here: small letters, numbers and dashes.' }, { key: 'timezone', label: 'Time zone', value: Intl.DateTimeFormat().resolvedOptions().timeZone, list: zones() }, { key: 'owner_name', label: "Owner's name", max: 80 }, { key: 'owner_email', label: "Owner's email", type: 'email' }],
    save: async (v) => { const r = await apiFetch('/api/console/tenants', { method: 'POST', body: v }); if (!r.emailed) await alertDialog('Created, but not emailed', "The invite couldn't be queued. The owner can use “Forgot your password?” on their sign-in page."); },
  });
}
/** A switch saves by itself. One that others need asks first, then changes them together. */
function toggle(t, f) {
  const box = h('input', { type: 'checkbox', id: `sw-${f.key}`, checked: t.features[f.key] });
  const set = async (cascade) => apiFetch(`/api/console/tenants/${t.id}/features`, { method: 'PATCH', body: { set: { [f.key]: box.checked }, cascade } });
  box.addEventListener('change', () => withBtn(null, '', async () => {
    box.disabled = true;
    try {
      try { await set(false); } catch (e) {
        if (!['FEATURE_REQUIRES', 'FEATURE_DEPENDENTS'].includes(e.code)) throw e;
        if (!(await confirmDialog('Change these together?', `${e.message} ${Object.values(e.body.details).flat().join(', ')}`, { confirm: 'Change them all' }))) { box.checked = !box.checked; return; }
        await set(true);
      }
      await redraw();
    } catch (e) { box.checked = !box.checked; await alertDialog("That switch wasn't changed", e.message); } finally { box.disabled = false; }
  }));
  return h('div', { class: 'field-check' }, h('label', { for: `sw-${f.key}` }, box, f.label));
}
function edit(t, all) {
  recordDrawer({
    title: t.name, from: 'Tenants', done: () => redraw(),
    fields: [{ key: 'name', label: 'Name', value: t.name, max: 120 }, { key: 'slug', label: 'Short name', value: t.slug, max: 40, hint: 'The old address keeps working for 90 days after a change.' },
      { key: 'status', label: 'Status', type: 'select', value: t.status, options: all.statuses.map((s) => ({ value: s, label: s.slice(0, 1).toUpperCase() + s.slice(1) })), hint: 'Live lets search engines list its own domain. Archived takes the site down and keeps everything.' }],
    extra: [h('h3', {}, 'Switches'), h('p', { class: 'muted' }, 'Each saves as you press it. Off hides a feature and keeps its records.'), all.features.map((f) => toggle(t, f))],
    save: (v) => apiFetch(`/api/console/tenants/${t.id}`, { method: 'PATCH', body: v }),
  });
}
consolePage('tenants', async (body, _me, again) => {
  redraw = again;
  const all = await apiFetch('/api/console/tenants');
  body.replaceChildren(all.tenants.length ? h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Name', 'Status', 'Address', 'People'].map((x) => h('th', {}, x)))),
    h('tbody', {}, all.tenants.map((t) => h('tr', {}, h('td', {}, h('button', { class: 'link', type: 'button', onclick: () => edit(t, all) }, t.name)), h('td', {}, h('span', { class: `chip ${TONE[t.status]}` }, t.status.slice(0, 1).toUpperCase() + t.status.slice(1))), h('td', {}, t.address ? h('a', { href: t.address }, t.address.replace(/^https?:\/\/|\/$/g, '')) : t.slug), h('td', {}, String(t.people)))))))
    : h('div', { class: 'panel empty' }, 'No tenants yet. Create the first with New tenant.'));
}, { actions: () => [h('button', { class: 'btn primary', type: 'button', onclick: add }, icon('plus'), 'New tenant')] });
