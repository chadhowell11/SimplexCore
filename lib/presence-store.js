// @ts-check
// The Presence Score's records (D11): companies, their scans, and which platform tenant each company is. A scan is
// saved as a draft; only an operator's approval lets a platform read it (routes/feed.js). A withdrawn scan stays on
// record with why. Google's own details are dropped from a scan after GOOGLE_KEEP_DAYS (Google's terms); the score stays.
// Every change an operator makes is audited with {from, to}.
import { corePool } from './db.js';
import { HttpError } from './errors.js';
import { audit } from './audit.js';
import { scorePresence, compareScans, withoutGoogleDetails, GOOGLE_KEEP_DAYS, rubricFor } from './logic/presence/score.js';
import { profileFor } from './logic/presence/profiles.js';
import { trendPoints, rescanDue, nextPeriodStart, RESCAN_EVERY } from './logic/presence/trend.js';
import { socialFeed, listSocial } from './presence-social.js';

const q = (/** @type {string} */ sql, /** @type {any[]} */ params = []) => corePool().query(sql, params).then((r) => r.rows);

/** A website's host without www., to recognise the same company again. @param {string | null | undefined} url */
export function hostOf(url) {
  if (!url) return null;
  try { return new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, '') || null; } catch { return null; }
}

/** The company a scan is about: the one it was made for, else the one with this Google listing, else this website's host, else a new one. @param {import('pg').PoolClient} c @param {{ name: string, website: string | null, placeId: string | null, industry: string, companyId?: string | null }} o */
async function companyFor(c, o) {
  const host = hostOf(o.website);
  let row = null;
  if (o.companyId) row = (await c.query('select * from core.companies where id = $1', [o.companyId])).rows[0];
  if (!row && o.placeId) row = (await c.query('select * from core.companies where place_id = $1', [o.placeId])).rows[0];
  if (!row && host) row = (await c.query('select * from core.companies where host = $1 and (place_id is null or $2::text is null) order by id limit 1', [host, o.placeId])).rows[0];
  if (row) {
    return (await c.query(`update core.companies set name = $2, website = coalesce($3, website), host = coalesce($4, host),
      place_id = coalesce(place_id, case when not exists (select 1 from core.companies x where x.place_id = $5) then $5 end),
      industry = $6, updated_at = now() where id = $1 returning *`, [row.id, o.name, o.website, host, o.placeId, o.industry])).rows[0];
  }
  return (await c.query('insert into core.companies (name, website, host, place_id, industry) values ($1,$2,$3,$4,$5) returning *',
    [o.name, o.website, host, o.placeId, o.industry])).rows[0];
}

/**
 * Save what collectPresence found as a draft scan, scored under its industry.
 * @param {Awaited<ReturnType<typeof import('./presence.js').collectPresence>>} found
 * @param {{ operatorId: string | null, source?: 'console' | 'monthly' | 'request', ip?: string | null, companyId?: string | null }} who  companyId: the company it is known to be about
 */
