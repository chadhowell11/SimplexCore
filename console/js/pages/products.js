// Platforms: what SimplexCore watches and how it reaches each one, the recent health checks, and the change log.
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { withBtn } from '../btn.js';
import { confirmDialog } from '../dialog.js';
import { openDrawer } from '../drawer.js';
import { ago, when, healthChip, readState } from '../format.js';
import { actionWords, detailWords } from '../audit-words.js';
import { loadLogos, platformLogo } from '../logos.js';
import { table } from '../parts.js';
import { viewToggle } from '../view-toggle.js';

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
  const dirty = () => health.value !== p.health_url || base.value !== p.base_url || enabled.checked !== p.enabled;
  const drawer = openDrawer({ title: `Edit ${p.name}`, from: 'Platforms', dirty });
  const close = () => drawer.close();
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
  drawer.body.append(form);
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

const reads = (p) => {
  const dir = readState(p.runs.find((r) => r.collector === (p.data_scope === 'activity_only' ? 'activity' : 'directory')));
  return p.data_scope === 'health_only' ? h('span', { class: 'muted' }, 'Health only (no data read)')
    : h('div', {}, p.data_scope === 'activity_only' ? h('div', { class: 'small muted' }, 'Activity counts only') : null, dir.text, h('div', { class: 'small muted' }, 'Read-only address: ', h('code', {}, p.reader_env), ' · setup: ', h('code', {}, `setup/${p.key}.sql`)));
};
const ident = (p, size, tag) => h('div', { class: 'ident' }, platformLogo(p.key, p.name, size), h('div', { class: 'ident-text' }, h(tag, { class: 'ident-name' }, p.name), h('div', { class: 'small muted' }, p.enabled ? 'Watched' : 'Not watched')));
const editBtn = (p) => h('button', { class: 'btn', type: 'button', 'aria-label': `Edit ${p.name}`, onclick: () => openEditor(p, () => render().catch((e) => showLoadError(body, e))) }, 'Edit');
const panel = ({ p, bars }) => h('article', { class: 'card' }, h('div', { class: 'card-top' }, ident(p, 'lg', 'h3'), h('div', { class: 'chips' }, healthChip(p.status?.state || 'unknown'))),
  h('div', {}, bars(), h('p', { class: 'small muted' }, 'The last hour of health checks. ', h('span', { class: 'mono' }, p.health_url))), reads(p), h('div', { class: 'card-foot' }, editBtn(p)));
const row = ({ p, bars }) => h('tr', {}, h('td', {}, ident(p, '', 'strong')), h('td', {}, healthChip(p.status?.state || 'unknown'), h('div', { class: 'small mono' }, p.health_url)),
  h('td', { class: 'bars-cell' }, bars()), h('td', {}, reads(p)), h('td', {}, editBtn(p)));

const LOG_FIRST = 15;
function changeLog(entries) {
  const line = (e) => h('tr', {}, h('td', {}, h('span', { title: when(e.at) }, ago(e.at))), h('td', {}, e.operator || 'SimplexCore'), h('td', {}, h('strong', {}, actionWords(e.action)), e.target ? h('div', { class: 'small muted' }, e.target) : null),
    h('td', { class: 'small' }, detailWords(e.detail).map((t) => h('div', {}, t))));
  const cols = ['When', 'Who', 'What', 'Detail'];
  if (!entries.length) return h('section', { class: 'panel' }, h('h2', {}, 'Change log'), h('p', { class: 'muted' }, 'No changes yet.'));
  const box = h('div', {}, table(cols, entries.slice(0, LOG_FIRST).map(line)));
  const more = entries.length > LOG_FIRST ? h('button', { class: 'btn', type: 'button', onclick: () => { box.replaceChildren(table(cols, entries.map(line))); more.remove(); } }, `Show all ${entries.length}`) : null;
  return h('section', { class: 'panel' }, h('h2', {}, 'Change log'), box, more ? h('div', { class: 'toolbar after' }, more) : null);
}

async function render() {
  const [{ products }, { entries }, alerts] = await Promise.all([apiFetch('/api/overview'), apiFetch('/api/audit'), apiFetch('/api/alerts'), loadLogos()]);
  const all = await Promise.all(products.map(async (p) => {
    const checks = await checkBars(p.key).catch(() => h('span', { class: 'muted small' }, "Couldn't load checks"));
    return { p, bars: () => checks };
  }));
  const out = h('div');
  const draw = (view) => out.replaceChildren(view === 'panels' ? h('div', { class: 'grid wide' }, all.map(panel)) : table(['Platform', 'Health', 'Last checks', 'Tenants, domains, activity', ''], all.map(row)));
  const toggle = viewToggle('products', 'panels', draw);
  draw(toggle.value);
  body.replaceChildren(h('div', { class: 'toolbar end-only' }, toggle.el), out, alertsPanel(alerts), changeLog(entries));
}

if (body) render().catch((e) => showLoadError(body, e));
