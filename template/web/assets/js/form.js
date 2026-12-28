// One form in a drawer. Save shows the click landed, a refusal shows the server's words beside the field it names, and
// leaving with unsaved edits asks first.
//   recordDrawer({ title, from: 'Updates', fields: [{ key, label, type?, value, hint?, options? }], save: async (values) => …, remove? })
import { h, withBtn, confirmDialog } from '/kit/js/index.js';
import { openDrawer } from './drawer.js';

export function buildForm(fields) {
  const inputs = {}, errors = {};
  const rows = fields.map((f) => {
    const id = `f-${f.key}`;
    let el;
    if (f.type === 'textarea') { el = h('textarea', { id, rows: 6, maxlength: f.max }); el.value = f.value || ''; }
    else if (f.type === 'select') { el = h('select', { id }, f.options.map((o) => h('option', { value: o.value, selected: o.value === f.value }, o.label))); }
    else if (f.type === 'check') { el = h('input', { id, type: 'checkbox', checked: f.value }); }
    else { el = h('input', { id, type: f.type || 'text', autocomplete: 'off', maxlength: f.max, list: f.list ? `${id}-list` : null }); el.value = f.value ?? ''; }
    inputs[f.key] = el;
    errors[f.key] = h('p', { class: 'err', role: 'alert', hidden: true });
    const extra = [f.list ? h('datalist', { id: `${id}-list` }, f.list.map((v) => h('option', { value: v }))) : null, f.hint ? h('span', { class: 'hint' }, f.hint) : null, errors[f.key]];
    return f.type === 'check' ? h('div', { class: 'field-check' }, h('label', { for: id }, el, f.label), extra) : h('label', { class: 'field' }, f.label, el, extra);
  });
  const values = () => Object.fromEntries(fields.map((f) => [f.key, f.type === 'check' ? inputs[f.key].checked : inputs[f.key].value]));
  let start = JSON.stringify(values());
  const other = h('p', { class: 'err', role: 'alert', hidden: true });
  return {
    rows, other, values, inputs,
    dirty: () => JSON.stringify(values()) !== start,
    saved: () => { start = JSON.stringify(values()); },
    clear: () => { for (const e of [...Object.values(errors), other]) e.hidden = true; },
    show: (e) => { const at = (e.body && errors[e.body.field]) || other; at.textContent = e.message; at.hidden = false; if (e.body && inputs[e.body.field]) inputs[e.body.field].focus(); },
  };
}

export function recordDrawer({ title, from, fields, save, saveLabel = 'Save changes', remove, extra = [], done }) {
  const form = buildForm(fields);
  const d = openDrawer({ title, from, dirty: form.dirty });
  const run = (btn, label, work) => withBtn(btn, label, async () => {
    form.clear();
    try { await work(); } catch (e) { form.show(e); return; }
    d.close();
    if (done) await done();
  });
  const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, saveLabel);
  d.body.append(h('form', { class: 'record', novalidate: true, onsubmit: (e) => { e.preventDefault(); run(saveBtn, 'Saving…', () => save(form.values())); } },
    form.rows, extra, form.other, h('div', { class: 'record-foot' }, saveBtn,
      remove ? h('button', { class: 'btn danger', type: 'button', onclick: async (e) => { const b = e.currentTarget; if (await confirmDialog(remove.question, remove.detail, { confirm: remove.label, danger: true })) run(b, remove.busy, remove.run); } }, remove.label) : null)));
  return d;
}
