// The kit's own demo page: every piece of the admin shell on one screen, with invented data. The browser probe
// (scripts/probe-admin-ui.mjs) drives it at 1280 and 390 wide. Nothing here names a real tenant.
import { createShell, h, tabs, withBtn, confirmDialog, promptDialog, alertDialog, icon, checkNav, iconNames } from '../js/index.js';

const NAV = [
  { key: 'overview', href: '/demo/index.html', label: 'Overview', icon: 'home', desc: 'What needs attention today.', group: 'run' },
  { key: 'settings', href: '/demo/settings.html', label: 'Settings', icon: 'settings', desc: 'Your business details and switches.', group: 'setup' },
];
const GROUPS = [{ key: 'run', label: 'Run' }, { key: 'setup', label: 'Set up' }];
const problems = checkNav(NAV, { icons: iconNames(), groups: GROUPS.map((g) => g.key) });
if (problems.length) throw new Error(problems.join('; '));

const shell = createShell({
  nav: NAV, groups: GROUPS, themeKey: 'kit-demo-theme',
  brand: { name: 'Demo Bistro', mark: 'D' }, area: 'Staff admin',
  me: async () => ({ name: 'Sam Example', role: 'Owner' }),
  signOut: async () => {}, accountItems: [{ icon: 'settings', label: 'My account', onclick: () => alertDialog('My account', 'Your name, email and password.') }],
  helpHref: (e) => `#help-${e.key}`,
});

const save = h('button', { class: 'btn primary', type: 'button', id: 'save' }, icon('check'), 'Save changes');
const { body, setTabs } = await shell.initPage('overview', save);
const status = h('p', { class: 'muted', id: 'status', role: 'status' }, 'Nothing saved yet.');
save.addEventListener('click', (e) => withBtn(e.currentTarget, 'Saving…', async () => {
  await new Promise((r) => setTimeout(r, 300));
  status.textContent = 'Saved.';
}));

const rows = [
  { name: 'Weekend brunch menu', state: 'Published', tone: 'good', when: 'Today, 9:14 am' },
  { name: 'Patio opening hours with a long name that has to wrap on a phone', state: 'Draft', tone: 'warn', when: 'Yesterday' },
  { name: 'Holiday gift offer', state: "Couldn't check", tone: 'bad', when: 'Unknown' },
];
const table = () => h('div', { class: 'table-wrap' }, h('table', {},
  h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'State'), h('th', {}, 'Changed'))),
  h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.name), h('td', {}, h('span', { class: `chip ${r.tone}` }, r.state)), h('td', {}, r.when))))));

const panel = h('div', { id: 'panel' });
const draw = (key) => {
  if (key === 'records') panel.replaceChildren(table());
  else panel.replaceChildren(h('section', { class: 'panel' }, h('h2', {}, 'Dialogs'),
    h('div', { class: 'kit-actions' },
      h('button', { class: 'btn', type: 'button', id: 'ask', onclick: async () => {
        const name = await promptDialog('Rename', 'New name', { value: 'Demo Bistro', required: true });
        status.textContent = name == null ? 'Rename cancelled.' : `Renamed to ${name}.`;
      } }, 'Rename'),
      h('button', { class: 'btn danger', type: 'button', id: 'remove', onclick: async () => {
        const ok = await confirmDialog('Remove domain?', 'Visitors to it will see nothing.', { confirm: 'Remove', danger: true });
        status.textContent = ok ? 'Removed.' : 'Kept.';
      } }, 'Remove domain'),
      h('button', { class: 'btn', type: 'button', id: 'tell', onclick: () => alertDialog('Heads up', 'This is a branded dialog.') }, 'Show a message'))));
};
const t = tabs({ items: [{ key: 'actions', label: 'Actions' }, { key: 'records', label: 'Records', count: rows.length }], onChange: draw, label: 'Overview views' });
body.append(h('div', { class: 'notice warn' }, 'Hours are provisional until someone edits them.'), status, panel);
setTabs(t.el);
draw(t.value);
