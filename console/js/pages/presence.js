// The Presence Score (D11): scan any business, read its report, approve it for the platforms, and link it to a tenant.
// A list of scans, and one scan's report at ?scan=<id>.
import { initPage, showLoadError } from '../shell.js';
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { withBtn } from '../btn.js';
import { day, when } from '../format.js';
import { confirmDialog } from '../dialog.js';

let body;
try { ({ body } = await initPage('presence')); } catch { /* signing in */ }

const STATUS = { draft: ['note', 'Draft'], approved: ['good', 'Approved'], withdrawn: ['plain', 'Withdrawn'] };
const statusChip = (s) => { const [c, t] = STATUS[s] || ['plain', s]; return h('span', { class: `chip ${c}` }, t); };
const CHECK = { pass: ['good', 'Yes'], partial: ['warn', 'Partly'], fail: ['bad', 'No'], unknown: ['plain', 'Not checked'], na: ['plain', 'Doesn\'t apply'] };
const checkChip = (s) => { const [c, t] = CHECK[s] || ['plain', s]; return h('span', { class: `chip ${c}` }, t); };
const bandClass = (score) => (score == null ? 'plain' : score >= 80 ? 'good' : score >= 70 ? 'warn' : 'bad');
const SOURCE_WORDS = { read: 'Read', none: 'Not given', not_configured: 'Not connected on this server', off: 'Switched off', unreachable: 'Couldn\'t be read',
  absent: 'None of its own', not_found: 'Not found', budget: 'This month\'s budget is used up', refused: 'Declined', bad: 'Unreadable answer' };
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
    if (!status.design) out.push(h('div', { class: 'notice note' }, h('strong', {}, 'The design grade is off. '), 'Add SXC_AI_KEY on the server to grade each home page\'s design from its screenshots.'));
    else if (status.spentCents != null && status.spentCents >= status.budgetCents) out.push(h('div', { class: 'notice warn' }, `This month's design-grade budget ($${(status.budgetCents / 100).toFixed(2)}) is used up. Scans still run without the design grade.`));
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

async function showList() {
  const list = h('div');
  const load = async (search = '') => {
    const { scans } = await apiFetch(`/api/presence/scans${search ? `?q=${encodeURIComponent(search)}` : ''}`);
    list.replaceChildren(scans.length ? h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Business', 'Industry', 'Score', 'Status', 'Scanned'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, scans.map((s) => h('tr', {},
        h('td', {}, h('a', { href: `?scan=${s.id}` }, s.company_name), s.company_website ? h('div', { class: 'small muted mono' }, s.company_website) : null),
        h('td', {}, industryName(s.profile_key), s.industry_source === 'operator' ? h('div', { class: 'small muted' }, 'chosen') : null),
        h('td', { class: 'num' }, s.score == null ? h('span', { class: 'muted' }, 'Too little to score') : h('span', { class: `chip ${bandClass(s.score)}` }, `${s.score}`)),
        h('td', {}, statusChip(s.status), s.is_baseline ? h('div', { class: 'small muted' }, 'Baseline') : null, s.links ? h('div', { class: 'small muted' }, `Linked to ${s.links} tenant${s.links === 1 ? '' : 's'}`) : null),
        h('td', {}, day(s.created_at)))))))
      : h('div', { class: 'panel empty' }, search ? `No scan matches "${search}".` : 'No business has been scanned yet. Scan one above.'));
  };
  const box = h('input', { type: 'search', placeholder: 'Search scans by name or website', 'aria-label': 'Search scans' });
  let t;
  box.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => load(box.value.trim()).catch((e) => showLoadError(list, e)), 250); });
  body.replaceChildren(...setupNotices(), scanForm((id) => { location.assign(`?scan=${id}`); }),
    h('section', { 'aria-labelledby': 'scans-title' }, h('h2', { id: 'scans-title', class: 'section-title' }, 'Scans'), h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, box)), list));
  await load();
}

/* ---------------- one scan's report ---------------- */

