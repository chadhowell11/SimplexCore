// @ts-check
// Baselines a platform took before SimplexCore did (D37): Restful's "before Restful" scans, read through its read-only
// view (simplexcore.presence_baselines, setup/restful.sql) and copied here one at a time when an operator asks. Nothing
// is written to Restful and its copy stays. The scan keeps the date it was made, so Google's details in it are dropped
// on the same day as anywhere else (30 days after the scan). It arrives as a draft, marked the company's baseline, with
// the tenant linked to the company.
import { corePool, readerPool, readOnly } from './db.js';
import { HttpError } from './errors.js';
import { audit } from './audit.js';
import { fromRestful } from './logic/presence/import.js';
import { getScan, hostOf } from './presence-store.js';

/** The one platform that kept a Presence Score of its own. */
export const IMPORT_PRODUCT = 'restful';
const VIEW = 'simplexcore.presence_baselines';
const q = (/** @type {string} */ sql, /** @type {any[]} */ params = []) => corePool().query(sql, params).then((r) => r.rows);
const iso = (/** @type {any} */ d) => (d instanceof Date ? d.toISOString() : d);

/**
 * Restful's baselines, or why they can't be read: 'not_configured' (no read-only address), 'needs_setup' (its setup
 * script predates this view) or 'failed'. Never an empty list for a read that didn't happen.
 * @param {string | null} [tenantId]
 * @returns {Promise<{ state: 'read' | 'not_configured' | 'needs_setup' | 'failed', rows: any[] }>}
 */
async function readBaselines(tenantId = null) {
  const pool = readerPool(IMPORT_PRODUCT);
  if (!pool) return { state: 'not_configured', rows: [] };
  try {
    const rows = await readOnly(pool, async (c) => (await c.query(`select * from ${VIEW} where $1::text is null or tenant_id = $1 order by tenant_name`, [tenantId])).rows);
    return { state: 'read', rows };
  } catch (e) {
    if (['42P01', '42501', '3F000'].includes(/** @type {any} */ (e).code)) return { state: 'needs_setup', rows: [] };
    console.error('presence import: Restful\'s baselines couldn\'t be read:', /** @type {any} */ (e).message);
    return { state: 'failed', rows: [] };
  }
}

/** What could be brought in, and what already was. */
export async function listImports() {
  const { state, rows } = await readBaselines();
  const have = new Map((await q('select id, imported_id from core.presence_scans where imported_product = $1', [IMPORT_PRODUCT])).map((r) => [r.imported_id, String(r.id)]));
  return { product: IMPORT_PRODUCT, state, baselines: rows.map((r) => ({ tenant_id: r.tenant_id, tenant_name: r.tenant_name, name: r.name, website: r.website,
    score: r.score, created_at: iso(r.created_at), scan_id: have.get(r.scan_id) || null, problem: fromRestful(r).problem })) };
}

/** The company a baseline is about: the tenant's linked one, else its Google listing's, else its website's, else new. @param {import('pg').PoolClient} c @param {any} r */
async function companyOf(c, r) {
  const host = hostOf(r.website);
  const one = async (/** @type {string} */ sql, /** @type {any[]} */ p) => (await c.query(sql, p)).rows[0] || null;
  const found = await one('select c.* from core.companies c join core.company_links l on l.company_id = c.id where l.product_key = $1 and l.tenant_id = $2', [IMPORT_PRODUCT, r.tenant_id])
    || (r.place_id && await one('select * from core.companies where place_id = $1', [r.place_id]))
    || (host && await one('select * from core.companies where host = $1 and (place_id is null or $2::text is null) order by id limit 1', [host, r.place_id]));
  if (found) return found;   // as it is: an older scan never overwrites what a newer one found
  return one('insert into core.companies (name, website, host, place_id, industry) values ($1,$2,$3,$4,$5) returning *',
    [String(r.name || r.tenant_name).slice(0, 200), r.website, host, r.place_id, 'restaurant']);
}

