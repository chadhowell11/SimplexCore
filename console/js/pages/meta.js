// Meta (D31): which tenants have connected Facebook and Instagram, what didn't go out, and what is still to set up.
// "Not set up", "nobody connected" and "couldn't read" are three different things here.
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { withBtn } from '../btn.js';
import { alertDialog, confirmDialog } from '../dialog.js';
import { ago, day, num } from '../format.js';

let body;
try { ({ body } = await initPage('meta')); } catch { /* signing in */ }

const STATE = { connected: ['good', 'Connected'], choose_page: ['note', 'Page not chosen'], reconnect: ['warn', 'Reconnect needed'] };
const POST = { refused: ['bad', 'Refused by Meta'], not_sent: ['warn', 'Not sent'], reconnect: ['warn', 'Reconnect needed'], unknown: ['warn', 'Couldn\'t tell'] };
const KIND = { post: 'Post', video: 'Video', story: 'Story', reel: 'Reel' };
const PLACE = { facebook: 'Facebook', instagram: 'Instagram' };
const chip = ([c, t]) => h('span', { class: `chip ${c}` }, t);
const table = (cols, rows) => h('div', { class: 'table-wrap' }, h('table', {},
  h('thead', {}, h('tr', {}, cols.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, rows)));
const section = (id, title, ...inside) => h('section', { 'aria-labelledby': id }, h('h2', { class: 'section-title', id }, title), ...inside);

function disconnectBtn(c) {
  const b = h('button', { class: 'btn', type: 'button', 'aria-label': `Disconnect ${c.tenant_name}` }, 'Disconnect');
  b.addEventListener('click', () => withBtn(b, 'Disconnecting…', async () => {
    if (!(await confirmDialog(`Disconnect ${c.tenant_name}?`, `${c.product_name} can't post for them until they connect Facebook again themselves. Posts already made stay on Facebook and Instagram, and posts already scheduled on Facebook still go out.`, 'Disconnect'))) return;
    try { await apiFetch('/api/meta/disconnect', { method: 'POST', body: { product: c.product_key, tenant: c.tenant_id } }); await load(); }
    catch (e) { await alertDialog('Couldn\'t disconnect', e.message); }
  }));
  return b;
}

/** What one platform still needs, in the order it is set on Render. */
function setup(p, missing) {
  const need = [...(p.app ? [] : [`${p.app_env} and its secret`]), ...missing, ...(p.key_state === 'set' ? [] : [p.key_state === 'too_short' ? `${p.key_env} (it must be at least 32 characters)` : p.key_env])];
  return h('tr', {}, h('td', {}, p.name),
    h('td', {}, need.length ? chip(['plain', 'Not set up']) : chip(['good', 'Ready'])),
    h('td', {}, p.app ? h('span', {}, p.app === 'own' ? 'Its own app' : 'Shared app', h('div', { class: 'small muted' }, `App ID ${p.app_id}. ${p.login_configuration ? 'Uses a login configuration.' : 'No login configuration.'}`)) : 'None yet'),
    h('td', {}, need.length ? h('span', { class: 'small' }, need.join(', ')) : 'Nothing'));
}

async function load() {
  const d = await apiFetch('/api/meta');
  const out = [];
  if (!d.on) out.push(h('div', { class: 'notice warn' }, h('strong', {}, 'Switched off '), '(SXC_META=off). Nothing is sent to Facebook or Instagram. Tenants can still disconnect.'));
  out.push(section('conn-title', 'Connections', d.connections.length
    ? table(['Tenant', 'Platform', 'State', 'Facebook Page', 'Instagram', 'Posted, 30 days', ''], d.connections.map((c) => h('tr', {},
      h('td', {}, c.tenant_name), h('td', {}, c.product_name),
      h('td', {}, chip(STATE[c.state] || ['plain', c.state]), c.problem ? h('div', { class: 'small muted' }, c.problem) : null),
      h('td', {}, c.page_name || 'None', h('div', { class: 'small muted' }, `Since ${day(c.connected_at)}`)),
      h('td', {}, c.ig_username ? `@${c.ig_username}` : 'None'), h('td', { class: 'num' }, num(c.posted_30d)), h('td', {}, disconnectBtn(c)))))
    : h('div', { class: 'panel empty' }, 'No tenant has connected Facebook yet.')));
  out.push(section('posts-title', 'Posts that need a look', d.posts.length
    ? table(['Tenant', 'Post', 'What happened', 'When'], d.posts.map((p) => h('tr', {},
      h('td', {}, p.tenant_name, h('div', { class: 'small muted' }, p.product_name)),
      h('td', {}, `${PLACE[p.place]} ${KIND[p.kind].toLowerCase()}`, h('div', { class: 'small muted mono' }, p.ref)),
      h('td', {}, chip(POST[p.state] || ['plain', p.state]), p.detail ? h('div', { class: 'small muted' }, p.detail) : null),
      h('td', {}, ago(p.updated_at)))))
    : h('div', { class: 'panel empty' }, 'None in the last 30 days.')));
  out.push(section('setup-title', 'Setup', table(['Platform', 'State', 'Meta app', 'Still to set on Render'], d.products.map((p) => setup(p, d.missing)))));
  out.push(section('addr-title', 'Addresses to give Meta',
    h('div', { class: 'panel' }, h('p', { class: 'small muted' }, 'Every app uses the same ones. Copy them exactly into the app\'s Facebook Login for Business settings (Owner steps, section 8).'),
      table(['Setting on Meta', 'Address'], [['Valid OAuth redirect URI', d.addresses.redirect], ['Deauthorize callback URL', d.addresses.deauthorize], ['Data deletion request URL', d.addresses.deletion]]
        .map(([t, v]) => h('tr', {}, h('td', {}, t), h('td', {}, h('span', { class: 'mono' }, v))))),
      h('p', { class: 'small muted' }, `Graph API ${d.graph_version}. The words and pictures of posts are never kept here, only what became of them.`))));
  body.replaceChildren(h('div', { class: 'stack' }, out));
}
if (body) { try { await load(); } catch (e) { showLoadError(body, e); } }
