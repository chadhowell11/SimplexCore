// Platforms: what SimplexCore watches and how it reaches each one, the recent health checks, and the change log.
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { withBtn } from '../btn.js';
import { confirmDialog } from '../dialog.js';
import { icon } from '../icons.js';
import { ago, when, healthChip, readState } from '../format.js';

let body;
try { ({ body } = await initPage('products')); } catch { /* signing in */ }

async function checkBars(key) {
  const { checks } = await apiFetch(`/api/products/${key}/checks?hours=2`);
  const last = checks.slice(0, 60).reverse();
  return h('div', { class: 'bars', role: 'img', 'aria-label': `Last ${last.length} health checks: ${last.filter((c) => c.ok).length} passed` },
    last.map((c) => h('span', { class: c.ok ? 'ok' : 'fail', title: `${when(c.checked_at)}: ${c.ok ? 'passed' : c.error || 'failed'}` })));
}

function openEditor(p, onSaved) {
  const health = h('input', { type: 'url', value: p.health_url, required: true });
  const base = h('input', { type: 'url', value: p.base_url, required: true });
  const enabled = h('input', { type: 'checkbox' }); enabled.checked = p.enabled;
  const err = h('p', { class: 'err', role: 'alert', hidden: true });
  const save = h('button', { class: 'btn primary', type: 'submit' }, 'Save changes');
  const drawer = h('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Edit ${p.name}` });
  const close = () => drawer.remove();
  const form = h('form', { class: 'form' },
    h('label', { class: 'field' }, 'Health address', h('span', { class: 'hint' }, 'The URL Render checks. It must answer 200 with { "ok": true }.'), health),
    h('label', { class: 'field' }, 'Main address', base),
    h('label', { class: 'check' }, enabled, 'Watch this platform'),
    err, h('div', { class: 'toolbar' }, save, h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancel')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    withBtn(save, 'Saving…', async () => {
      if (p.enabled && !enabled.checked && !(await confirmDialog(`Stop watching ${p.name}?`, 'Its health checks and reads stop until you turn it back on. Nothing is deleted.', 'Stop watching'))) return;
      try {
        await apiFetch(`/api/products/${p.key}`, { method: 'PATCH', body: { health_url: health.value.trim(), base_url: base.value.trim(), enabled: enabled.checked } });
        close(); onSaved();
      } catch (x) { err.textContent = x.message; err.hidden = false; }
    });
  });
  drawer.append(h('div', { class: 'drawer-head' }, h('h2', {}, `Edit ${p.name}`), h('button', { class: 'btn ghost', type: 'button', 'aria-label': 'Close', onclick: close }, icon('close'))), form);
  drawer.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  document.body.append(drawer);
  health.focus();
}

const ALERT_STATE = { sent: ['good', 'Sent'], pending: ['note', 'Retrying'], failed: ['bad', 'Not sent'], not_configured: ['plain', 'Not set up'] };

let testResult = null; // { ok, text } of the last test alert, kept across the redraw that follows it

function alertsPanel(a) {
  const test = h('button', { class: 'btn', type: 'button', disabled: !a.configured }, 'Send a test alert');
  const msg = h('p', { class: testResult ? `small ${testResult.ok ? '' : 'err'}` : 'small', role: 'status', hidden: !testResult }, testResult ? testResult.text : '');
  test.addEventListener('click', () => withBtn(test, 'Sending…', async () => {
    try {
      const r = await apiFetch('/api/alerts/test', { method: 'POST' });
      testResult = { ok: true, text: `Sent to ${r.to.join(', ')}. Check that inbox (and its spam folder).` };
    } catch (x) { testResult = { ok: false, text: x.message }; }
    await render().catch((e) => showLoadError(body, e));
  }));
  const status = a.configured
    ? h('p', {}, 'Emails go to ', h('strong', {}, a.to.join(', ')), ` from ${a.from} when a platform goes down or comes back, and when a data read has failed for an hour.`)
    : h('div', { class: 'notice note' }, h('strong', {}, 'Alerts are not set up. '),
        'Add SXC_RESEND_KEY, SXC_ALERT_FROM and SXC_ALERT_TO on Render. Until then the console still shows everything; nobody is emailed.');
  return h('section', { class: 'panel' }, h('h2', {}, 'Alerts'), status, h('div', { class: 'toolbar' }, test), msg,
    a.alerts.length ? h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['When', 'Alert', 'Platform', 'Email'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, a.alerts.map((x) => {
        const [cls, label] = ALERT_STATE[x.state] || ['plain', x.state];
        return h('tr', {}, h('td', {}, ago(x.created_at)), h('td', {}, x.subject), h('td', {}, x.product_name || ''),
          h('td', {}, h('span', { class: `chip ${cls}` }, label), x.last_error && x.state !== 'sent' ? h('div', { class: 'small muted' }, x.last_error) : null));
      }))))
      : h('p', { class: 'muted' }, 'No alerts yet.'));
}

async function render() {
  const [{ products }, { entries }, alerts] = await Promise.all([apiFetch('/api/overview'), apiFetch('/api/audit'), apiFetch('/api/alerts')]);
  const rows = await Promise.all(products.map(async (p) => {
    const dir = readState(p.runs.find((r) => r.collector === (p.data_scope === 'activity_only' ? 'activity' : 'directory')));
    return h('tr', {},
      h('td', {}, h('strong', {}, p.name), h('div', { class: 'small muted' }, p.enabled ? 'Watched' : 'Not watched')),
      h('td', {}, healthChip(p.status?.state || 'unknown'), h('div', { class: 'small mono' }, p.health_url)),
      h('td', { class: 'bars-cell' }, await checkBars(p.key).catch(() => h('span', { class: 'muted small' }, "Couldn't load checks"))),
      h('td', {}, p.data_scope === 'health_only' ? h('span', { class: 'muted' }, 'Health only (no data read)')
        : h('div', {}, p.data_scope === 'activity_only' ? h('div', { class: 'small muted' }, 'Activity counts only') : null, dir.text, h('div', { class: 'small muted' }, 'Read-only address: ', h('code', {}, p.reader_env), ' · setup: ', h('code', {}, `setup/${p.key}.sql`)))),
      h('td', {}, h('button', { class: 'btn', type: 'button', onclick: () => openEditor(p, () => render().catch((e) => showLoadError(body, e))) }, 'Edit')));
  }));
  body.replaceChildren(
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Platform', 'Health', 'Last checks', 'Tenants, domains, activity', ''].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, rows))),
    alertsPanel(alerts),
    h('section', { class: 'panel' }, h('h2', {}, 'Change log'),
      entries.length ? h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['When', 'Who', 'What', 'Detail'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, entries.map((e) => h('tr', {}, h('td', {}, ago(e.at)), h('td', {}, e.operator || ''), h('td', {}, `${e.action}${e.target ? ` · ${e.target}` : ''}`),
          h('td', { class: 'mono small' }, Object.keys(e.detail || {}).length ? JSON.stringify(e.detail) : ''))))))
        : h('p', { class: 'muted' }, 'No changes yet.')));
}

if (body) render().catch((e) => showLoadError(body, e));
