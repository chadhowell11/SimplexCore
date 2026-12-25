// Overview: the numbers, what needs a person today, the newest tenants, then every platform as panels or a list.
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { withBtn } from '../btn.js';
import { icon } from '../icons.js';
import { ago, day, num, healthChip, levelChip, readState } from '../format.js';
import { loadLogos, platformLogo, tenantLogo } from '../logos.js';
import { statTile, table, tenantId } from '../parts.js';
import { viewToggle } from '../view-toggle.js';

const refresh = h('button', { class: 'btn', type: 'button' }, icon('refresh'), 'Refresh');
let body;
try { ({ body } = await initPage('overview', refresh)); } catch { /* not signed in: apiFetch is taking them to sign in */ }
let last = null;
const toggle = viewToggle('overview', 'panels', () => { if (last) draw(last); });

async function render() {
  const [d] = await Promise.all([apiFetch('/api/overview'), loadLogos()]);
  last = d; draw(d);
}

function draw(d) {
  body.replaceChildren(tiles(d), attention(d), newest(d) || '',
    h('section', { 'aria-labelledby': 'plat-h' }, h('div', { class: 'section-head' }, h('h2', { class: 'section-title', id: 'plat-h' }, 'Platforms'), toggle.el),
      toggle.value === 'panels' ? h('div', { class: 'grid wide' }, d.products.map(productCard)) : productList(d.products)),
    h('p', { class: 'muted small' }, `Updated ${ago(d.generated_at)}. Health is checked every minute; tenants, domains and activity every 15 minutes.`));
}

const names = (l) => l.map((p) => p.name).join(', ');
/** Totals over the platforms that could be read, naming the ones left out: a total never passes off "couldn't read" as 0. */
function total(list, has, value, all) {
  const read = list.filter(has), out = list.filter((p) => !has(p));
  if (!read.length) return { value: '–', note: 'Not read yet' };
  return { value: num(read.reduce((n, p) => n + value(p), 0)), note: out.length ? `Without ${names(out)}` : all };
}
function tiles(d) {
  const watched = d.products.filter((p) => p.enabled);
  const up = watched.filter((p) => p.status && ['up', 'slow'].includes(p.status.state));
  const dirs = watched.filter((p) => p.data_scope === 'directory');
  const read = (p) => p.runs.some((r) => r.collector === 'directory' && r.last_ok_at);
  const t = total(dirs, read, (p) => (p.counts.tenants ? p.counts.tenants.tenants : 0), '');
  const fresh = dirs.reduce((n, p) => n + (p.counts.tenants ? p.counts.tenants.new_30d : 0), 0);
  const dom = total(dirs, read, (p) => p.counts.domains, 'Every address');
  const look = d.attention.filter((a) => a.kind === 'domain').length;
  const act = total(watched.filter((p) => p.data_scope !== 'health_only'), (p) => p.activity, (p) => Number(p.activity.active_7d) || 0, 'All platforms together');
  return h('div', { class: 'stats' },
    statTile({ href: '/products', ico: 'products', label: 'Platforms up', value: `${up.length} of ${watched.length}`, note: up.length === watched.length ? 'All answering' : `Not up: ${names(watched.filter((p) => !up.includes(p)))}`, tone: up.length === watched.length ? 'good' : 'bad' }),
    statTile({ href: '/tenants', ico: 'tenants', label: 'Tenants', value: t.value, note: t.note || `${num(fresh)} new in 30 days` }),
    statTile({ href: look ? '/domains?attention=1' : '/domains', ico: 'domains', label: 'Domains', value: dom.value, note: look ? `${num(look)} need${look === 1 ? 's' : ''} attention` : dom.note, tone: look ? 'warn' : '' }),
    statTile({ href: '/activity', ico: 'activity', label: 'Signed in, 7 days', value: act.value, note: act.note }));
}

const attention = (d) => h('section', { class: 'panel', 'aria-labelledby': 'attn-h' }, h('h2', { id: 'attn-h' }, d.attention.length ? `Needs attention (${num(d.attention.length)})` : 'Needs attention'),
  d.attention.length
    ? h('ul', { class: 'attn' }, d.attention.map((a) => h('li', {}, h('a', { href: a.href },
        a.tenant ? tenantLogo({ product_key: a.product_key, ...a.tenant }, 'sm') : platformLogo(a.product_key, a.product, 'sm'),
        h('span', { class: 'attn-text' }, h('strong', {}, a.tenant ? a.tenant.name : a.product), a.tenant ? h('span', { class: 'small muted' }, ` ${a.product}`) : null, h('span', { class: 'attn-what' }, a.text)),
        h('span', { class: 'attn-end' }, levelChip(a.level), a.since ? h('span', { class: 'when muted small' }, `since ${ago(a.since)}`) : null), icon('go')))))
    : h('p', { class: 'all-clear' }, icon('check'), 'Nothing needs you right now.'));

const newest = (d) => (d.newest_tenants.length ? h('section', { class: 'panel', 'aria-labelledby': 'new-h' },
  h('div', { class: 'part-head' }, h('h2', { id: 'new-h' }, 'Newest tenants'), h('a', { class: 'small', href: '/tenants' }, 'All tenants')),
  h('div', { class: 'tiles' }, d.newest_tenants.map((t) => tenantId(t, { sub: `${t.product_name} · ${day(t.created_at)}` })))) : null);