function withdrawDialog() {
  return new Promise((resolve) => {
    const input = h('textarea', { name: 'reason', rows: 3, required: true, minlength: 3, maxlength: 500 });
    const go = h('button', { class: 'btn primary', type: 'submit' }, 'Withdraw');
    const form = h('form', { class: 'form' }, h('label', { class: 'field' }, 'Why is it withdrawn?', input, h('span', { class: 'hint' }, 'Kept on record with the scan. A platform stops showing it.')),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => { dlg.close(); } }, 'Cancel'), go));
    const dlg = h('dialog', { 'aria-labelledby': 'wd-title' }, h('h2', { id: 'wd-title' }, 'Withdraw this scan'), form);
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
  if (s.status !== 'withdrawn') actions.push(s.is_baseline ? act('Clear baseline', 'Saving…', 'unbaseline') : act('Make baseline', 'Saving…', 'baseline'));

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
      h('h2', {}, s.company_name), s.company_website ? h('div', { class: 'mono small' }, s.company_website) : null,
      h('p', { class: 'small' }, statusChip(s.status), ' ', s.is_baseline ? h('span', { class: 'chip note' }, 'Baseline') : null,
        ` Scanned ${when(s.created_at)}${s.created_by_email ? ` by ${s.created_by_email}` : ''}.`,
        s.approved_at ? ` Approved ${when(s.approved_at)}${s.approved_by_email ? ` by ${s.approved_by_email}` : ''}.` : '',
        s.withdrawn_at ? ` Withdrawn ${when(s.withdrawn_at)}: ${s.withdraw_reason}` : ''),
      h('p', { class: 'small' }, h('strong', {}, `Industry: ${industryName(s.profile_key)}. `),
        s.industry_source === 'operator' ? 'Chosen by an operator.' : `Detected (${s.industry_confidence} confidence): ${s.industry_why}`),
      r.why ? h('div', { class: 'notice warn' }, r.why) : null,
      s.google_pruned_at ? h('p', { class: 'small muted' }, `Google's details were removed ${day(s.google_pruned_at)}, as Google's terms ask; the score stays.`) : null,
      h('div', { class: 'toolbar' }, actions, h('span', { class: 'grow' }), again, againBtn), errBox));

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
    h('ul', { class: 'plain-list' }, f.search.queries.map((x) => h('li', {}, `"${x.q}": `, x.rank ? h('strong', {}, `#${x.rank}`) : h('span', { class: 'muted' }, 'not in the top 20')))),
    f.search.ahead && f.search.ahead.some((a) => a.name) ? h('p', { class: 'small muted' }, `Often ahead: ${f.search.ahead.filter((a) => a.name).map((a) => a.name).join(', ')}.`) : null) : null;

  const design = f.design && f.design.state === 'read' && Array.isArray(f.design.items) ? h('div', { class: 'panel' }, h('h2', {}, 'Design grade'),
    f.design.summary ? h('p', {}, f.design.summary) : null,
    h('ul', { class: 'plain-list' }, f.design.items.map((it) => h('li', {}, h('span', { class: `chip ${{ good: 'good', fair: 'warn', poor: 'bad' }[it.rating] || 'plain'}` }, it.rating), ' ',
      h('strong', {}, ((d.rubric && d.rubric.design.find((x) => x.key === it.key)) || { label: it.key }).label), `: ${it.reason}`)))) : null;

  body.replaceChildren(...[h('p', {}, h('a', { href: '/presence' }, 'All scans')), head, pillarsPanel(r), cmp, fixes,
    h('section', { 'aria-labelledby': 'checks-title' }, h('h2', { id: 'checks-title', class: 'section-title' }, 'Every check'), checks),
    h('div', { class: 'grid' }, sources, searches, design), await linksPanel(d)].filter(Boolean));
  body.querySelectorAll('.meter .fill').forEach((el) => { el.style.width = `${el.dataset.pct}%`; });
}

async function linksPanel(d) {
  const s = d.scan;
  const errBox = h('p', { class: 'err', role: 'alert', hidden: true });
  const { products } = await apiFetch('/api/overview');
  const plats = products.filter((p) => p.data_scope === 'directory');
  const prod = h('select', { 'aria-label': 'Platform' }, plats.map((p) => h('option', { value: p.key }, p.name)));
  const tenant = h('input', { type: 'text', 'aria-label': 'Tenant id', placeholder: 'Tenant id', list: 'tenant-ids' });
  const ids = h('datalist', { id: 'tenant-ids' });
  const fill = async () => {
    try { const { tenants } = await apiFetch(`/api/tenants?product=${encodeURIComponent(prod.value)}`); ids.replaceChildren(...tenants.map((t) => h('option', { value: t.tenant_id }, t.name))); } catch { ids.replaceChildren(); }
  };
  prod.addEventListener('change', fill);
  if (plats.length) fill();
  const link = h('button', { class: 'btn', type: 'button' }, 'Link');
  link.addEventListener('click', () => withBtn(link, 'Linking…', async () => {
    errBox.hidden = true;
    try { await apiFetch(`/api/presence/links/${encodeURIComponent(prod.value)}/${encodeURIComponent(tenant.value.trim())}`, { method: 'PUT', body: { companyId: s.company_id } }); await showScan(s.id); } catch (e) { err(errBox, e); }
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
      return h('li', { class: 'row' }, h('span', { class: 'grow' }, h('strong', {}, l.product_name), ` · ${l.tenant_name || ''} `, h('span', { class: 'mono small' }, l.tenant_id)), un);
    })) : h('p', { class: 'muted' }, 'Not linked to any tenant.'),
    plats.length ? h('div', { class: 'row' }, prod, h('div', { class: 'grow' }, tenant), ids, link) : null, errBox);
}

if (body) {
  try {
    status = await apiFetch('/api/presence/status');
    const id = new URLSearchParams(location.search).get('scan');
    if (id) await showScan(id); else await showList();
  } catch (e) { showLoadError(body, e); }
}
