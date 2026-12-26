// The Presence Score (D11): scan any business, read its report, approve it for the platforms, and link it to a tenant.
// A list of scans, one scan's report at ?scan=<id> (with its trend over the scheduled rescans, D15, D37), and one social
// deep-dive at ?social=<id> (D14). Their printed reports, in the selling platform's brand (D24): a scan's one-pager at
// ?report=<id> and a business's kickoff report at ?kickoff=<company> (presence-print.js).
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { withBtn } from '../btn.js';
import { day, dayOnly, when } from '../format.js';
import { confirmDialog } from '../dialog.js';
import { tenantChoices } from '../tenant-choices.js';
import { loadLogos, tenantLogo } from '../logos.js';
import { facts, table, tenantId } from '../parts.js';
import { viewToggle } from '../view-toggle.js';
import { resultsPanel } from './traffic-parts.js';
import { showReport, showKickoff } from './presence-print.js';

let body;
try { ({ body } = await initPage('presence')); } catch { /* signing in */ }

const STATUS = { draft: ['note', 'Draft'], approved: ['good', 'Approved'], withdrawn: ['plain', 'Withdrawn'] };
const statusChip = (s) => { const [c, t] = STATUS[s] || ['plain', s]; return h('span', { class: `chip ${c}` }, t); };
const CHECK = { pass: ['good', 'Yes'], partial: ['warn', 'Partly'], fail: ['bad', 'No'], unknown: ['plain', 'Not checked'], na: ['plain', 'Doesn\'t apply'] };
const checkChip = (s) => { const [c, t] = CHECK[s] || ['plain', s]; return h('span', { class: `chip ${c}` }, t); };
const bandClass = (score) => (score == null ? 'plain' : score >= 80 ? 'good' : score >= 70 ? 'warn' : 'bad');
const SOURCE_WORDS = { read: 'Read', none: 'Not given', not_configured: 'Not connected on this server', off: 'Switched off', unreachable: 'Couldn\'t be read',
  absent: 'None of its own', not_found: 'Not found', no_town: 'No town to search in', budget: 'This month\'s budget is used up', budget_small: 'The monthly budget is set too low', refused: 'Declined', bad: 'Unreadable answer' };
const sourceLine = (label, s) => h('li', {}, h('strong', {}, `${label}: `), SOURCE_WORDS[s && s.state] || (s && s.state) || 'Not checked', s && s.why ? ` (${s.why})` : '');
const err = (box, e) => { box.textContent = e.message; box.hidden = false; };

let status = null;
const industryName = (k) => ((status && status.industries.find((i) => i.key === k)) || { label: k }).label;
const industrySelect = (selected, withDetect) => h('select', { name: 'industry', 'aria-label': 'Industry' },
  withDetect ? h('option', { value: 'detect' }, 'Detect the industry') : null,
  status.industries.map((i) => h('option', { value: i.key, selected: i.key === selected }, i.label)));

/* ---------------- the list, and starting a scan ---------------- */

function setupNotices() {
  const out = [];
  if (!status.enabled) out.push(h('div', { class: 'notice warn' }, 'Scans are switched off on this server (SXC_PRESENCE=off).'));
  else {
    if (!status.google) out.push(h('div', { class: 'notice note' }, h('strong', {}, 'Google isn\'t connected. '), 'Add SXC_GOOGLE_KEY on the server to search for businesses and check their Google listing and local searches. A website can still be scanned by its address.'));
    if (!status.design) out.push(h('div', { class: 'notice note' }, h('strong', {}, 'The design grade is off. '), 'Add SXC_AI_KEY on the server to grade each home page\'s design and to read social posts.'));
    else if (status.socialSpentCents != null && status.socialSpentCents >= status.budgetCents) out.push(h('div', { class: 'notice warn' }, `This month's social-reading budget ($${(status.budgetCents / 100).toFixed(2)}) is used up. Social posts are still scored, without the AI's reading.`));
    if (status.design && status.spentCents != null && status.spentCents >= status.budgetCents) out.push(h('div', { class: 'notice warn' }, `This month's design-grade budget ($${(status.budgetCents / 100).toFixed(2)}) is used up. Scans still run without the design grade.`));
  }
  return out;
}

function scanForm(onDone) {
  let picked = null;
  const errBox = h('p', { class: 'err', role: 'alert', hidden: true });
  const results = h('div', { class: 'picks' });
  const findBox = h('input', { type: 'search', name: 'q', placeholder: 'Business name and town, e.g. Riverside Karate Springfield', 'aria-label': 'Find a business on Google' });
  const findBtn = h('button', { class: 'btn', type: 'button', disabled: !status.google }, 'Find');
  const site = h('input', { type: 'url', name: 'website', placeholder: 'or a website, e.g. riversidekarate.com', 'aria-label': 'Website address' });
  const ind = industrySelect(null, true);
  const go = h('button', { class: 'btn primary', type: 'submit', disabled: !status.enabled }, 'Scan');
  const showPicked = () => {
    results.replaceChildren(picked ? h('div', { class: 'notice' }, h('strong', {}, picked.name), ` · ${picked.address || ''} · looks like ${industryName(picked.industry.key)} `,
      h('button', { class: 'btn ghost', type: 'button', onclick: () => { picked = null; showPicked(); } }, 'Change')) : '');
  };
  findBtn.addEventListener('click', () => withBtn(findBtn, 'Finding…', async () => {
    errBox.hidden = true;
    try {
      const { places } = await apiFetch(`/api/presence/find?q=${encodeURIComponent(findBox.value.trim())}`);
      if (!places.length) { results.replaceChildren(h('p', { class: 'muted' }, 'Google found nothing by that name. Try adding the town, or scan the website.')); return; }
      results.replaceChildren(h('ul', { class: 'pick-list' }, places.map((p) => h('li', {},
        h('div', {}, h('strong', {}, p.name), h('div', { class: 'small muted' }, p.address || '', ` · looks like ${industryName(p.industry.key)}`)),
        h('button', { class: 'btn', type: 'button', onclick: () => { picked = p; showPicked(); } }, 'Pick')))));
    } catch (e) { err(errBox, e); }
  }));
  findBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findBtn.click(); } });
  const form = h('form', { class: 'panel form', 'aria-labelledby': 'scan-title' },
    h('h2', { id: 'scan-title' }, 'Scan a business'),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, findBox), findBtn),
    results,
    h('div', { class: 'row' }, h('div', { class: 'grow' }, site), ind, go),
    h('p', { class: 'small muted' }, 'A scan takes up to a minute. It is saved as a draft; no platform sees it until you approve it.'),
    errBox);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    errBox.hidden = true;
    if (!picked && !site.value.trim()) { err(errBox, new Error('Pick a business from Google, or type its website.')); return; }
    withBtn(go, 'Scanning…', async () => {
      try {
        const r = await apiFetch('/api/presence/scans', { method: 'POST', body: { placeId: picked ? picked.id : null, website: picked ? null : site.value.trim(), industry: ind.value } });
        onDone(r.scan.id);
      } catch (x) { err(errBox, x); }
    });
  });
  return form;
}

