// Overview: what needs a person today, then one card per platform with its health, its directory and its activity.
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { withBtn } from '../btn.js';
import { ago, num, healthChip, levelChip, readState } from '../format.js';

const refresh = h('button', { class: 'btn', type: 'button' }, 'Refresh');
let body;
try { ({ body } = await initPage('overview', refresh)); } catch { /* not signed in: apiFetch is taking them to sign in */ }

async function render() {
  const d = await apiFetch('/api/overview');
  const attn = h('section', { class: 'panel', 'aria-labelledby': 'attn-h' }, h('h2', { id: 'attn-h' }, 'Needs attention'),
    d.attention.length
      ? h('ul', { class: 'attn' }, d.attention.map((a) => h('li', {}, levelChip(a.level), h('strong', {}, a.product), h('span', {}, a.text),
          h('span', { class: 'when muted small' }, a.since ? `since ${ago(a.since)}` : ''))))
      : h('p', { class: 'muted' }, 'Nothing needs you right now.'));
  const cards = h('div', { class: 'grid' }, d.products.map(productCard));
  body.replaceChildren(attn, cards, h('p', { class: 'muted small' }, `Updated ${ago(d.generated_at)}. Health is checked every minute; tenants, domains and activity every 15 minutes.`));
}

function productCard(p) {
  const s = p.status;
  const dir = p.runs.find((r) => r.collector === 'directory');
  const act = p.runs.find((r) => r.collector === 'activity');
  const up = p.uptime_24h;
  const kv = [
    ['Health', s ? h('span', {}, healthChip(s.state)) : healthChip('unknown'), true],
    ['Checks passed, 24 h', up && up.checks ? `${Math.round((100 * up.passed) / up.checks)}%` : '', false],
    ['Response time', s && s.last_latency_ms != null ? `${num(s.last_latency_ms)} ms` : '', false],
    ['Last check', s ? ago(s.last_checked_at) : 'not yet', true],
  ];
  if (p.data_scope === 'directory') {
    const ds = readState(dir);
    const as = readState(act);
    kv.push(['Tenants', ds.kind === 'not_configured' ? 'Not connected' : p.counts.tenants ? `${num(p.counts.tenants.tenants)}` : (ds.kind === 'ok' ? '0' : 'Unknown'), ds.kind !== 'ok']);
    kv.push(['Domains', ds.kind === 'not_configured' ? 'Not connected' : ds.kind === 'ok' || p.counts.domains ? num(p.counts.domains) : 'Unknown', ds.kind !== 'ok']);
    kv.push(['Signed in, 7 days', as.kind === 'not_configured' ? 'Not connected' : p.activity ? num(p.activity.active_7d) : 'Unknown', !p.activity]);
    kv.push(['Accounts', p.activity ? num(p.activity.users_total) : '', false]);
  } else if (p.data_scope === 'activity_only') {
    const as = readState(act);
    kv.push(['Active, 7 days', as.kind === 'not_configured' ? 'Not connected' : p.activity ? num(p.activity.active_7d) : 'Unknown', !p.activity]);
    kv.push(['Accounts', p.activity ? num(p.activity.users_total) : '', false]);
  }
  const notes = [];
  if (!p.enabled) notes.push(h('div', { class: 'notice' }, 'Not watched: switched off on the Platforms page.'));
  if (s && s.last_error && s.state !== 'up') notes.push(h('div', { class: `notice ${s.state === 'down' ? 'bad' : 'warn'}` }, `Last failure: ${s.last_error}`));
  if (p.data_scope === 'health_only') notes.push(h('p', { class: 'muted small' }, 'Health only. No tenant or user data is read from this platform.'));
  else if (p.data_scope === 'activity_only') {
    const as = readState(act);
    notes.push(h('p', { class: 'muted small' }, 'Counts only. No tenants, people, health or lab data are read from this platform.'));
    if (as.kind === 'failed') notes.push(h('div', { class: 'notice warn' }, as.text));
    if (as.kind === 'not_configured') notes.push(h('p', { class: 'muted small' }, 'Activity counts appear once the read-only access is set up (Platforms page).'));
  } else {
    const ds = readState(dir);
    if (ds.kind === 'failed') notes.push(h('div', { class: 'notice warn' }, ds.text));
    if (ds.kind === 'not_configured') notes.push(h('p', { class: 'muted small' }, 'Tenants, domains and activity appear once the read-only access is set up (Platforms page).'));
  }
  return h('article', { class: 'card' },
    h('div', { class: 'card-head' }, h('h3', {}, p.name), h('a', { href: p.base_url, rel: 'noopener', target: '_blank' }, new URL(p.base_url).host)),
    h('dl', { class: 'kv' }, kv.map(([k, v, small]) => h('div', {}, h('dt', {}, k), h('dd', { class: small ? 'small' : null }, v || '—')))),
    notes);
}

if (body) {
  refresh.addEventListener('click', () => withBtn(refresh, 'Refreshing…', () => render().catch((e) => showLoadError(body, e))));
  render().catch((e) => showLoadError(body, e));
  setInterval(() => render().catch(() => {}), 60_000);
}
