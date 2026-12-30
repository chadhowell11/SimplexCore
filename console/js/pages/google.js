// Google Business Profile (D55): which tenants have connected their profile, what didn't go out, and what is still to
// set up. "Not set up", "nobody connected" and "couldn't read" are three different things here.
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { withBtn } from '../btn.js';
import { alertDialog, confirmDialog } from '../dialog.js';
import { ago, day, num } from '../format.js';
import { loadLogos, platformLogo } from '../logos.js';
import { facts, table, tenantId } from '../parts.js';
import { viewToggle } from '../view-toggle.js';

let body;
try { ({ body } = await initPage('google')); } catch { /* signing in */ }

const STATE = { connected: ['good', 'Connected'], choose_location: ['note', 'Profile not chosen'], reconnect: ['warn', 'Reconnect needed'] };
const POST = { refused: ['bad', 'Refused by Google'], rejected: ['bad', 'Taken down by Google'], not_sent: ['warn', 'Not sent'], reconnect: ['warn', 'Reconnect needed'], unknown: ['warn', 'Couldn\'t tell'] };
const KIND = { update: 'Update', event: 'Event', offer: 'Offer', photo: 'Photo' };
const chip = ([c, t]) => h('span', { class: `chip ${c}` }, t);
const section = (id, title, ...inside) => h('section', { 'aria-labelledby': id }, h('h2', { class: 'section-title', id }, title), ...inside);

function disconnectBtn(c) {
  const b = h('button', { class: 'btn', type: 'button', 'aria-label': `Disconnect ${c.tenant_name}` }, 'Disconnect');
  b.addEventListener('click', () => withBtn(b, 'Disconnecting…', async () => {
    if (!(await confirmDialog(`Disconnect ${c.tenant_name}?`, `${c.product_name} can't read or answer their reviews, or post for them, until they connect Google again themselves. What is already on their profile stays there.`, 'Disconnect'))) return;
    try { await apiFetch('/api/google/disconnect', { method: 'POST', body: { product: c.product_key, tenant: c.tenant_id } }); await load(); }
    catch (e) { await alertDialog('Couldn\'t disconnect', e.message); }
  }));
  return b;
}

const who = (x) => ({ product_key: x.product_key, tenant_id: x.tenant_id, name: x.tenant_name });
const chips = (c) => [chip(STATE[c.state] || ['plain', c.state]), c.state === 'connected' && c.verified === false ? chip(['warn', 'Not verified by Google']) : null];
const profile = (c) => c.title || (c.state === 'choose_location' ? 'None' : 'Not read lately');
const conRow = (c) => h('tr', {}, h('td', {}, tenantId(who(c))), h('td', {}, c.product_name), h('td', {}, h('div', { class: 'chips' }, chips(c)), c.problem ? h('div', { class: 'small muted' }, c.problem) : null),
  h('td', {}, profile(c), h('div', { class: 'small muted' }, c.address || `Since ${day(c.connected_at)}`)), h('td', { class: 'num' }, num(c.posted_30d)), h('td', {}, disconnectBtn(c)));
const conPanel = (c) => h('article', { class: 'card' }, h('div', { class: 'card-top' }, tenantId(who(c), { sub: c.product_name, tag: 'h3' }), h('div', { class: 'chips' }, chips(c))),
  c.problem ? h('div', { class: 'notice warn' }, c.problem) : null,
  facts([['Google profile', profile(c)], ['Address', c.address], ['Posted, 30 days', num(c.posted_30d)], ['Connected', day(c.connected_at)]]), h('div', { class: 'card-foot' }, disconnectBtn(c)));
const postRow = (p) => h('tr', {}, h('td', {}, tenantId(who(p), { sub: p.product_name })), h('td', {}, KIND[p.kind] || p.kind, h('div', { class: 'small muted mono' }, p.ref)),
  h('td', {}, chip(POST[p.state] || ['plain', p.state]), p.detail ? h('div', { class: 'small muted' }, p.detail) : null), h('td', {}, ago(p.updated_at)));
const postPanel = (p) => h('article', { class: 'card' }, h('div', { class: 'card-top' }, tenantId(who(p), { sub: p.product_name, tag: 'h3' }), h('div', { class: 'chips' }, chip(POST[p.state] || ['plain', p.state]))),
  h('p', {}, `${KIND[p.kind] || p.kind}, ${ago(p.updated_at)}`, h('span', { class: 'small muted mono block' }, p.ref)), p.detail ? h('p', { class: 'small muted' }, p.detail) : null);

/** What one platform still needs, by the names used on Render. */
function setup(p, missing) {
  const need = [...missing, ...(p.key_state === 'set' ? [] : [p.key_state === 'too_short' ? `${p.key_env} (it must be at least 32 characters)` : p.key_env])];
  return h('tr', {}, h('td', {}, h('div', { class: 'ident' }, platformLogo(p.key, p.name, 'sm'), h('strong', {}, p.name))),
    h('td', {}, need.length ? chip(['plain', 'Not set up']) : chip(['good', 'Ready'])), h('td', {}, need.length ? h('span', { class: 'small' }, need.join(', ')) : 'Nothing'));
}

let last = null;
const toggle = viewToggle('google', 'list', () => { if (last) draw(last); });
async function load() { [last] = await Promise.all([apiFetch('/api/google'), loadLogos()]); draw(last); }
function draw(d) {
  const as = (rows, panel, cols, row) => (toggle.value === 'panels' ? h('div', { class: 'grid' }, rows.map(panel)) : table(cols, rows.map(row)));
  const out = [];
  if (!d.on) out.push(h('div', { class: 'notice warn' }, h('strong', {}, 'Switched off '), '(SXC_GBP=off). Nothing is read from or sent to Google. Tenants can still disconnect.'));
  out.push(h('section', { 'aria-labelledby': 'conn-title' }, h('div', { class: 'section-head' }, h('h2', { class: 'section-title', id: 'conn-title' }, 'Connections'), toggle.el), d.connections.length
    ? as(d.connections, conPanel, ['Tenant', 'Platform', 'State', 'Google profile', 'Posted, 30 days', ''], conRow)
    : h('div', { class: 'panel empty' }, 'No tenant has connected Google yet.')));
  out.push(section('posts-title', 'Posts that need a look', d.posts.length
    ? as(d.posts, postPanel, ['Tenant', 'Post', 'What happened', 'When'], postRow)
    : h('div', { class: 'panel empty' }, 'None in the last 28 days.')));
  out.push(section('setup-title', 'Setup', table(['Platform', 'State', 'Still to set on Render'], d.products.map((p) => setup(p, d.missing)))));
  out.push(section('addr-title', 'Address to give Google',
    h('div', { class: 'panel' }, h('p', { class: 'small muted' }, 'One Google Cloud project serves every platform. Copy this exactly into its OAuth client (Owner steps, section 13).'),
      table(['Setting on Google', 'Address'], [h('tr', {}, h('td', {}, 'Authorized redirect URI'), h('td', {}, h('span', { class: 'mono' }, d.redirect)))]),
      h('p', { class: 'small muted' }, 'Reviews, and the words and pictures of posts, are never kept here.'))));
  body.replaceChildren(h('div', { class: 'stack' }, out));
}
if (body) { try { await load(); } catch (e) { showLoadError(body, e); } }