/** Baselines Restful took before SimplexCore did (D37). Quiet once every one is here. */
async function importsPanel() {
  let d;
  try { d = await apiFetch('/api/presence/imports'); } catch (e) { return h('div', { class: 'notice warn' }, `Restful's baselines couldn't be checked: ${e.message}`); }
  if (d.state === 'not_configured') return null;
  if (d.state === 'needs_setup') return h('div', { class: 'notice note', id: 'importSetup' }, h('strong', {}, 'Restful has baselines to bring in. '), 'Run setup/restful.sql again in Restful\'s Supabase first (OWNER-STEPS section 4d).');
  if (d.state === 'failed') return h('div', { class: 'notice warn' }, 'Restful\'s baselines couldn\'t be read just now. Reload to try again.');
  const todo = d.baselines.filter((b) => !b.scan_id);
  if (!todo.length) return null;
  const errBox = h('p', { class: 'err', role: 'alert', hidden: true });
  const bring = async (b, replace) => {
    try { const r = await apiFetch(`/api/presence/imports/${encodeURIComponent(b.tenant_id)}`, { method: 'POST', body: { replace } }); location.assign(`?scan=${r.scan.id}`); }
    catch (e) {
      if (e.code !== 'BASELINE_EXISTS' || replace) { err(errBox, e); return; }
      if (await confirmDialog('Replace the baseline here?', `${e.message} Restful's takes its place. Both scans are kept.`, 'Replace')) await bring(b, true);
    }
  };
  return h('section', { class: 'panel', id: 'imports', 'aria-labelledby': 'imports-title' }, h('h2', { id: 'imports-title' }, 'Baselines in Restful'),
    h('p', { class: 'small muted' }, 'Taken in Restful before the restaurant\'s new website. Bringing one in copies it here with its own date, score and checks; Restful keeps its copy.'),
    h('ul', { class: 'plain-list' }, todo.map((b) => {
      const btn = h('button', { class: 'btn', type: 'button', disabled: Boolean(b.problem) }, 'Bring in');
      btn.addEventListener('click', () => { errBox.hidden = true; withBtn(btn, 'Bringing in…', () => bring(b, false)); });
      return h('li', { class: 'row' }, tenantLogo({ product_key: 'restful', tenant_id: b.tenant_id, name: b.tenant_name }), h('span', { class: 'grow' }, h('strong', {}, b.tenant_name), ` · ${b.score ?? 'Not scored'} · ${day(b.created_at)}`,
        b.problem ? h('div', { class: 'small muted' }, `Can't be brought in: ${b.problem}.`) : null), btn);
    })), errBox);
}

/** Scans the platforms asked for (D38) that aren't done yet. Nothing waiting or failed: no panel. */
async function requestsPanel() {
  let list;
  try { ({ requests: list } = await apiFetch('/api/presence/requests')); } catch (e) { return h('div', { class: 'notice warn' }, `The scans the platforms asked for couldn't be checked: ${e.message}`); }
  if (!list.length) return null;
  const errBox = h('p', { class: 'err', role: 'alert', hidden: true });
  return h('section', { class: 'panel', id: 'requests', 'aria-labelledby': 'requests-title' }, h('h2', { id: 'requests-title' }, 'Asked for by the platforms'),
    h('p', { class: 'small muted' }, 'Each is scanned within a few minutes and then shows under Scans as a draft.'),
    h('ul', { class: 'plain-list' }, list.map((x) => {
      const btn = h('button', { class: 'btn', type: 'button' }, 'Try again');
      btn.addEventListener('click', () => { errBox.hidden = true; withBtn(btn, 'Trying again…', async () => {
        try { await apiFetch(`/api/presence/requests/${x.id}/retry`, { method: 'POST', body: {} }); location.reload(); } catch (e) { err(errBox, e); }
      }); });
      return h('li', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, x.name), ` · ${x.product_name} ${x.kind === 'sign_up' ? 'sign-up' : 'demo request'} · ${when(x.created_at)}`,
        h('div', { class: 'small muted' }, x.state === 'failed' ? `Couldn't be scanned: ${x.last_error}` : x.last_error ? `Didn't work, trying again ${when(x.next_try_at)}: ${x.last_error}` : 'Waiting to be scanned.')),
        x.state === 'failed' ? btn : null);
    })), errBox);
}

