// @ts-check
// Scans a platform asked for (D38): kept first, then made one at a time by the monitor, so a platform is answered at once
// and a restart loses nothing. Each scan is a draft an operator approves, like any other. A sign-up is also linked to its
// tenant, and its scan becomes the business's baseline unless the business already has one.
//
// A failure is tried again after RETRY_MINUTES, then stays `failed` with why until an operator presses Try again.
import { corePool } from './db.js';
import { HttpError } from './errors.js';
import { audit } from './audit.js';
import { collectPresence, googleConfigured } from './presence.js';
import { saveScan } from './presence-store.js';
import { PRODUCT_INDUSTRY, RETRY_MINUTES, MAX_ATTEMPTS } from './logic/presence/request.js';

const q = (/** @type {string} */ sql, /** @type {any[]} */ params = []) => corePool().query(sql, params).then((r) => r.rows);

/** The most scans one platform can ask for in 24 hours: each one spends Google's quota and the design budget. */
export const DAILY_LIMIT = 60;

/**
 * Keep a request. The same ref again changes nothing.
 * @param {string} product @param {import('./logic/presence/request.js').ScanRequest} r
 * @returns {Promise<{ repeat: boolean, state: string }>}
 */
export async function askForScan(product, r) {
  const seen = async () => (await q('select state from core.presence_requests where product_key = $1 and ref = $2', [product, r.ref]))[0];
  const had = await seen();
  if (had) return { repeat: true, state: had.state };
  const [{ n }] = await q(`select count(*)::int as n from core.presence_requests where product_key = $1 and created_at > now() - interval '24 hours'`, [product]);
  if (n >= DAILY_LIMIT) throw new HttpError(429, 'TOO_MANY_REQUESTS', `This platform has asked for ${DAILY_LIMIT} scans in 24 hours. Nothing was saved; ask again later.`);
  const row = (await q(`insert into core.presence_requests (product_key, ref, kind, name, city, website, tenant_id) values ($1,$2,$3,$4,$5,$6,$7)
    on conflict (product_key, ref) do nothing returning state`, [product, r.ref, r.kind, r.name, r.city, r.website, r.tenant_id]))[0];
  return row ? { repeat: false, state: row.state } : { repeat: true, state: (await seen()).state };
}

/** Gather one: by its website and its name on Google. A website that isn't an address is dropped when the name can be looked up. @param {any} r @param {typeof collectPresence} collect @param {Date} now */
async function gather(r, collect, now) {
  const query = googleConfigured() ? `${r.name} ${r.city || ''}`.trim() : null;
  if (!r.website && !query) throw new Error('There is no website, and Google isn\'t connected to look it up by name.');
  // A sign-up is scanned by the site it named alone: no name search could pick another business for its baseline.
  const input = { query: r.kind === 'sign_up' ? null : query, city: r.city, industry: /** @type {any} */ (PRODUCT_INDUSTRY)[r.product_key] || null };
  try { return await collect({ ...input, website: r.website }, { now }); } catch (e) {
    if (/** @type {any} */ (e).status !== 400 || !input.query) throw e;
    return collect({ ...input, website: null }, { now });
  }
}

/** @param {any} r @param {{ collect: typeof collectPresence, now: Date }} o @returns {Promise<string>} the scan's id */
async function scanFor(r, o) {
  const found = await gather(r, o.collect, o.now);
  if (/** @type {any} */ (PRODUCT_INDUSTRY)[r.product_key]) found.industry = { ...found.industry, source: 'detected', confidence: 'high', why: `${r.product_name} asked for this scan.` };
  if (!found.name) found.name = r.name;
  const linked = r.tenant_id ? (await q('select company_id from core.company_links where product_key = $1 and tenant_id = $2', [r.product_key, r.tenant_id]))[0] : null;
  const saved = await saveScan(found, { operatorId: null, source: 'request', companyId: linked ? String(linked.company_id) : null });
  const id = String(saved.scan.id);
  if (r.kind === 'sign_up') {
    const companyId = saved.scan.company_id;
    await q('insert into core.company_links (product_key, tenant_id, company_id) values ($1,$2,$3) on conflict (product_key, tenant_id) do nothing', [r.product_key, r.tenant_id, companyId]);
    const [base] = await q(`update core.presence_scans set is_baseline = true where id = $1
      and not exists (select 1 from core.presence_scans b where b.company_id = $2 and b.is_baseline) returning id`, [id, companyId]);
    await audit({ operatorId: null, action: 'presence.sign_up', target: `${r.product_name} tenant ${r.tenant_id}`, detail: { from: null, to: { company: String(companyId), scan: id, baseline: Boolean(base) } } });
  }
  return id;
}