/** A platform's numbers as words: a count, or why there isn't one. */
function numbers(p) {
  const run = (c) => p.runs.find((r) => r.collector === c);
  const ds = readState(run('directory')), as = readState(run('activity'));
  const say = (s, v) => (v != null ? num(v) : s.kind === 'not_configured' ? 'Not connected' : 'Unknown');
  const read = (run('directory') || {}).last_ok_at;
  const dir = p.data_scope === 'directory', counted = p.data_scope !== 'health_only';
  return { ds, as, up: p.uptime_24h && p.uptime_24h.checks ? `${Math.round((100 * p.uptime_24h.passed) / p.uptime_24h.checks)}%` : '',
    tenants: dir ? say(ds, read ? (p.counts.tenants ? p.counts.tenants.tenants : 0) : null) : null,
    domains: dir ? say(ds, read ? p.counts.domains : null) : null,
    active: counted ? say(as, p.activity ? p.activity.active_7d : null) : null,
    accounts: counted && p.activity ? num(p.activity.users_total) : null };
}
const site = (p) => h('a', { href: p.base_url, rel: 'noopener', target: '_blank' }, new URL(p.base_url).host);
const quick = (p) => h('div', { class: 'card-links' }, p.data_scope === 'directory'
  ? [h('a', { href: `/tenants?product=${p.key}` }, 'Tenants'), h('a', { href: `/domains?product=${p.key}` }, 'Domains'), h('a', { href: `/traffic?product=${p.key}` }, 'Traffic')] : null,
p.data_scope !== 'health_only' ? h('a', { href: '/activity' }, 'Activity') : h('a', { href: '/products' }, 'Health'));

function productCard(p) {
  const s = p.status, n = numbers(p);
  const isNum = (v) => v != null && /^[\d,.\s]+%?$/.test(v);
  const kv = [['Tenants', n.tenants], ['Domains', n.domains], [p.data_scope === 'activity_only' ? 'Active, 7 days' : 'Signed in, 7 days', n.active], ['Accounts', n.accounts], ['Checks passed, 24 h', n.up],
    ['Response time', s && s.last_latency_ms != null ? `${num(s.last_latency_ms)} ms` : null]].filter(([, v]) => v);
  const notes = [];
  if (!p.enabled) notes.push(h('div', { class: 'notice' }, 'Not watched: switched off on the Platforms page.'));
  if (s && s.last_error && s.state !== 'up') notes.push(h('div', { class: `notice ${s.state === 'down' ? 'bad' : 'warn'}` }, `Last failure: ${s.last_error}`));
  if (p.data_scope === 'health_only') notes.push(h('p', { class: 'muted small' }, 'Health only. No tenant or user data is read from this platform.'));
  else {
    const st = p.data_scope === 'activity_only' ? n.as : n.ds;
    if (p.data_scope === 'activity_only') notes.push(h('p', { class: 'muted small' }, 'Counts only. No tenants, people, health or lab data are read from this platform.'));
    if (st.kind === 'failed') notes.push(h('div', { class: 'notice warn' }, st.text));
    if (st.kind === 'not_configured') notes.push(h('p', { class: 'muted small' }, `${p.data_scope === 'activity_only' ? 'Activity counts appear' : 'Tenants, domains and activity appear'} once the read-only access is set up (Platforms page).`));
  }
  return h('article', { class: 'card' },
    h('div', { class: 'card-top' }, h('div', { class: 'ident' }, platformLogo(p.key, p.name, 'lg'), h('div', { class: 'ident-text' }, h('h3', { class: 'ident-name' }, p.name), h('div', { class: 'small' }, site(p)))),
      h('div', { class: 'chips' }, healthChip(s ? s.state : 'unknown'))),
    h('dl', { class: 'kv' }, kv.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', { class: isNum(v) || / ms$/.test(v) ? null : 'small' }, v)))),
    notes, h('div', { class: 'card-foot' }, quick(p), h('span', { class: 'small muted' }, s ? `Checked ${ago(s.last_checked_at)}` : 'Not checked yet')));
}

const productList = (products) => table(['Platform', 'Health', 'Tenants', 'Domains', 'Signed in, 7 days', 'Accounts', 'Checks, 24 h', 'Last check'], products.map((p) => {
  const n = numbers(p);
  return h('tr', {}, h('td', {}, h('div', { class: 'ident' }, platformLogo(p.key, p.name), h('div', { class: 'ident-text' }, h('strong', { class: 'ident-name' }, p.name), h('div', { class: 'small' }, site(p))))),
    h('td', {}, healthChip(p.status ? p.status.state : 'unknown'), p.status && p.status.last_error && p.status.state !== 'up' ? h('div', { class: 'small muted' }, p.status.last_error) : null, p.enabled ? null : h('div', { class: 'small muted' }, 'Not watched')),
    [n.tenants, n.domains, n.active, n.accounts, n.up].map((v) => h('td', { class: 'num' }, v || '–')), h('td', {}, p.status ? ago(p.status.last_checked_at) : 'Not yet'));
}));

if (body) {
  refresh.addEventListener('click', () => withBtn(refresh, 'Refreshing…', () => render().catch((e) => showLoadError(body, e))));
  render().catch((e) => showLoadError(body, e));
  setInterval(() => { if (!body.contains(document.activeElement)) render().catch(() => {}); }, 60_000); // never redraw under someone's keyboard
}