// A scanned business: its linked tenant's logo when it has one, else its own initials.
const business = (s, o = {}) => tenantId({ product_key: s.tenant ? s.tenant.product_key : '', tenant_id: s.tenant ? s.tenant.tenant_id : null, name: s.company_name }, { href: `?scan=${s.id}`, sub: s.company_website ? h('span', { class: 'mono' }, s.company_website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')) : null, ...o });
const linkWords = (s) => (s.links ? `Linked to ${s.links} tenant${s.links === 1 ? '' : 's'}` : null);
const scoreChip = (s) => (s.score == null ? h('span', { class: 'muted' }, 'Too little to score') : h('span', { class: `chip ${bandClass(s.score)}` }, `${s.score}`));

const scanRow = (s) => h('tr', {}, h('td', {}, business(s)),
  h('td', {}, industryName(s.profile_key), s.industry_source === 'operator' ? h('div', { class: 'small muted' }, 'chosen') : null),
  h('td', { class: 'num' }, scoreChip(s)),
  h('td', {}, statusChip(s.status), s.is_baseline ? h('div', { class: 'small muted' }, 'Baseline') : null, s.links ? h('div', { class: 'small muted' }, linkWords(s)) : null),
  h('td', {}, day(s.created_at)));

/** One panel per business: its newest scan, with the earlier ones folded under it. */
function businessPanels(scans) {
  const by = new Map();
  for (const s of scans) by.set(s.company_id, [...(by.get(s.company_id) || []), s]);
  return h('div', { class: 'grid' }, [...by.values()].map(([s, ...earlier]) => h('article', { class: 'card' },
    h('div', { class: 'card-top' }, business(s, { tag: 'h3' }), h('span', { class: `score-dot ${bandClass(s.score)}`, title: 'Presence Score' }, s.score == null ? '–' : String(s.score))),
    h('div', { class: 'chips' }, statusChip(s.status), s.is_baseline ? h('span', { class: 'chip note' }, 'Baseline') : null, s.score == null ? h('span', { class: 'chip plain' }, 'Too little to score') : null),
    facts([['Industry', industryName(s.profile_key)], ['Scanned', day(s.created_at)]]),
    s.links ? h('p', { class: 'small muted' }, linkWords(s)) : null,
    earlier.length ? h('details', { class: 'earlier' }, h('summary', {}, `${earlier.length} earlier scan${earlier.length === 1 ? '' : 's'}`),
      h('ul', { class: 'rows' }, earlier.map((x) => h('li', {}, h('a', { class: 'grow-text', href: `?scan=${x.id}` }, day(x.created_at)), x.is_baseline ? h('span', { class: 'small muted' }, 'Baseline') : null, scoreChip(x), statusChip(x.status))))) : null)));
}

async function showList() {
  const list = h('div');
  let last = null; let q = '';
  const draw = () => list.replaceChildren(!last.length ? h('div', { class: 'panel empty' }, q ? `No scan matches "${q}".` : 'No business has been scanned yet. Scan one above.')
    : toggle.value === 'panels' ? businessPanels(last) : table(['Business', 'Industry', 'Score', 'Status', 'Scanned'], last.map(scanRow)));
  const toggle = viewToggle('presence', 'panels', () => { if (last) draw(); });
  let seq = 0;
  const load = async (search = '') => {
    const my = ++seq;
    const { scans } = await apiFetch(`/api/presence/scans${search ? `?q=${encodeURIComponent(search)}` : ''}`);
    if (my === seq) { last = scans; q = search; draw(); }
  };
  const box = h('input', { type: 'search', placeholder: 'Search scans by name or website', 'aria-label': 'Search scans' });
  let t;
  box.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => load(box.value.trim()).catch((e) => showLoadError(list, e)), 250); });
  const [imports, asked] = await Promise.all([importsPanel(), requestsPanel()]);
  body.replaceChildren(...[...setupNotices(), scanForm((id) => { location.assign(`?scan=${id}`); }), asked, imports].filter(Boolean),
    h('section', { 'aria-labelledby': 'scans-title' }, h('h2', { id: 'scans-title', class: 'section-title' }, 'Scans'), h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, box), toggle.el), list));
  await load();
}

/* ---------------- one scan's report ---------------- */

function withdrawDialog(what = 'scan') {
  return new Promise((resolve) => {
    const input = h('textarea', { name: 'reason', rows: 3, required: true, minlength: 3, maxlength: 500 });
    const go = h('button', { class: 'btn primary', type: 'submit' }, 'Withdraw');
    const form = h('form', { class: 'form' }, h('label', { class: 'field' }, 'Why is it withdrawn?', input, h('span', { class: 'hint' }, `Kept on record with the ${what}. A platform stops showing it.`)),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => { dlg.close(); } }, 'Cancel'), go));
    const dlg = h('dialog', { 'aria-labelledby': 'wd-title' }, h('h2', { id: 'wd-title' }, `Withdraw this ${what}`), form);
    let value = null;
    form.addEventListener('submit', (e) => { e.preventDefault(); value = input.value.trim(); dlg.close(); });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(value); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

function pillarsPanel(r) {
  return h('div', { class: 'pillars' }, r.pillars.map((p) => {
    const pct = p.checked ? Math.round((100 * p.earned) / p.checked) : null;
    return h('div', { class: 'pillar' }, h('div', { class: 'pillar-head' }, h('strong', {}, p.label), h('span', { class: 'muted small' }, pct == null ? 'Not checked' : `${p.earned} of ${p.checked}`)),
      h('div', { class: 'meter', role: 'img', 'aria-label': pct == null ? `${p.label}: not checked` : `${p.label}: ${pct}%` }, h('span', { class: `fill ${bandClass(pct)}`, 'data-pct': pct == null ? 0 : pct })),
      h('p', { class: 'small muted' }, p.question));
  }));
}