/**
 * Scan what is waiting, oldest first. The caller holds the lock that keeps this to one at a time (lib/monitor.js).
 * @param {{ now?: () => Date, collect?: typeof collectPresence, max?: number, log?: (line: string) => void }} [o] tests only, but max
 * @returns {Promise<{ done: number, failed: number }>}
 */
export async function runRequests({ now = () => new Date(), collect = collectPresence, max = 5, log = (l) => console.error(l) } = {}) {
  const out = { done: 0, failed: 0 };
  for (let i = 0; i < max; i += 1) {
    const at = now();
    // Counted before the scan starts, so one that takes the server down with it is not tried for ever.
    const r = (await q(`update core.presence_requests r set attempts = r.attempts + 1, next_try_at = $1::timestamptz + make_interval(mins => $2)
      from core.products p where p.key = r.product_key and r.id = (select id from core.presence_requests where state = 'waiting' and next_try_at <= $1 order by created_at, id limit 1)
      returning r.*, p.name as product_name`, [at, RETRY_MINUTES[0]]))[0];
    if (!r) break;
    try {
      if (r.attempts > MAX_ATTEMPTS) throw new Error(r.last_error || 'The server stopped during every try.');
      const scan = await scanFor(r, { collect, now: at });
      await q(`update core.presence_requests set state = 'done', scan_id = $2, last_error = null, finished_at = now() where id = $1`, [r.id, scan]);
      out.done += 1;
    } catch (e) {
      const why = String(/** @type {any} */ (e).message || e).slice(0, 300);
      // An address that isn't one (400) reads the same next time, so it isn't tried again.
      const wait = r.attempts < MAX_ATTEMPTS && /** @type {any} */ (e).status !== 400 ? RETRY_MINUTES[r.attempts - 1] : null;
      await q(`update core.presence_requests set last_error = $2, state = $3, finished_at = case when $3 = 'failed' then now() end,
        next_try_at = $4::timestamptz + make_interval(mins => $5) where id = $1`, [r.id, why, wait === null ? 'failed' : 'waiting', at, wait || 0]);
      out.failed += 1;
      log(`[presence] ${r.product_key} request ${r.ref} (${r.kind}) wasn't scanned, try ${r.attempts}: ${why}`);
    }
  }
  return out;
}

/** What is still waiting, and what failed in the last 30 days and has not been tried again: the console's list. */
export async function openRequests() {
  return q(`select r.id::text, r.kind, r.name, r.city, r.website, r.state, r.attempts, r.last_error, r.created_at, r.next_try_at, p.name as product_name
    from core.presence_requests r join core.products p on p.key = r.product_key
    where r.state = 'waiting' or (r.state = 'failed' and r.finished_at > now() - interval '30 days') order by r.created_at desc limit 100`);
}

/** Put a failed one back in line. @param {string} id @param {{ operatorId: string, ip?: string | null }} who */
export async function retryRequest(id, who) {
  if (!/^\d{1,18}$/.test(id)) throw new HttpError(404, 'NO_SUCH_REQUEST', 'There is no such request.');
  const r = (await q(`update core.presence_requests set state = 'waiting', attempts = 0, next_try_at = now(), finished_at = null where id = $1 and state = 'failed' returning ref, product_key`, [id]))[0];
  if (!r) throw new HttpError(409, 'REQUEST_NOT_FAILED', 'That request isn\'t waiting to be tried again. Reload to see it.');
  await audit({ operatorId: who.operatorId, action: 'presence.request_retry', target: `${r.product_key} ${r.ref}`, detail: { from: { state: 'failed' }, to: { state: 'waiting' } }, ip: who.ip || null });
  return { state: 'waiting' };
}