/**
 * Bring one tenant's baseline in. 409 when it is already here, or when the company has another baseline and `replace`
 * wasn't said (the other scan is kept, only no longer the baseline).
 * @param {string} tenantId @param {{ operatorId: string, ip?: string | null, replace?: boolean }} who
 */
export async function importBaseline(tenantId, who) {
  const { state, rows } = await readBaselines(String(tenantId));
  if (state === 'not_configured') throw new HttpError(409, 'IMPORT_NOT_CONFIGURED', 'SimplexCore has no read-only address for Restful (SXC_READER_RESTFUL).');
  if (state === 'needs_setup') throw new HttpError(409, 'IMPORT_NEEDS_SETUP', 'Restful\'s setup script needs running again first (setup/restful.sql).');
  if (state === 'failed') throw new HttpError(503, 'IMPORT_UNREADABLE', 'Restful\'s baselines couldn\'t be read just now. Nothing was saved.');
  const r = rows[0];
  if (!r) throw new HttpError(404, 'NO_SUCH_BASELINE', 'That restaurant has no baseline in Restful.');
  const got = fromRestful(r);
  if (got.problem !== null) throw new HttpError(409, 'IMPORT_REFUSED', `${r.tenant_name}'s baseline wasn't brought in: ${got.problem}.`);
  const c = await corePool().connect();
  let id; let company; let was;
  try {
    await c.query('begin');
    company = await companyOf(c, r);
    was = (await c.query('select id, score, created_at from core.presence_scans where company_id = $1 and is_baseline for update', [company.id])).rows[0] || null;
    if ((await c.query('select 1 from core.presence_scans where imported_product = $1 and imported_id = $2', [IMPORT_PRODUCT, r.scan_id])).rows.length) throw new HttpError(409, 'ALREADY_IMPORTED', `${r.tenant_name}'s baseline is already here.`);
    if (was && !who.replace) throw new HttpError(409, 'BASELINE_EXISTS', `${company.name} already has a baseline here (${was.score ?? 'not scored'}, ${iso(was.created_at).slice(0, 10)}).`);
    if (was) await c.query('update core.presence_scans set is_baseline = false where id = $1', [was.id]);
    id = (await c.query(`insert into core.presence_scans (company_id, source, rubric_version, profile_key, profile_version, industry_source, industry_why, industry_confidence,
        score, level, checked_points, facts, result, google_pruned_at, is_baseline, created_at, imported_product, imported_id, imported_at)
      values ($1,'import',$2,$3,$4,'detected',$5,'high',$6,$7,$8,$9,$10,$11,true,$12,$13,$14,now()) returning id`,
    [company.id, got.result.version, got.result.profile, got.result.profileVersion, 'It is a restaurant on Restful.', got.result.score, got.result.level,
      got.result.checkedPoints, JSON.stringify(got.facts), JSON.stringify(got.result), r.google_dropped_at, r.created_at, IMPORT_PRODUCT, r.scan_id])).rows[0].id;
    await c.query('insert into core.company_links (product_key, tenant_id, company_id, linked_by) values ($1,$2,$3,$4) on conflict (product_key, tenant_id) do nothing',
      [IMPORT_PRODUCT, r.tenant_id, company.id, who.operatorId]);
    await c.query('commit');
  } catch (e) {
    await c.query('rollback').catch(() => {});
    if (/** @type {any} */ (e).code === '23505') throw new HttpError(409, 'SCAN_CHANGED', 'Someone changed this business a moment ago. Reload to see it.');
    throw e;
  } finally { c.release(); }
  await audit({ operatorId: who.operatorId, action: 'presence.import', target: `${company.name} (#${company.id})`,
    detail: { from: { baseline: was ? String(was.id) : null }, to: { baseline: String(id), score: r.score, scanned_at: iso(r.created_at), product: IMPORT_PRODUCT, tenant_id: r.tenant_id } }, ip: who.ip || null });
  return getScan(String(id));
}