async function showScan(id) {
  const d = await apiFetch(`/api/presence/scans/${encodeURIComponent(id)}`);
  const s = d.scan; const r = s.result; const f = s.facts;
  const errBox = h('p', { class: 'err', role: 'alert', hidden: true });
  const act = (label, busy, path, bodyFn, ask) => {
    const b = h('button', { class: `btn ${label === 'Approve' ? 'primary' : ''}`, type: 'button' }, label);
    b.addEventListener('click', async () => {
      errBox.hidden = true;
      const payload = bodyFn ? await bodyFn() : {};
      if (payload === null) return;
      if (ask && !(await confirmDialog(ask[0], ask[1], label))) return;
      await withBtn(b, busy, async () => {
        try { await apiFetch(`/api/presence/scans/${s.id}/${path}`, { method: 'POST', body: payload }); await showScan(id); } catch (e) { err(errBox, e); }
      });
    });
    return b;
  };
  const actions = [];
  if (s.status === 'draft' && s.score != null) actions.push(act('Approve', 'Approving…', 'approve', null, ['Approve this scan?', 'Platforms whose tenant is linked to this business will be able to show it this score.']));
  if (s.status !== 'withdrawn') actions.push(act('Withdraw', 'Withdrawing…', 'withdraw', async () => { const reason = await withdrawDialog(); return reason ? { reason } : null; }));
  if (s.status !== 'withdrawn') actions.push(s.is_baseline
    ? act('Clear baseline', 'Saving…', 'unbaseline', null, ['Clear the baseline?', 'Nothing will be compared with this scan, and scheduled rescans stop until another baseline is chosen. The scan itself is kept.'])
    : act('Make baseline', 'Saving…', 'baseline', null, d.baseline ? ['Replace the baseline?', `The scan of ${day(d.baseline.created_at)} (${d.baseline.score ?? 'not scored'}) stops being the baseline, and later scans are compared with this one instead. Both scans are kept.`] : null));

  // Scan again, optionally as another industry.
  const again = industrySelect(s.profile_key, false);
  const againBtn = h('button', { class: 'btn', type: 'button' }, 'Scan again');
  againBtn.addEventListener('click', () => withBtn(againBtn, 'Scanning…', async () => {
    errBox.hidden = true;
    try {
      const n = await apiFetch('/api/presence/scans', { method: 'POST', body: { placeId: s.place_id || null, website: s.place_id ? null : s.company_website, industry: again.value } });
      location.assign(`?scan=${n.scan.id}`);
    } catch (e) { err(errBox, e); }
  }));

  const head = h('div', { class: 'panel score-head' },
    h('div', { class: `score-ring ${bandClass(s.score)}` }, h('span', { class: 'score-num' }, s.score == null ? '–' : String(s.score)), h('span', { class: 'small' }, s.level || 'Not scored')),
    h('div', { class: 'grow' },
      h('div', { class: 'ident' }, d.links.length ? tenantLogo({ product_key: d.links[0].product_key, tenant_id: d.links[0].tenant_id, name: s.company_name }) : null, h('h2', {}, s.company_name)), s.company_website ? h('div', { class: 'mono small' }, s.company_website) : null,
      h('p', { class: 'small' }, statusChip(s.status), ' ', s.is_baseline ? h('span', { class: 'chip note' }, 'Baseline') : null,
        ` Scanned ${when(s.created_at)}${s.source === 'import' ? ' in Restful' : s.source === 'request' ? `. ${s.industry_why || 'A platform asked for it.'}`.replace(/\.$/, '') : s.created_by_email ? ` by ${s.created_by_email}` : ''}.`,
        s.imported_at ? ` Brought in ${when(s.imported_at)}.` : '',
        s.approved_at ? ` Approved ${when(s.approved_at)}${s.approved_by_email ? ` by ${s.approved_by_email}` : ''}.` : '',
        s.withdrawn_at ? ` Withdrawn ${when(s.withdrawn_at)}: ${s.withdraw_reason}` : ''),
      h('p', { class: 'small' }, h('strong', {}, `Industry: ${industryName(s.profile_key)}. `),
        s.industry_source === 'operator' ? 'Chosen by an operator.' : `Detected (${s.industry_confidence} confidence): ${s.industry_why}`),
      r.why ? h('div', { class: 'notice warn' }, r.why) : null,
      s.google_pruned_at ? h('p', { class: 'small muted' }, `Google's details were removed ${day(s.google_pruned_at)}, as Google's terms ask; the score stays.`) : null,
      h('div', { class: 'toolbar' }, actions, h('span', { class: 'grow' }), again, againBtn), errBox,
      h('p', { class: 'small' }, h('a', { href: `?report=${s.id}`, id: 'toOnePager' }, 'The one-pager to print'), ' · ',
        h('a', { href: `?kickoff=${d.company.id}`, id: 'toKickoff' }, 'The kickoff report, with the social score'))));

  const cmp = d.baseline ? h('div', { class: 'panel' }, h('h2', {}, 'Since the baseline'),
    d.baseline.compare.comparable
      ? h('p', {}, `Baseline ${d.baseline.score ?? '–'} on ${day(d.baseline.created_at)}, now ${s.score ?? '–'}`, d.baseline.compare.delta != null ? ` (${d.baseline.compare.delta >= 0 ? '+' : ''}${d.baseline.compare.delta}).` : '.',
        d.baseline.compare.gained.length ? ` Gained: ${d.baseline.compare.gained.map((g) => g.label).join(', ')}.` : '', d.baseline.compare.lost.length ? ` Lost: ${d.baseline.compare.lost.map((g) => g.label).join(', ')}.` : '')
      : h('p', { class: 'muted' }, 'The baseline was scored under another industry or rubric, so the two aren\'t compared point for point.')) : null;

  const fixes = h('div', { class: 'panel' }, h('h2', {}, 'What would help most'), r.fixes.length
    ? h('ol', { class: 'fixes' }, r.fixes.slice(0, 5).map((c) => h('li', {}, h('strong', {}, c.label), ` (up to ${c.max - c.points} points). `, c.fix)))
    : h('p', { class: 'muted' }, 'Nothing checked is missing points.'));

  const checks = h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Check', 'Result', 'Points', 'What we saw'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, r.checks.map((c) => h('tr', {},
      h('td', {}, h('strong', {}, c.label), h('div', { class: 'small muted' }, r.pillars.find((p) => p.key === c.pillar).label)),
      h('td', {}, checkChip(c.state)), h('td', { class: 'num' }, c.state === 'unknown' || c.state === 'na' ? '' : `${c.points} / ${c.max}`), h('td', {}, c.detail || ''))))));

  const sources = h('div', { class: 'panel' }, h('h2', {}, 'What was read'), h('ul', { class: 'plain-list' },
    sourceLine('Google listing', f.google), sourceLine('Website', f.website), sourceLine('Speed test', f.speed), sourceLine('Local searches', f.search), sourceLine('Design grade', f.design)));

  const searches = f.search && f.search.state === 'read' ? h('div', { class: 'panel' }, h('h2', {}, 'Local searches'),
    h('p', { class: 'small muted' }, 'Places in Google\'s local list (the businesses on the map), not among the website links below it.',
      f.search.by === 'website' ? ' No Google listing links to this website, and only businesses with a listing can appear there. If it has one, scan it again by picking it under Find.' : ''),
    h('ul', { class: 'plain-list' }, f.search.queries.map((x) => h('li', {}, `"${x.q}": `, x.rank ? h('strong', {}, `#${x.rank}`) : h('span', { class: 'muted' }, 'not in the top 20')))),
    f.search.ahead && f.search.ahead.some((a) => a.name) ? h('p', { class: 'small muted' }, `Often ahead: ${f.search.ahead.filter((a) => a.name).map((a) => a.name).join(', ')}.`) : null) : null;

  const design = f.design && f.design.state === 'read' && Array.isArray(f.design.items) ? h('div', { class: 'panel' }, h('h2', {}, 'Design grade'),
    f.design.summary ? h('p', {}, f.design.summary) : null,
    h('ul', { class: 'plain-list' }, f.design.items.map((it) => h('li', {}, h('span', { class: `chip ${{ good: 'good', fair: 'warn', poor: 'bad' }[it.rating] || 'plain'}` }, it.rating), ' ',
      h('strong', {}, ((d.rubric && d.rubric.design.find((x) => x.key === it.key)) || { label: it.key }).label), `: ${it.reason}`)))) : null;

  body.replaceChildren(...[h('p', {}, h('a', { href: '/presence' }, 'All scans')), head, pillarsPanel(r), cmp, await resultsPanel(d.scan.company_id), fixes,
    h('section', { 'aria-labelledby': 'checks-title' }, h('h2', { id: 'checks-title', class: 'section-title' }, 'Every check'), checks),
    h('div', { class: 'grid' }, sources, searches, design), trendPanel(d), socialPanel(d), await linksPanel(d)].filter(Boolean));
  body.querySelectorAll('.meter .fill').forEach((el) => { el.style.width = `${el.dataset.pct}%`; });
}

