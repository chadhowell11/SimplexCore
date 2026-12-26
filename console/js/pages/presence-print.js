// The printed Presence reports (D24): a scan's one-pager (?report=<scan>) and a business's kickoff report
// (?kickoff=<company>), each in the brand of the platform selling to it, laid out to print or save as a PDF.
// Ported from Restful's console (presenceView.js customerView, kickoffView.js, reportBrandHead/Foot; D330, D335, D338,
// D341, D342, D343). The page is a sheet of paper on screen in either theme; the console's frame and the toolbar never
// print. Every word about the seller and every point it makes come from the API (lib/logic/presence/sellers.js).
import { h } from '../dom.js';
import { apiFetch } from '../api.js';
import { icon, brandMark } from '../icons.js';
import { showLoadError } from '../shell.js';

const longDay = (iso) => new Intl.DateTimeFormat('en-US', { dateStyle: 'long' }).format(new Date(iso));
const fmtDay = (d) => new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const areaScore = (earned, of) => (of ? Math.round((100 * earned) / of) : null);
const counted = (c) => c.state !== 'unknown' && c.state !== 'na';
const RATING_WORDS = { good: 'Good', fair: 'Fair', poor: 'Poor' };
const scaleLine = (scale) => scale.map((g, i) => (i === 0 ? `${g.from}+ ${g.label}` : g.from === 0 ? `below ${scale[i - 1].from} ${g.label}` : `${g.from}–${scale[i - 1].from - 1} ${g.label}`)).join(' · ');
const levelOf = (scale, score) => (score == null ? null : scale.find((g) => score >= g.from) || null);

/** Paint what CSP lets us set only from script: a gauge's share and a bar's width. @param {Element} root */
function paint(root) {
  root.querySelectorAll('[data-pct]').forEach((el) => { el.style.width = `${el.dataset.pct}%`; });
  root.querySelectorAll('[data-gauge]').forEach((el) => { el.style.setProperty('--rp-pct', el.dataset.gauge); });
}

/** The score in a ring with its level, or "Not enough to score". */
function gauge(score, band, level) {
  if (score == null) return h('div', { class: 'rp-gauge none' }, h('b', {}, '–'), h('small', {}, 'Not enough to score'));
  return h('div', { class: `rp-gauge ${band || ''}`, 'data-gauge': String(score), 'data-score': String(score) }, h('b', {}, String(score)), h('small', {}, `of 100 · ${level || ''}`));
}
const bar = (earned, of, label) => h('div', { class: 'rp-bar', role: 'img', 'aria-label': label || `${earned} of ${of} points` }, h('span', { 'data-pct': String(of ? Math.round((100 * earned) / of) : 0) }));

/** The seller's band across the top, the report's title, and who it is prepared for (D342's layout). */
function brandHead(seller, title, forName) {
  const logo = seller.logo
    ? h('span', { class: `rp-logo ${seller.logo.kind}` }, h('img', { src: seller.logo.src, alt: seller.logo.alt }), seller.logo.kind === 'mark' ? h('b', { class: 'rp-name' }, seller.name) : null)
    : h('span', { class: 'rp-logo' }, seller.key === 'simplexit' ? brandMark('rp-mark') : null, h('b', { class: 'rp-name' }, seller.name));
  return h('header', { class: 'rp-head', 'data-seller': seller.key },
    h('div', { class: 'rp-band' }, logo, h('p', { class: 'rp-title' }, title)),
    h('div', { class: 'rp-for' }, h('span', { class: 'rp-for-label' }, 'Prepared for'), h('span', { class: 'rp-for-name' }, forName)));
}
/** The seller's foot: its name and domain, and the line given (the rules version). */
const brandFoot = (seller, line) => h('footer', { class: 'rp-foot' },
  h('span', {}, h('b', {}, seller.name), seller.domain ? ` · ${seller.domain}` : ''), h('span', { class: 'rp-muted' }, line));