export async function saveScan(found, who) {
  const P = found.profile;
  const result = scorePresence(found.facts, P);
  const name = (found.name || hostOf(found.website) || 'Unnamed business').slice(0, 200);
  const c = await corePool().connect();
  let scan; let company;
  try {
    await c.query('begin');
    company = await companyFor(c, { name, website: found.website, placeId: found.placeId, industry: P.key, companyId: who.companyId });
    scan = (await c.query(`insert into core.presence_scans (company_id, source, rubric_version, profile_key, profile_version, industry_source, industry_why,
        industry_confidence, score, level, checked_points, facts, result, created_by)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id, created_at`,
    [company.id, who.source || 'console', result.version, P.key, P.version, found.industry.source, found.industry.why, found.industry.confidence || null,
      result.score, result.level, result.checkedPoints, JSON.stringify(found.facts), JSON.stringify(result), who.operatorId])).rows[0];
    await c.query('commit');
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  await audit({ operatorId: who.operatorId, action: 'presence.scan', target: `${company.name} (#${company.id})`,
    detail: { from: null, to: { scan: String(scan.id), score: result.score, industry: P.key, industry_source: found.industry.source } }, ip: who.ip || null });
  return getScan(String(scan.id));
}

/** One scan, with its company, the rubric it was scored with, and how it compares with the company's baseline. @param {string} id */
export async function getScan(id) {
  if (!/^\d{1,18}$/.test(String(id))) throw new HttpError(404, 'NO_SUCH_SCAN', 'There is no such scan.');
  const row = (await q(`select s.*, c.name as company_name, c.website as company_website, c.place_id, c.industry as company_industry,
      ob.email as approved_by_email, ow.email as withdrawn_by_email, oc.email as created_by_email
     from core.presence_scans s join core.companies c on c.id = s.company_id
     left join core.operators ob on ob.id = s.approved_by left join core.operators ow on ow.id = s.withdrawn_by left join core.operators oc on oc.id = s.created_by
    where s.id = $1`, [id]))[0];
  if (!row) throw new HttpError(404, 'NO_SUCH_SCAN', 'There is no such scan.');
  const base = row.is_baseline ? null : (await q('select id, result, created_at from core.presence_scans where company_id = $1 and is_baseline', [row.company_id]))[0];
  const P = profileFor(row.profile_key);
  const links = await q(`select l.product_key, l.tenant_id, p.name as product_name, t.name as tenant_name from core.company_links l
    join core.products p on p.key = l.product_key left join core.tenants t on t.product_key = l.product_key and t.tenant_id = l.tenant_id where l.company_id = $1 order by p.sort, l.tenant_id`, [row.company_id]);
  const [company] = await q('select id, name, industry, auto_approve_monthly, rescan_every from core.companies where id = $1', [row.company_id]);
  return {
    scan: row, rubric: P ? rubricFor(P) : null, links,
    baseline: base ? { id: String(base.id), created_at: base.created_at, score: base.result.score, compare: compareScans(base.result, row.result) } : null,
    company: { id: String(company.id), name: company.name, industry: company.industry, auto_approve_monthly: company.auto_approve_monthly, rescan_every: company.rescan_every },
    trend: await trendFor(String(row.company_id), row, undefined, company.rescan_every),
    social: await listSocial(String(row.company_id)),
  };
}

/**
 * A company's Presence Score over time (D15): every scan scored the same way as `like` (its rubric, industry and profile
 * version), from the baseline on, and when the next rescan is due (null without a baseline or with the schedule off).
 * @param {string} companyId @param {{ rubric_version: number, profile_key: string, profile_version: number }} like @param {Date} [now]
 * @param {string} [every] the company's schedule
 */
export async function trendFor(companyId, like, now = new Date(), every = 'monthly') {
  const scans = await q(`select id, created_at, source, status, is_baseline, score, rubric_version, profile_key, profile_version
    from core.presence_scans where company_id = $1 order by created_at, id`, [companyId]);
  const t = trendPoints({ scans, version: like.rubric_version, profile: like.profile_key, profileVersion: like.profile_version });
  const next = scans.some((s) => s.is_baseline) ? nextPeriodStart(every, now) : null;
  return { ...t, next_rescan: next ? (rescanDue({ now, scans, every }) ? 'due' : next.toISOString()) : null };
}

/**
 * Turn a company's monthly auto-approve on or off (an operator's standing choice for this company only). Audited.
 * @param {string} companyId @param {boolean} on @param {{ operatorId: string, ip?: string | null }} who
 */
export async function setAutoApprove(companyId, on, who) {
  if (!/^\d{1,18}$/.test(String(companyId))) throw new HttpError(404, 'NO_SUCH_COMPANY', 'There is no such company.');
  if (typeof on !== 'boolean') throw new HttpError(400, 'VALIDATION', 'Say on (true) or off (false).');
  const before = (await q('select id, name, auto_approve_monthly from core.companies where id = $1', [companyId]))[0];
  if (!before) throw new HttpError(404, 'NO_SUCH_COMPANY', 'There is no such company.');
  await q('update core.companies set auto_approve_monthly = $2, updated_at = now() where id = $1', [companyId, on]);
  await audit({ operatorId: who.operatorId, action: 'presence.auto_approve', target: `${before.name} (#${before.id})`,
    detail: { from: { auto_approve_monthly: before.auto_approve_monthly }, to: { auto_approve_monthly: on } }, ip: who.ip || null });
  return { auto_approve_monthly: on };
}

/**
 * Set how often a company is scanned again (D37). Audited.
 * @param {string} companyId @param {unknown} every @param {{ operatorId: string, ip?: string | null }} who
 */
export async function setSchedule(companyId, every, who) {
  if (!/^\d{1,18}$/.test(String(companyId))) throw new HttpError(404, 'NO_SUCH_COMPANY', 'There is no such company.');
  if (typeof every !== 'string' || !RESCAN_EVERY.includes(every)) throw new HttpError(400, 'VALIDATION', `Pick one of: ${RESCAN_EVERY.join(', ')}.`);
  const before = (await q('select id, name, rescan_every from core.companies where id = $1', [companyId]))[0];
  if (!before) throw new HttpError(404, 'NO_SUCH_COMPANY', 'There is no such company.');
  await q('update core.companies set rescan_every = $2, updated_at = now() where id = $1', [companyId, every]);
  await audit({ operatorId: who.operatorId, action: 'presence.schedule', target: `${before.name} (#${before.id})`,
    detail: { from: { rescan_every: before.rescan_every }, to: { rescan_every: every } }, ip: who.ip || null });
  return { rescan_every: every };
}

/**
 * Companies whose rescan is due on their schedule: each with a baseline (not withdrawn) and no scheduled rescan or baseline
 * since its period began. Each is rescanned the way its baseline was: its listing and website, under the baseline's industry, so
 * the trend compares like with like. The website is the linked tenant's own verified address once it is live on its platform
 * (D38), so the trend follows a business onto its new site. @param {Date} now
 */
export async function rescansDue(now) {
  const rows = await q(`select c.id, c.name, c.website, c.place_id, c.auto_approve_monthly, c.rescan_every, b.profile_key,
      (select d.host from core.company_links l join core.tenants t on t.product_key = l.product_key and t.tenant_id = l.tenant_id and t.status = 'live' and t.gone_at is null
        join core.domains d on d.product_key = t.product_key and d.tenant_id = t.tenant_id and d.is_primary and d.verified_at is not null and d.gone_at is null
        where l.company_id = c.id order by l.linked_at limit 1) as live_host,
      coalesce((select json_agg(json_build_object('created_at', s.created_at, 'source', s.source, 'is_baseline', s.is_baseline))
        from core.presence_scans s where s.company_id = c.id and s.status <> 'withdrawn' and s.created_at >= $1), '[]'::json) as recent
    from core.companies c join core.presence_scans b on b.company_id = c.id and b.is_baseline and b.status <> 'withdrawn' where c.rescan_every <> 'off' order by c.id`,
  [new Date(now.getTime() - 100 * 86_400_000)]);
  return rows.filter((r) => rescanDue({ now, scans: r.recent, every: r.rescan_every }))
    .map((r) => ({ id: String(r.id), name: r.name, autoApprove: r.auto_approve_monthly, input: { placeId: r.place_id, website: r.live_host ? `https://${r.live_host}` : r.website, industry: r.profile_key } }));
}

/**
 * Approve a monthly rescan by the company's standing choice (no operator). Only a scored draft; audited as automatic.
 * @param {string} id @returns {Promise<boolean>} whether it was approved
 */
export async function autoApprove(id) {
  const row = (await q(`update core.presence_scans s set status = 'approved', approved_at = now() from core.companies c
    where s.id = $1 and s.status = 'draft' and s.score is not null and s.source = 'monthly' and c.id = s.company_id and c.auto_approve_monthly
    returning s.id, s.score, c.name`, [id]))[0];
  if (!row) return false;
  await audit({ operatorId: null, action: 'presence.approve', target: `${row.name} scan #${id}`,
    detail: { from: { status: 'draft' }, to: { status: 'approved', by: 'auto_approve_monthly', score: row.score } } });
  return true;
}

/** Recent scans, newest first, optionally of one company. @param {{ company?: string | null, status?: string | null, search?: string }} f */
export async function listScans(f = {}) {
  const status = f.status && ['draft', 'approved', 'withdrawn'].includes(f.status) ? f.status : null;
  const company = f.company && /^\d{1,18}$/.test(f.company) ? f.company : null;
  return q(`select s.id, s.company_id, c.name as company_name, c.website as company_website, s.status, s.profile_key, s.industry_source, s.score, s.level,
      s.checked_points, s.is_baseline, s.created_at, s.approved_at, s.google_pruned_at,
      (select count(*)::int from core.company_links l where l.company_id = s.company_id) as links,
      (select json_build_object('product_key', l.product_key, 'tenant_id', l.tenant_id, 'name', t.name) from core.company_links l
         left join core.tenants t on t.product_key = l.product_key and t.tenant_id = l.tenant_id where l.company_id = s.company_id order by l.linked_at, l.product_key, l.tenant_id limit 1) as tenant
     from core.presence_scans s join core.companies c on c.id = s.company_id
    where ($1::bigint is null or s.company_id = $1) and ($2::text is null or s.status = $2)
      and ($3 = '' or lower(c.name) like '%' || $3 || '%' or lower(coalesce(c.host, '')) like '%' || $3 || '%')
    order by s.created_at desc, s.id desc limit 300`, [company, status, String(f.search || '').trim().toLowerCase()]);
}

/**
 * Change a scan's status: approve (a platform may now read it), withdraw (with why), or mark it the company's baseline.
 * Conditional on the status it was read at, so two operators can't both decide.
 * @param {string} id @param {'approve' | 'withdraw' | 'baseline' | 'unbaseline'} action
 * @param {{ operatorId: string, ip?: string | null, reason?: string }} who
 */
export async function decideScan(id, action, who) {
  const before = (await getScan(id)).scan;
  /** @type {any} */ let row;
  if (action === 'approve') {
    if (before.status !== 'draft') throw new HttpError(409, 'SCAN_NOT_DRAFT', `This scan is ${before.status}; only a draft can be approved.`);
    if (before.score === null) throw new HttpError(409, 'SCAN_NOT_SCORED', 'This scan has no score (too little could be checked), so there is nothing to approve. Scan again.');
    row = (await q(`update core.presence_scans set status = 'approved', approved_by = $2, approved_at = now() where id = $1 and status = 'draft' returning *`, [id, who.operatorId]))[0];
  } else if (action === 'withdraw') {
    const reason = String(who.reason || '').trim();
    if (reason.length < 3 || reason.length > 500) throw new HttpError(400, 'VALIDATION', 'Say why the scan is withdrawn (3 to 500 characters).');
    if (before.status === 'withdrawn') throw new HttpError(409, 'SCAN_WITHDRAWN', 'This scan is already withdrawn.');
    row = (await q(`update core.presence_scans set status = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdraw_reason = $3, is_baseline = false
      where id = $1 and status = $4 returning *`, [id, who.operatorId, reason, before.status]))[0];
  } else if (action === 'baseline' || action === 'unbaseline') {
    if (action === 'baseline' && before.status === 'withdrawn') throw new HttpError(409, 'SCAN_WITHDRAWN', 'A withdrawn scan can\'t be the baseline.');
    const c = await corePool().connect();
    try {
      await c.query('begin');
      if (action === 'baseline') await c.query('update core.presence_scans set is_baseline = false where company_id = $1 and is_baseline and id <> $2', [before.company_id, id]);
      row = (await c.query('update core.presence_scans set is_baseline = $2 where id = $1 returning *', [id, action === 'baseline'])).rows[0];
      await c.query('commit');
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  } else throw new HttpError(404, 'NOT_FOUND', 'No such action.');
  if (!row) throw new HttpError(409, 'SCAN_CHANGED', 'Someone changed this scan a moment ago. Reload to see it.');
  const pick = (/** @type {any} */ r) => ({ status: r.status, is_baseline: r.is_baseline });
  await audit({ operatorId: who.operatorId, action: `presence.${action}`, target: `${before.company_name} scan #${id}`,
    detail: { from: pick(before), to: { ...pick(row), ...(action === 'withdraw' ? { reason: row.withdraw_reason } : {}) } }, ip: who.ip || null });
  return getScan(id);
}

/**
 * Say which company a platform's tenant is, so the platform's feed can show it the company's approved scans. Never for a
 * health-only platform (OwnHealth): it gets no tenant data of any kind.
 * @param {{ productKey: string, tenantId: string, companyId: string }} l @param {{ operatorId: string, ip?: string | null }} who
 */
export async function linkTenant(l, who) {
  const p = (await q('select key, name, data_scope from core.products where key = $1', [l.productKey]))[0];
  if (!p) throw new HttpError(404, 'NO_SUCH_PRODUCT', `There is no platform "${l.productKey}".`);
  if (p.data_scope !== 'directory') throw new HttpError(409, 'PRODUCT_HEALTH_ONLY', `${p.name} has no tenant directory in SimplexCore; its tenants aren't linked to anything.`);
  const tenantId = String(l.tenantId || '').trim();
  if (!tenantId || tenantId.length > 200) throw new HttpError(400, 'VALIDATION', 'A tenant id is needed (at most 200 characters).');
  if (!/^\d{1,18}$/.test(String(l.companyId))) throw new HttpError(404, 'NO_SUCH_COMPANY', 'There is no such company.');
  const company = (await q('select id, name from core.companies where id = $1', [l.companyId]))[0];
  if (!company) throw new HttpError(404, 'NO_SUCH_COMPANY', 'There is no such company.');
  const before = (await q('select company_id from core.company_links where product_key = $1 and tenant_id = $2', [p.key, tenantId]))[0];
  await q(`insert into core.company_links (product_key, tenant_id, company_id, linked_by) values ($1,$2,$3,$4)
    on conflict (product_key, tenant_id) do update set company_id = excluded.company_id, linked_by = excluded.linked_by, linked_at = now()`, [p.key, tenantId, company.id, who.operatorId]);
  await audit({ operatorId: who.operatorId, action: 'presence.link', target: `${p.name} tenant ${tenantId}`,
    detail: { from: before ? { company: String(before.company_id) } : null, to: { company: String(company.id) } }, ip: who.ip || null });
}

/** @param {{ productKey: string, tenantId: string }} l @param {{ operatorId: string, ip?: string | null }} who */
export async function unlinkTenant(l, who) {
  const row = (await q('delete from core.company_links where product_key = $1 and tenant_id = $2 returning company_id', [l.productKey, l.tenantId]))[0];
  if (!row) throw new HttpError(404, 'NO_SUCH_LINK', 'That tenant isn\'t linked to a company.');
  await audit({ operatorId: who.operatorId, action: 'presence.unlink', target: `${l.productKey} tenant ${l.tenantId}`, detail: { from: { company: String(row.company_id) }, to: null }, ip: who.ip || null });
}

/**
 * What a platform may show one of its tenants: the linked company's latest approved scan and its approved baseline, in
 * the words a tenant reads, with where it shows up on Google and when it is scanned next (D38). null when the tenant isn't
 * linked. Nothing here is a draft, and of the facts only these: the site read, the address and the local searches.
 * @param {string} productKey @param {string} tenantId
 */
export async function feedFor(productKey, tenantId) {
  const link = (await q(`select l.company_id, c.name, c.industry, c.rescan_every from core.company_links l join core.companies c on c.id = l.company_id
    join core.products p on p.key = l.product_key where l.product_key = $1 and l.tenant_id = $2 and p.data_scope = 'directory'`, [productKey, tenantId]))[0];
  if (!link) return null;
  const rows = await q(`select id, result, facts, approved_at, created_at, is_baseline, profile_key from core.presence_scans
    where company_id = $1 and status = 'approved' order by created_at desc, id desc limit 50`, [link.company_id]);
  const social = await socialFeed(String(link.company_id));
  const based = (await q('select 1 from core.presence_scans where company_id = $1 and is_baseline', [link.company_id])).length > 0;
  const next = based ? nextPeriodStart(link.rescan_every, new Date()) : null;
  const company = { name: link.name, industry: link.industry }, next_scan = next ? next.toISOString() : null, scan_every = link.rescan_every;
  if (!rows.length) return { company, latest: null, baseline: null, trend: null, older: 0, next_scan, scan_every, social };
  const latest = rows[0];
  const base = rows.find((r) => r.is_baseline && r.id !== latest.id) || null;
  const shape = (/** @type {any} */ r) => ({
    id: String(r.id), checked_at: r.created_at, approved_at: r.approved_at, industry: r.profile_key, score: r.result.score, level: r.result.level,
    band: r.result.band || null, version: r.result.version, checked_points: r.result.checkedPoints, ...sawOf(r.facts || {}),
    pillars: r.result.pillars.map((/** @type {any} */ p) => ({ key: p.key, label: p.label, question: p.question, max: p.max, checked: p.checked, earned: p.earned })),
    checks: r.result.checks.map((/** @type {any} */ c) => ({ key: c.key, pillar: c.pillar, label: c.label, state: c.state, points: c.points, max: c.max, detail: c.detail || null, why: c.why || null, fix: c.fix, ...(Array.isArray(c.items) ? { items: c.items } : {}) })),
    fixes: r.result.fixes.slice(0, 5).map((/** @type {any} */ c) => ({ key: c.key, label: c.label, fix: c.fix, gain: c.max - c.points })),
  });
  // The trend a tenant sees: approved scans only, scored the same way as the latest.
  const same = rows.filter((r) => r.profile_key === latest.profile_key && r.result.version === latest.result.version && r.result.profileVersion === latest.result.profileVersion);
  return {
    company, latest: shape(latest),
    baseline: base ? { ...shape(base), compare: compareScans(base.result, latest.result) } : null,
    trend: same.slice().reverse().map((r) => ({ id: String(r.id), checked_at: r.created_at, score: r.result.score, baseline: r.is_baseline })),
    older: rows.length - same.length, next_scan, scan_every, social,
  };
}

/** What a scan looked at, as a tenant may read it: never the raw facts, and who is ahead by name only. @param {any} f */
function sawOf(f) {
  const place = f.google && f.google.place, s = f.search;
  return {
    website: (f.website && f.website.url) || null, address: (place && place.address) || null,
    search: s && s.state === 'read' && Array.isArray(s.queries) && s.queries.length
      ? { queries: s.queries.map((/** @type {any} */ x) => ({ q: x.q, rank: x.rank ?? null })), ahead: (s.ahead || []).filter((/** @type {any} */ a) => a.name).map((/** @type {any} */ a) => ({ name: a.name })) } : null,
  };
}

/** Drop Google's own details from scans older than GOOGLE_KEEP_DAYS. Run hourly with the monitor's pruning. @param {Date} [now] */
export async function pruneGoogleDetails(now = new Date()) {
  const cutoff = new Date(now.getTime() - GOOGLE_KEEP_DAYS * 86_400_000);
  const rows = await q('select id, facts, result from core.presence_scans where google_pruned_at is null and created_at < $1 order by id limit 500', [cutoff]);
  for (const r of rows) {
    const { checks, facts } = withoutGoogleDetails({ checks: r.result.checks, facts: r.facts });
    const byKey = new Map(checks.map((c) => [c.key, c]));
    const result = { ...r.result, checks, fixes: (r.result.fixes || []).map((/** @type {any} */ c) => byKey.get(c.key) || c) };
    await q('update core.presence_scans set facts = $2, result = $3, google_pruned_at = now() where id = $1 and google_pruned_at is null', [r.id, JSON.stringify(facts), JSON.stringify(result)]);
  }
  return rows.length;
}