/* ---------------- over time: the scheduled rescans (D15, D37) ---------------- */

const SOURCE_LABEL = { console: 'Scan', request: 'Asked for by a platform', monthly: 'Scheduled rescan', import: 'Brought in from Restful' };
const EVERY = [['off', 'Never'], ['weekly', 'Every week (Mondays)'], ['monthly', 'Every month (the 1st)'], ['quarterly', 'Every 3 months']];

function trendPanel(d) {
  const t = d.trend; const c = d.company;
  const errBox = h('p', { class: 'err', role: 'alert', hidden: true });
  const auto = h('input', { type: 'checkbox', checked: c.auto_approve_monthly });
  auto.addEventListener('change', async () => {
    errBox.hidden = true;
    const want = auto.checked;
    auto.disabled = true;
    try { await apiFetch(`/api/presence/companies/${c.id}/auto-approve`, { method: 'PUT', body: { on: want } }); }
    catch (e) { auto.checked = !want; err(errBox, e); }
    finally { auto.disabled = false; }
  });
  const every = h('select', { id: 'rescanEvery', 'aria-label': 'Scan again' }, EVERY.map(([k, label]) => h('option', { value: k, selected: k === c.rescan_every }, label)));
  every.addEventListener('change', async () => {
    errBox.hidden = true;
    every.disabled = true;
    try { await apiFetch(`/api/presence/companies/${c.id}/schedule`, { method: 'PUT', body: { every: every.value } }); await showScan(d.scan.id); }
    catch (e) { every.value = c.rescan_every; every.disabled = false; err(errBox, e); }
  });
  const next = c.rescan_every === 'off' ? 'Not scanned again on its own.'
    : t.next_rescan === null ? 'Make a scan the baseline to start the scheduled rescans.'
      : t.next_rescan === 'due' ? 'A rescan is due and runs in the next morning\'s rescans (09:00 UTC).'
        : `Next rescan: ${new Date(t.next_rescan).toLocaleDateString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' })}.`;
  const max = 100;
  return h('div', { class: 'panel', 'aria-labelledby': 'trend-title' }, h('h2', { id: 'trend-title' }, 'Over time'),
    h('div', { class: 'row' }, h('label', { class: 'field' }, 'Scan again', every)),
    h('p', { class: 'small' }, next, t.change != null ? h('strong', {}, ` Since the baseline: ${t.change >= 0 ? '+' : ''}${t.change}.`) : ''),
    t.points.length ? h('ol', { class: 'trend' }, t.points.map((p) => h('li', { class: p.id === String(d.scan.id) ? 'here' : '' },
      h('a', { href: `?scan=${p.id}`, class: 'trend-day' }, day(p.created_at)),
      h('span', { class: 'meter', role: 'img', 'aria-label': p.score == null ? 'Too little to score' : `Score ${p.score}` },
        h('span', { class: `fill ${bandClass(p.score)}`, 'data-pct': p.score == null ? 0 : Math.round((100 * p.score) / max) })),
      h('span', { class: 'num' }, p.score == null ? '–' : String(p.score)),
      h('span', { class: 'small muted' }, `${SOURCE_LABEL[p.source] || p.source}${p.baseline ? ' · baseline' : ''}`), statusChip(p.status))))
      : h('p', { class: 'muted' }, 'No scans scored this way yet.'),
    t.older ? h('p', { class: 'small muted' }, `${t.older} other scan${t.older === 1 ? ' was' : 's were'} scored under another industry or older rules and ${t.older === 1 ? 'isn\'t' : 'aren\'t'} drawn here.`) : null,
    h('label', { class: 'check-row' }, auto, h('span', {}, h('strong', {}, 'Approve this business\'s scheduled rescans automatically. '),
      'Off: each rescan waits as a draft for you. On: a rescan with a score is approved as soon as it runs, and linked platforms show it.')),
    errBox);
}