/** Apply the seller's colours to the sheet. CSSOM, which CSP allows (no style attribute). */
function sheet(seller, ...children) {
  const el = h('article', { class: 'rp-sheet', id: 'rpSheet' }, ...children);
  el.style.setProperty('--rp-band', seller.band.bg); el.style.setProperty('--rp-band-fg', seller.band.fg);
  el.style.setProperty('--rp-rule', seller.band.rule); el.style.setProperty('--rp-paper', seller.paper); el.style.setProperty('--rp-ink', seller.ink);
  paint(el);
  return el;
}

/** The toolbar above the sheet (never printed): back, the brand picker, print. */
function toolbar(back, brands, current, onBrand, notes) {
  const pick = h('select', { 'aria-label': 'Brand', id: 'rpBrand' }, brands.map((b) => h('option', { value: b.key, selected: b.key === current }, b.name)));
  pick.addEventListener('change', () => onBrand(pick.value));
  const print = h('button', { class: 'btn primary', type: 'button', id: 'rpPrint' }, icon('print'), h('span', { class: 'label' }, 'Print or save as PDF'));
  print.addEventListener('click', () => window.print());
  return h('div', { class: 'no-print stack' },
    h('div', { class: 'toolbar' }, back, h('span', { class: 'grow' }), h('label', { class: 'rp-pick' }, h('span', { class: 'small muted' }, 'Brand'), pick), print),
    notes.filter(Boolean));
}

const setBrand = (k) => { const u = new URL(location.href); u.searchParams.set('brand', k); location.assign(u); };

/* ---------------- the one-pager ---------------- */

function designList(items) {
  return h('ul', { class: 'rp-design' }, items.map((it) => h('li', { 'data-design-item': it.key },
    h('span', { class: `rp-chip ${it.rating}` }, RATING_WORDS[it.rating] || it.rating), h('b', {}, it.label), ' ', h('span', { class: 'rp-muted' }, it.reason))));
}

function searchPanel(s, people) {
  if (!s.search) return null;
  const top = s.search.queries.filter((q) => q.rank != null && q.rank <= 3).length;
  const named = s.search.ahead.map((a) => a.name).filter((n) => n && !/^ChIJ/.test(n));
  const more = s.search.ahead.length - named.length;
  return h('section', { class: 'rp-panel', id: 'rpSearch' }, h('h2', {}, 'Where you show up on Google'),
    h('p', { class: 'rp-muted' }, `Your place in Google's list for ${s.search.queries.length} searches ${people} nearby would make. You're in the top 3, the ones most of them choose from, for ${top} of them.`),
    s.search.no_listing ? h('p', {}, h('b', {}, 'We found no Google listing that links to your website. '), 'Only businesses with a listing can appear in this list. A Google Business Profile is free.') : null,
    h('table', { class: 'rp-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Search'), h('th', {}, 'Place'))),
      h('tbody', {}, s.search.queries.map((q) => h('tr', { 'data-query': q.q }, h('td', {}, `"${q.q}"`),
        h('td', {}, q.rank == null ? h('span', { class: 'rp-pill bad' }, 'Not in the first 20') : h('span', { class: `rp-pill ${q.rank <= 3 ? 'good' : 'fair'}` }, `${q.rank}${q.rank <= 3 ? ' · top 3' : ''}`)))))),
    named.length ? h('p', {}, h('b', {}, 'Listed ahead of you: '), named.join(', ') + (more ? ` and ${more} more` : '')) : null);
}

function strategyPanel(points, title, id) {
  if (!points.length) return null;
  return h('section', { class: 'rp-panel', id }, h('h2', {}, title),
    h('ul', { class: 'rp-strategy' }, points.map((p) => h('li', { 'data-strategy': p.key }, h('b', {}, p.title), h('span', {}, p.body)))));
}