/* ---------------- the social deep-dive (D14) ---------------- */

const SOCIAL_STATE = { read: 'Read by the AI', off: 'AI switched off', not_configured: 'AI not connected', budget: 'AI budget used up', budget_small: 'AI budget set too low', refused: 'AI declined', bad: 'Unreadable AI answer', unreachable: 'AI didn\'t answer', none: 'No posts to read' };

function socialPanel(d) {
  const c = d.company;
  const errBox = h('p', { class: 'err', role: 'alert', hidden: true });
  const file = h('input', { type: 'file', accept: '.csv,text/csv', 'aria-label': 'Meta Business Suite export (CSV)', required: true });
  const followers = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'e.g. 1,240', 'aria-label': 'Followers on the Page' });
  const today = new Date().toISOString().slice(0, 10);
  const through = h('input', { type: 'date', max: today, 'aria-label': 'Last day to read' });
  const span = h('p', { class: 'small muted', role: 'status' });
  const saySpan = () => {
    const last = through.value || today;
    const first = new Date(Date.parse(`${last}T00:00:00Z`) - 89 * 86_400_000).toISOString().slice(0, 10);
    span.textContent = `Reads ${dayOnly(first)} to ${dayOnly(last)}. Export those days.${d.social.some((r) => r.kind === 'kickoff' && r.status !== 'withdrawn' && r.score != null) ? '' : ' The first reading with a score is kept as the kickoff.'}`;
  };
  through.addEventListener('input', saySpan);
  saySpan();
  const go = h('button', { class: 'btn primary', type: 'submit', disabled: !status.enabled }, 'Read the posts');
  const form = h('form', { class: 'form' },
    h('div', { class: 'row' }, h('label', { class: 'field grow' }, 'Posts export (CSV)', file, h('span', { class: 'hint' }, 'Meta Business Suite > Insights > Content > Export data.')),
      h('label', { class: 'field' }, 'Last day to read', through, h('span', { class: 'hint' }, 'Empty for today. For a kickoff, the day before the marketing began.')),
      h('label', { class: 'field' }, 'Followers', followers, h('span', { class: 'hint' }, 'From the Page. Optional.'))),
    span,
    h('div', { class: 'toolbar' }, go, h('span', { class: 'small muted' }, `Scored as a ${industryName(c.industry).toLowerCase()}. Saved as a draft; the file itself isn't kept.`)), errBox);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    errBox.hidden = true;
    const f = file.files && file.files[0];
    if (!f) { err(errBox, new Error('Choose the CSV file you exported from Meta Business Suite.')); return; }
    withBtn(go, 'Reading…', async () => {
      try {
        const csv = await f.text();
        const r = await apiFetch(`/api/presence/companies/${c.id}/social`, { method: 'POST', body: { csv, followers: followers.value.trim(), through: through.value } });
        location.assign(`?social=${r.id}`);
      } catch (x) { err(errBox, x); }
    });
  });
  return h('div', { class: 'panel', 'aria-labelledby': 'social-title' }, h('h2', { id: 'social-title' }, 'Social posts'),
    h('p', { class: 'small muted' }, 'How often the business posts, whether people react, and whether the posts invite people in or only show the business. Kept beside the Presence Score, never in it.'),
    d.social.length ? h('ul', { class: 'plain-list' }, d.social.map((r) => h('li', {},
      h('a', { href: `?social=${r.id}` }, day(r.created_at)), ` · ${r.kind === 'kickoff' ? 'Kickoff' : 'Recheck'} · `,
      r.score == null ? h('span', { class: 'muted' }, 'Too little to score') : h('span', { class: `chip ${bandClass(r.score)}` }, String(r.score)), ' ', statusChip(r.status))))
      : h('p', { class: 'muted' }, 'No posts read yet.'),
    form);
}