function onePager(d) {
  const s = d.scan; const ind = d.industry; const scale = d.rubric.scale;
  const level = levelOf(scale, s.score);
  const areas = h('section', { class: 'rp-panel', id: 'rpAreas' }, h('h2', {}, 'What we looked at'),
    h('div', { class: 'rp-areas' }, d.rubric.pillars.map((def) => {
      const p = s.pillars.find((x) => x.key === def.key) || { earned: 0, checked: 0 };
      const mine = s.checks.filter((c) => c.pillar === def.key && counted(c));
      const strong = mine.filter((c) => c.state === 'pass').sort((a, b) => b.max - a.max).slice(0, 2);
      const weak = mine.filter((c) => c.points < c.max).sort((a, b) => (b.max - b.points) - (a.max - a.points)).slice(0, 2);
      return h('div', { class: 'rp-area', 'data-area': def.key },
        h('div', { class: 'rp-area-head' }, h('b', {}, def.label), h('span', { class: 'rp-area-score' }, p.checked ? String(areaScore(p.earned, p.checked)) : '?')),
        h('p', { class: 'rp-muted' }, def.question),
        p.checked ? bar(p.earned, p.checked) : h('p', { class: 'rp-muted' }, 'Couldn\'t be checked.'),
        strong.length ? h('p', {}, h('b', {}, 'Strong: '), strong.map((c) => c.label).join('; ')) : null,
        weak.length ? h('p', {}, h('b', {}, 'To improve: '), weak.map((c) => `${c.label} (${String(c.detail || '').replace(/\.$/, '')})`).join('; ')) : null);
    })));
  const fixes = s.fixes.length ? h('section', { class: 'rp-panel', id: 'rpFixes' }, h('h2', {}, 'Biggest opportunities'),
    h('ol', { class: 'rp-fixes' }, s.fixes.map((c) => h('li', { 'data-fix': c.key }, h('b', {}, c.label), `: ${c.detail || ''} `, h('span', { class: 'rp-muted' }, c.fix || ''))))) : null;
  const design = s.checks.find((c) => c.key === 'design' && Array.isArray(c.items) && c.items.length);
  const designPanel = design ? h('section', { class: 'rp-panel', id: 'rpDesign' }, h('h2', {}, 'First impression'),
    h('p', {}, (s.design && s.design.summary) || design.detail || ''), designList(design.items)) : null;
  const sources = 'the website, its Google listing, Google\'s speed and usability test, and where it shows in nearby Google searches';
  return [
    h('section', { class: 'rp-panel rp-score' }, gauge(s.score, s.band, s.level),
      h('div', { class: 'rp-who' }, h('h2', { id: 'rpName' }, s.name || s.website || `Unnamed ${ind.noun}`),
        s.address ? h('p', { class: 'rp-muted' }, s.address) : null, s.website ? h('p', { class: 'rp-muted rp-site' }, s.website) : null,
        level ? h('p', { class: 'rp-verdict', id: 'rpVerdict' }, `${level.label}: ${level.words}`) : null,
        h('p', { class: 'rp-muted' }, longDay(s.created_at)))),
    areas, searchPanel(s, ind.people), fixes, designPanel,
    strategyPanel(d.strategy, `How ${d.seller.name} can help`, 'rpStrategy'),
    h('section', { class: 'rp-panel', id: 'rpHow' }, h('h2', {}, 'How we score'),
      h('p', { class: 'rp-muted' }, `Four areas: ${d.rubric.pillars.map((p) => `${p.label} (${p.max} points)`).join(', ')}, from public information: ${sources}.${design ? ` The first impression is an AI review of screenshots against ${design.items.length} fixed points.` : ''} Anything we couldn't check is left out of the score, never counted against the ${ind.noun}${s.checked_points != null && s.checked_points < 100 ? `; this report was scored on ${s.checked_points} of 100 points` : ''}.`),
      h('p', { class: 'rp-muted', id: 'rpScale' }, `Scores: ${scaleLine(scale)}.`)),
  ];
}