async function showSocial(id) {
  const v = await apiFetch(`/api/presence/social/${encodeURIComponent(id)}`);
  const errBox = h('p', { class: 'err', role: 'alert', hidden: true });
  const act = (label, busy, path, bodyFn, ask) => {
    const b = h('button', { class: `btn ${label === 'Approve' ? 'primary' : ''}`, type: 'button' }, label);
    b.addEventListener('click', async () => {
      errBox.hidden = true;
      const payload = bodyFn ? await bodyFn() : {};
      if (payload === null) return;
      if (ask && !(await confirmDialog(ask[0], ask[1], label))) return;
      await withBtn(b, busy, async () => {
        try { await apiFetch(`/api/presence/social/${v.id}/${path}`, { method: 'POST', body: payload }); await showSocial(id); } catch (e) { err(errBox, e); }
      });
    });
    return b;
  };
  const actions = [];
  if (v.status === 'draft' && v.score != null) actions.push(act('Approve', 'Approving…', 'approve', null, ['Approve this reading?', 'Platforms whose tenant is linked to this business will be able to show it this social score.']));
  if (v.status !== 'withdrawn') actions.push(act('Withdraw', 'Withdrawing…', 'withdraw', async () => { const reason = await withdrawDialog('reading'); return reason ? { reason } : null; }));

  const head = h('div', { class: 'panel score-head' },
    h('div', { class: `score-ring ${bandClass(v.score)}` }, h('span', { class: 'score-num' }, v.score == null ? '–' : String(v.score)), h('span', { class: 'small' }, v.level || 'Not scored')),
    h('div', { class: 'grow' },
      h('h2', {}, `${v.company_name}: social posts`),
      h('p', { class: 'small' }, statusChip(v.status), ' ', h('span', { class: 'chip note' }, v.kind === 'kickoff' ? 'Kickoff' : 'Recheck'),
        ` Read ${when(v.created_at)}${v.created_by_email ? ` by ${v.created_by_email}` : ''}.`,
        v.approved_at ? ` Approved ${when(v.approved_at)}${v.approved_by_email ? ` by ${v.approved_by_email}` : ''}.` : '',
        v.withdrawn_at ? ` Withdrawn ${when(v.withdrawn_at)}: ${v.withdraw_reason}` : ''),
      h('p', { class: 'small' }, `${v.posts} post${v.posts === 1 ? '' : 's'} in the ${v.through_day ? `${v.window_days} days to ${dayOnly(v.through_day)}` : `last ${v.window_days} days`}`, v.followers != null ? `, ${Number(v.followers).toLocaleString()} followers` : ', followers not given',
        `. Scored as a ${String(v.profile_label).toLowerCase()}. `, h('strong', {}, `${SOCIAL_STATE[v.ai.state] || v.ai.state}.`), v.ai.why ? ` ${v.ai.why}` : ''),
      v.ai.state === 'budget_small' ? h('div', { class: 'notice warn', id: 'budgetSmall' }, `SXC_PRESENCE_AI_CENTS on the server is ${status.budgetCents}, which is $${(status.budgetCents / 100).toFixed(2)} a month. It is counted in cents: 2500 is $25. Raise or remove it, then read the export again.`) : null,
      v.score == null ? h('div', { class: 'notice warn' }, `Only ${v.checked_points} of 100 points could be checked, too few to score.${v.kind === 'kickoff' && v.status !== 'withdrawn' ? ' The next reading takes its place as the kickoff.' : ''}`) : null,
      h('div', { class: 'toolbar' }, actions), errBox));

  const parts = h('div', { class: 'pillars' }, v.parts.map((p) => {
    const pct = p.checked ? Math.round((100 * p.earned) / p.checked) : null;
    return h('div', { class: 'pillar' }, h('div', { class: 'pillar-head' }, h('strong', {}, p.label), h('span', { class: 'muted small' }, pct == null ? 'Not checked' : `${p.earned} of ${p.checked}`)),
      h('div', { class: 'meter', role: 'img', 'aria-label': pct == null ? `${p.label}: not checked` : `${p.label}: ${pct}%` }, h('span', { class: `fill ${bandClass(pct)}`, 'data-pct': pct == null ? 0 : pct })));
  }));

  const cmp = v.compare ? h('div', { class: 'panel' }, h('h2', {}, 'Since the kickoff'),
    h('p', {}, `Kickoff ${v.compare.kickoff_score} ${v.compare.kickoff_through ? `for the days to ${dayOnly(v.compare.kickoff_through)}` : `on ${day(v.compare.kickoff_at)}`}, now ${v.score} (${v.compare.delta >= 0 ? '+' : ''}${v.compare.delta}).`),
    h('ul', { class: 'plain-list' }, v.compare.parts.map((p) => h('li', {}, h('strong', {}, `${p.label}: `), p.before == null || p.after == null ? 'not compared' : `${p.before}% to ${p.after}%`)))) : null;

  const fixes = h('div', { class: 'panel' }, h('h2', {}, 'What would help most'), v.fixes.length
    ? h('ol', { class: 'fixes' }, v.fixes.map((c) => h('li', {}, h('strong', {}, c.label), ` (up to ${c.max - c.points} points). `, c.fix)))
    : h('p', { class: 'muted' }, 'Nothing checked is missing points.'));

  const checks = h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Check', 'Result', 'Points', 'What we saw'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, v.checks.map((c) => h('tr', {},
      h('td', {}, h('strong', {}, c.label), h('div', { class: 'small muted' }, (v.parts.find((p) => p.key === c.part) || { label: c.part }).label)),
      h('td', {}, checkChip(c.state)), h('td', { class: 'num' }, c.state === 'unknown' ? '' : `${c.points} / ${c.max}`), h('td', {}, c.detail || ''))))));

  const sorted = v.mix.reduce((a, m) => a + m.count, 0);
  const mix = h('div', { class: 'panel' }, h('h2', {}, 'What the posts are about'), sorted
    ? h('ul', { class: 'plain-list' }, v.mix.filter((m) => m.count).sort((a, b) => b.count - a.count).map((m) => h('li', {},
      h('span', { class: `chip ${m.group === 'invites' ? 'good' : 'plain'}` }, m.group === 'invites' ? 'Invites in' : 'Shows'), ' ', h('strong', {}, m.label), ` · ${m.count}`)))
    : h('p', { class: 'muted' }, 'The posts weren\'t sorted (see the AI line above).'));

  const best = h('div', { class: 'panel' }, h('h2', {}, 'Posts people reacted to most'), v.best.length
    ? h('ol', { class: 'plain-list' }, v.best.map((b) => h('li', {}, h('div', { class: 'small muted' }, `${day(b.day)} · ${b.engaged} reactions, comments and shares${b.category_label ? ` · ${b.category_label}` : ''}`),
      h('p', {}, b.text || '(no words)'), b.reason ? h('p', { class: 'small muted' }, b.reason) : null)))
    : h('p', { class: 'muted' }, 'The export has no reaction counts.'));

  body.replaceChildren(...[h('p', {}, h('a', { href: '/presence' }, 'All scans'), ' · ', h('a', { href: `?company=${v.company_id}` }, `${v.company_name}'s latest scan`),
    ' · ', h('a', { href: `?kickoff=${v.company_id}`, id: 'toKickoff' }, 'The kickoff report to print')), head, parts, cmp, fixes,
    h('section', { 'aria-labelledby': 'schecks-title' }, h('h2', { id: 'schecks-title', class: 'section-title' }, 'Every check'), checks),
    h('div', { class: 'grid' }, mix, best)].filter(Boolean));
  body.querySelectorAll('.meter .fill').forEach((el) => { el.style.width = `${el.dataset.pct}%`; });
}

async function showCompany(companyId) {
  const { scans } = await apiFetch(`/api/presence/scans?company=${encodeURIComponent(companyId)}`);
  if (!scans.length) { body.replaceChildren(h('p', {}, h('a', { href: '/presence' }, 'All scans')), h('div', { class: 'panel empty' }, 'This business has no scans.')); return; }
  location.replace(`?scan=${scans[0].id}`);
}

async function linksPanel(d) {
  const s = d.scan;
  const errBox = h('p', { class: 'err', role: 'alert', hidden: true });
  const { products } = await apiFetch('/api/overview');
  const plats = products.filter((p) => p.data_scope === 'directory');
  const prod = h('select', { 'aria-label': 'Platform' }, plats.map((p) => h('option', { value: p.key }, p.name)));
  // The tenant is picked from what SimplexCore has read of the platform (D20). A read that failed or never ran is said
  // so, and the id can still be typed; "Other" opens the typed field when the tenant isn't in the list yet.
  const OTHER = '__other__';
  const pick = h('select', { 'aria-label': 'Tenant' });
  const typed = h('input', { type: 'text', 'aria-label': 'Tenant id', placeholder: 'Tenant id' });
  const note = h('p', { class: 'small muted', hidden: true });
  const linkedIds = (key) => d.links.filter((l) => l.product_key === key).map((l) => l.tenant_id);
  const showTyped = (on) => { typed.hidden = !on; if (on) typed.focus(); };
  let seq = 0;
  const fill = async () => {
    const my = ++seq;
    const plat = plats.find((p) => p.key === prod.value);
    pick.disabled = true; pick.hidden = false; typed.hidden = true; note.hidden = true;
    pick.replaceChildren(h('option', { value: '' }, 'Loading tenants…'));
    let tenants = null; let run = null; let readError = null;
    try {
      const r = await apiFetch(`/api/tenants?product=${encodeURIComponent(prod.value)}`);
      tenants = r.tenants; run = r.runs.find((x) => x.product_key === prod.value) || null;
    } catch (e) { readError = (e && e.message) || 'the request failed'; }
    if (my !== seq) return;
    const c = tenantChoices({ productName: plat ? plat.name : prod.value, tenants, run, readError, linkedIds: linkedIds(prod.value) });
    note.textContent = c.note || ''; note.hidden = !c.note; note.className = c.tone === 'warn' ? 'small warn-text' : 'small muted';
    if (c.mode === 'list') {
      pick.replaceChildren(h('option', { value: '' }, 'Choose a tenant'), ...c.options.map((o) => h('option', { value: o.value }, o.label)),
        h('option', { value: OTHER }, 'Other: type the id'));
      pick.disabled = false; typed.value = '';
    } else {
      pick.hidden = true; typed.hidden = false;
    }
  };
  pick.addEventListener('change', () => { errBox.hidden = true; showTyped(pick.value === OTHER); });
  prod.addEventListener('change', fill);
  if (plats.length) fill();
  const chosen = () => (!pick.hidden && pick.value !== OTHER ? pick.value : typed.value.trim());
  const link = h('button', { class: 'btn', type: 'button' }, 'Link');
  link.addEventListener('click', () => withBtn(link, 'Linking…', async () => {
    errBox.hidden = true;
    if (!chosen()) { err(errBox, new Error(pick.hidden || pick.value === OTHER ? 'Type the tenant id first.' : 'Choose a tenant first.')); return; }
    try { await apiFetch(`/api/presence/links/${encodeURIComponent(prod.value)}/${encodeURIComponent(chosen())}`, { method: 'PUT', body: { companyId: s.company_id } }); await showScan(s.id); } catch (e) { err(errBox, e); }
  }));
  return h('div', { class: 'panel' }, h('h2', {}, 'Platform tenants'),
    h('p', { class: 'small muted' }, 'A linked tenant\'s platform can show it this business\'s latest approved scan through its feed. OwnHealth is never linked.'),
    d.links.length ? h('ul', { class: 'plain-list' }, d.links.map((l) => {
      const un = h('button', { class: 'btn ghost', type: 'button' }, 'Unlink');
      un.addEventListener('click', async () => {
        if (!(await confirmDialog('Unlink this tenant?', `${l.product_name} will stop showing ${s.company_name}'s score to ${l.tenant_name || l.tenant_id}.`, 'Unlink'))) return;
        await withBtn(un, 'Unlinking…', async () => {
          try { await apiFetch(`/api/presence/links/${encodeURIComponent(l.product_key)}/${encodeURIComponent(l.tenant_id)}`, { method: 'DELETE', body: {} }); await showScan(s.id); } catch (e) { err(errBox, e); }
        });
      });
      return h('li', { class: 'row' }, h('div', { class: 'grow' }, tenantId({ product_key: l.product_key, tenant_id: l.tenant_id, name: l.tenant_name }, { sub: [l.product_name, l.tenant_name ? h('span', { class: 'mono' }, ` ${l.tenant_id}`) : null] })), un);
    })) : h('p', { class: 'muted' }, 'Not linked to any tenant.'),
    plats.length ? h('div', { class: 'row' }, prod, h('div', { class: 'grow' }, pick, typed), link) : null, note, errBox);
}

if (body) {
  try {
    [status] = await Promise.all([apiFetch('/api/presence/status'), loadLogos()]);
    const qs = new URLSearchParams(location.search);
    if (qs.get('report')) await showReport(body, qs.get('report'), qs.get('brand'));
    else if (qs.get('kickoff')) await showKickoff(body, qs.get('kickoff'), qs.get('brand'));
    else if (qs.get('scan')) await showScan(qs.get('scan'));
    else if (qs.get('social')) await showSocial(qs.get('social'));
    else if (qs.get('company')) await showCompany(qs.get('company'));
    else await showList();
  } catch (e) { showLoadError(body, e); }
}