export async function showReport(body, id, brand) {
  let d;
  try { d = await apiFetch(`/api/presence/scans/${encodeURIComponent(id)}/report${brand ? `?brand=${encodeURIComponent(brand)}` : ''}`); } catch (e) { showLoadError(body, e); return; }
  const notes = [
    d.scan.status === 'draft' ? h('div', { class: 'notice note' }, 'This scan is still a draft. It prints the same; approve it before a platform shows it.') : null,
    d.scan.status === 'withdrawn' ? h('div', { class: 'notice warn' }, 'This scan was withdrawn. Print a current one instead.') : null,
    !d.strategy.length ? h('div', { class: 'notice', id: 'rpNoStrategy' }, d.brands.find((b) => b.key === d.seller.key).helps
      ? `Nothing ${d.seller.name} offers answers this scan's misses, so "How ${d.seller.name} can help" is left out.`
      : `${d.seller.name} has nothing written for a ${d.industry.label.toLowerCase()}, so "How it can help" is left out.`) : null,
  ];
  body.replaceChildren(
    toolbar(h('a', { href: `?scan=${encodeURIComponent(id)}` }, 'Back to the scan'), d.brands, d.seller.key, setBrand, notes),
    sheet(d.seller, brandHead(d.seller, 'Online presence report', d.scan.name || d.scan.website || `this ${d.industry.noun}`),
      h('p', { class: 'rp-lede' }, `How easily ${d.industry.people} find this ${d.industry.noun} on Google, trust what they see, and choose it, and whether it looks open and busy.`),
      ...onePager(d).filter(Boolean),
      brandFoot(d.seller, `Prepared by ${d.seller.name} · Scoring rules version ${d.scan.rubric_version}`)));
}

/* ---------------- the kickoff report ---------------- */

function mixPanel(s, meta) {
  const total = s.mix.reduce((a, c) => a + c.count, 0);
  if (!total) {
    if (!s.posts) return null;
    return h('section', { class: 'rp-panel', id: 'rpMix', 'data-unknown': 'mix' }, h('h2', {}, 'What they post about'),
      h('p', { class: 'rp-muted' }, `Couldn't sort the posts. ${(s.ai && s.ai.why) || 'The AI reading wasn\'t available.'}`));
  }
  const max = Math.max(...s.mix.map((c) => c.count), 1);
  return h('section', { class: 'rp-panel', id: 'rpMix' }, h('h2', {}, 'What they post about'),
    h('p', { class: 'rp-muted' }, `${total} posts sorted by the AI. Posts that invite people in grow the following; posts that show the ${s.noun} keep followers up to date.`),
    h('div', { class: 'rp-mix' }, Object.entries(meta.groups).map(([g, label]) => h('div', { class: 'rp-mix-group', 'data-group': g },
      h('h3', {}, `${label} · ${s.mix.filter((c) => c.group === g).reduce((a, c) => a + c.count, 0)}`),
      h('ul', {}, s.mix.filter((c) => c.group === g).map((c) => h('li', { 'data-mix': c.key, class: c.count ? '' : 'none' },
        h('span', {}, c.label), h('span', { class: 'rp-bar', role: 'img', 'aria-label': `${c.count} posts` }, h('span', { 'data-pct': String(Math.round((100 * c.count) / max)) })),
        h('b', {}, String(c.count)))))))));
}

function partsPanel(s, meta) {
  return h('section', { class: 'rp-panel', id: 'rpParts' }, h('h2', {}, 'Social media, part by part'),
    h('div', { class: 'rp-areas' }, meta.parts.map((def) => {
      const p = s.parts.find((x) => x.key === def.key) || { earned: 0, checked: 0 };
      const mine = s.checks.filter((c) => c.part === def.key);
      const known = mine.filter((c) => c.state !== 'unknown');
      const strong = known.filter((c) => c.state === 'pass');
      const weak = known.filter((c) => c.points < c.max);
      const gone = mine.filter((c) => c.state === 'unknown');
      const words = (list) => list.map((c) => String(c.detail || '').replace(/^Not checked: /, '').replace(/\.$/, '')).join('; ');
      return h('div', { class: 'rp-area', 'data-part': def.key },
        h('div', { class: 'rp-area-head' }, h('b', {}, def.label), h('span', { class: 'rp-area-score' }, p.checked ? String(areaScore(p.earned, p.checked)) : '?')),
        h('p', { class: 'rp-muted' }, def.question),
        p.checked ? bar(p.earned, p.checked) : null,
        strong.length ? h('p', {}, h('b', {}, 'Strong: '), words(strong)) : null,
        weak.length ? h('p', {}, h('b', {}, 'To improve: '), words(weak)) : null,
        gone.length ? h('p', { class: 'rp-muted', 'data-unknown': '1' }, 'Couldn\'t check: ', words(gone)) : null);
    })));
}

function bestPanel(s) {
  if (!s.best || !s.best.length) return null;
  return h('section', { class: 'rp-panel', id: 'rpBest' }, h('h2', {}, 'The posts that did best'),
    h('ol', { class: 'rp-best' }, s.best.map((p) => h('li', { 'data-best': String(p.i) },
      h('p', { class: 'rp-muted' }, `${fmtDay(p.day)}${p.category_label ? ` · ${p.category_label}` : ''} · ${p.engaged} reactions, comments and shares`),
      h('p', { class: 'rp-quote' }, p.text || '(a post with no words)'),
      p.reason ? h('p', { class: 'rp-muted' }, p.reason) : null))));
}

function comparePanel(s) {
  const c = s.compare;
  if (!c) return null;
  const sign = (n) => (n > 0 ? `+${n}` : String(n));
  return h('section', { class: 'rp-panel', id: 'rpCompare' }, h('h2', {}, 'Since the kickoff'),
    h('p', {}, h('b', { id: 'rpDelta' }, sign(c.delta)), ` points: ${c.kickoff_score} at the kickoff, ${s.score} now.`),
    h('ul', {}, c.parts.map((p) => h('li', { 'data-compare': p.key }, `${p.label}: `, p.before == null || p.after == null ? 'couldn\'t compare' : `${p.before} → ${p.after}`))));
}

function kickoff(k) {
  const s = k.social ? { ...k.social, noun: k.industry.noun } : null; const b = k.baseline; const meta = k.meta;
  const words = (score) => { const g = levelOf(meta.scale, score); return g ? g.words : ''; };
  const read = s ? [
    `${s.posts} posts from the ${s.through_day ? `${s.window_days} days to ${fmtDay(s.through_day)}` : `last ${s.window_days} days`}${s.columns && s.columns.first_day ? `, the first on ${fmtDay(s.columns.first_day)}` : ''}`,
    s.followers == null ? 'followers not given' : `${Number(s.followers).toLocaleString('en-US')} followers`,
    s.ai && s.ai.counted ? `${s.ai.sorted} sorted and ${s.ai.rated} read closely by the AI` : 'no AI reading counted',
  ].join(' · ') : '';
  return [
    h('section', { class: 'rp-panel rp-kick' },
      h('div', { class: 'rp-kick-score', 'data-score-kind': 'presence' }, h('h3', {}, 'Presence Score'),
        b ? gauge(b.score, b.band, b.level) : h('p', { class: 'rp-muted' }, 'Not scanned yet.'),
        b ? h('p', { class: 'rp-muted' }, words(b.score)) : null),
      h('div', { class: 'rp-kick-score', 'data-score-kind': 'social' }, h('h3', {}, 'Social score'),
        s ? gauge(s.score, s.score == null ? null : s.score >= 80 ? 'good' : s.score >= 70 ? 'fair' : 'poor', s.level) : h('p', { class: 'rp-muted' }, 'Not read yet.'),
        s ? h('p', { class: 'rp-muted' }, s.score == null ? `Only ${s.checked_points} of 100 points could be checked, too few to score.` : words(s.score)) : null),
      h('div', { class: 'rp-who' }, h('h2', { id: 'rpName' }, k.company.name),
        h('p', { class: 'rp-muted' }, `Where the ${k.industry.noun} stands before it starts with us: how it shows on Google and its website (the Presence Score), and what its Facebook Page does for it (the Social score).`),
        s ? h('p', { class: 'rp-muted', id: 'rpRead' }, read) : null)),
    s ? comparePanel(s) : null,
    s ? partsPanel(s, meta) : null,
    s ? mixPanel(s, meta) : null,
    s ? bestPanel(s) : null,
    s && s.fixes.length ? h('section', { class: 'rp-panel', id: 'rpFixes' }, h('h2', {}, 'Biggest opportunities on social'),
      h('ol', { class: 'rp-fixes' }, s.fixes.map((c) => h('li', { 'data-fix': c.key }, h('b', {}, c.label), `: ${c.detail || ''} `, h('span', { class: 'rp-muted' }, c.fix || ''))))) : null,
    strategyPanel(k.strategy, `How ${k.seller.name} starts`, 'rpStrategy'),
    h('section', { class: 'rp-panel', id: 'rpHow' }, h('h2', {}, 'How we score'),
      h('p', { class: 'rp-muted' }, `The Social score is out of 100, from ${s && s.through_day ? `the ${s.window_days} days to ${fmtDay(s.through_day)}` : `the last ${meta.window_days} days`} of the ${k.industry.noun}'s own Page: ${meta.parts.map((p) => `${p.label.toLowerCase()} (${p.max} points)`).join(', ')}. An AI sorts each post by what it's about and reads a sample for how well it's written. Anything we couldn't check is left out, never counted against the ${k.industry.noun}. Scores: ${scaleLine(meta.scale)}.`)),
  ];
}

export async function showKickoff(body, companyId, brand) {
  let k;
  try { k = await apiFetch(`/api/presence/companies/${encodeURIComponent(companyId)}/kickoff${brand ? `?brand=${encodeURIComponent(brand)}` : ''}`); } catch (e) { showLoadError(body, e); return; }
  const s = k.social;
  const notes = [
    !s ? h('div', { class: 'notice note', id: 'rpNoSocial' }, 'No social posts have been read for this business yet. Read its Meta Business Suite export from its scan, then print this report.') : null,
    s && s.status === 'draft' ? h('div', { class: 'notice note' }, 'This social reading is still a draft. It prints the same; approve it before a platform shows it.') : null,
    s && !k.strategy.length ? h('div', { class: 'notice', id: 'rpNoStrategy' }, k.brands.find((b) => b.key === k.seller.key).helps
      ? `Nothing ${k.seller.name} offers answers these misses, so "How ${k.seller.name} starts" is left out.`
      : `${k.seller.name} has nothing written for a ${k.industry.label.toLowerCase()}'s social media, so "How it starts" is left out.`) : null,
    k.runs.length > 1 ? h('p', { class: 'small muted' }, 'Earlier readings: ', k.runs.slice(1).map((r) => `${fmtDay(r.created_at.slice(0, 10))} (${r.score == null ? 'no score' : r.score})`).join(', ')) : null,
  ];
  const back = h('span', {}, h('a', { href: `?company=${encodeURIComponent(companyId)}` }, `Back to ${k.company.name}`),
    k.baseline ? [' · ', h('a', { href: `?report=${encodeURIComponent(k.baseline.id)}${brand ? `&brand=${encodeURIComponent(brand)}` : ''}` }, 'The Presence one-pager')] : null);
  body.replaceChildren(
    toolbar(back, k.brands, k.seller.key, setBrand, notes),
    sheet(k.seller, brandHead(k.seller, 'Kickoff report', k.company.name),
      ...kickoff(k).filter(Boolean),
      brandFoot(k.seller, `Prepared by ${k.seller.name}${s ? ` · Social score rules version ${s.version}` : ''}`)));
}
