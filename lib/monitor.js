// @ts-check
// The watcher. Two loops, both read-only towards the platforms:
//
//   health     every HEALTH_EVERY_MS, GET each enabled product's health URL (the same endpoint Render checks).
//   collect    every COLLECT_EVERY_MS, read each directory product's simplexcore.* views through its read-only
//              role (setup/<key>.sql): tenants, domains, and an activity count. An activity-only product (OwnHealth,
//              D21) is read for the activity count alone; health-only products are skipped.
//
// One instance does the work at a time (a Postgres advisory lock per tick), so running two web instances never
// doubles the probes. A failed probe or read is recorded as such and never erases the last good copy.
import { corePool, readerPool, readOnly } from './db.js';
import { nextStatus, probePassed, failureReason } from './logic/health.js';
import { normalizeTenant, normalizeDomain, normalizeActivity } from './logic/directory.js';
import { healthAlert, readAlert } from './logic/alerts.js';
import { enqueue, sendPending } from './alerts.js';
import { pruneGoogleDetails } from './presence-store.js';
import { monthlyRescans, RESCAN_HOUR_UTC } from './presence-rescans.js';
import { runRequests } from './presence-requests.js';
import { presenceOn } from './env.js';
import { pruneTelemetry } from './telemetry-store.js';
import { metaTick, pruneMeta } from './meta-store.js';
import { googleTick, pruneGoogle } from './google-store.js';
import { refreshLogos } from './tenant-logos.js';

export const HEALTH_EVERY_MS = 60_000;
export const COLLECT_EVERY_MS = 15 * 60_000;
export const PROBE_TIMEOUT_MS = 10_000;
export const KEEP_CHECKS_DAYS = 30;
const HEALTH_LOCK = 7_320_101;
const COLLECT_LOCK = 7_320_102;
const RESCAN_LOCK = 7_320_103;
const REQUEST_LOCK = 7_320_104;
const LOGO_LOCK = 7_320_105;

/**
 * One probe of one URL. Never throws: a network failure comes back as `error`.
 * @param {string} url @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [o]
 */
export async function probe(url, { fetchImpl = fetch, timeoutMs = PROBE_TIMEOUT_MS } = {}) {
  const started = performance.now();
  try {
    const res = await fetchImpl(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'SimplexCore-monitor/1', accept: 'application/json' },
      cache: 'no-store',
    });
    const latencyMs = Math.round(performance.now() - started);
    let body = null;
    const text = await res.text().catch(() => '');
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    return { httpStatus: res.status, body, latencyMs, error: null };
  } catch (e) {
    const err = /** @type {Error} */ (e);
    const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
    return { httpStatus: null, body: null, latencyMs: null, error: timedOut ? `no answer within ${timeoutMs / 1000} s` : `unreachable (${err.cause && /** @type {any} */ (err.cause).code || err.message})` };
  }
}

/**
 * Run fn only if this instance takes the lock; otherwise skip (another instance is doing it).
 * @template T @param {number} key @param {() => Promise<T>} fn @returns {Promise<T|null>}
 */
async function exclusive(key, fn) {
  const c = await corePool().connect();
  try {
    const got = (await c.query('select pg_try_advisory_lock($1) as ok', [key])).rows[0].ok;
    if (!got) return null;
    try { return await fn(); } finally { await c.query('select pg_advisory_unlock($1)', [key]).catch(() => {}); }
  } finally {
    c.release();
  }
}

/** @param {{ fetchImpl?: typeof fetch, now?: () => Date }} [o] */
export async function healthTick({ fetchImpl = fetch, now = () => new Date() } = {}) {
  return exclusive(HEALTH_LOCK, async () => {
    const db = corePool();
    const products = (await db.query('select key, name, health_url from core.products where enabled order by sort, key')).rows;
    const results = await Promise.all(products.map(async (p) => ({ p, r: await probe(p.health_url, { fetchImpl }) })));
    for (const { p, r } of results) {
      const ok = probePassed(r);
      const at = now();
      const c = await db.connect();
      try {
        await c.query('begin');
        await c.query('insert into core.health_checks (product_key, checked_at, ok, http_status, latency_ms, error) values ($1,$2,$3,$4,$5,$6)',
          [p.key, at, ok, r.httpStatus, r.latencyMs, ok ? null : failureReason(r)]);
        const prev = (await c.query('select * from core.product_status where product_key = $1 for update', [p.key])).rows[0] || null;
        const s = nextStatus(prev, { ok, latencyMs: r.latencyMs }, at);
        await c.query(
          `insert into core.product_status (product_key, state, since, last_checked_at, last_ok_at, consecutive_failures, last_http_status, last_latency_ms, last_error)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           on conflict (product_key) do update set state = excluded.state, since = excluded.since, last_checked_at = excluded.last_checked_at,
             last_ok_at = excluded.last_ok_at, consecutive_failures = excluded.consecutive_failures, last_http_status = excluded.last_http_status,
             last_latency_ms = excluded.last_latency_ms, last_error = excluded.last_error`,
          [p.key, s.state, s.since, at, s.last_ok_at, s.consecutive_failures, r.httpStatus, r.latencyMs, ok ? null : failureReason(r)]);
        const kind = healthAlert(prev && prev.state, s.state);
        if (kind) await enqueue(c, kind, p.key, { product: p.name, reason: ok ? null : failureReason(r), since: prev && prev.since });
        await c.query('commit');
      } catch (e) {
        await c.query('rollback').catch(() => {});
        console.error(`health ${p.key}: could not record the check:`, /** @type {Error} */ (e).message);
      } finally {
        c.release();
      }
    }
    await sendPending().catch((e) => console.error('alerts:', /** @type {Error} */ (e).message));
    return results.length;
  });
}


export async function pruneChecks() {
  await corePool().query(`delete from core.health_checks where checked_at < now() - make_interval(days => $1)`, [KEEP_CHECKS_DAYS]);
}

/**
 * @param {string} key @param {'directory'|'activity'} collector
 * @param {{ state: 'not_configured'|'ok'|'failed', error?: string|null, rows?: number|null }} r @param {Date} at
 */
async function recordRun(key, collector, r, at) {
  const c = await corePool().connect();
  try {
    await c.query('begin');
    const run = (await c.query(
      `insert into core.collector_runs (product_key, collector, state, last_attempt_at, last_ok_at, last_error, row_count, failing_since)
       values ($1,$2,$3,$4, case when $3 = 'ok' then $4::timestamptz end, $5, $6, case when $3 = 'failed' then $4::timestamptz end)
       on conflict (product_key, collector) do update set state = excluded.state, last_attempt_at = excluded.last_attempt_at,
         last_ok_at = coalesce(excluded.last_ok_at, core.collector_runs.last_ok_at), last_error = excluded.last_error,
         row_count = coalesce(excluded.row_count, core.collector_runs.row_count),
         failing_since = case when excluded.state = 'failed' then coalesce(core.collector_runs.failing_since, excluded.failing_since) end
       returning state, failing_since, alerted_at`,
      [key, collector, r.state, at, r.error ?? null, r.rows ?? null])).rows[0];
    const kind = readAlert(run, at);
    if (kind) {
      const name = (await c.query('select name from core.products where key = $1', [key])).rows[0]?.name || key;
      const what = collector === 'directory' ? 'tenants and domains' : 'sign-in counts';
      await enqueue(c, kind, key, { product: name, reason: r.error ?? null, what });
      await c.query(`update core.collector_runs set alerted_at = ${kind === 'read_failing' ? '$3' : 'null'} where product_key = $1 and collector = $2`,
        kind === 'read_failing' ? [key, collector, at] : [key, collector]);
    } else if (r.state !== 'failed') {
      await c.query('update core.collector_runs set alerted_at = null where product_key = $1 and collector = $2 and alerted_at is not null', [key, collector]);
    }
    await c.query('commit');
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** A read error in words, without connection strings or passwords. @param {unknown} e */
export function readError(e) {
  const err = /** @type {any} */ (e);
  const msg = String(err && err.message || err).replace(/postgres(ql)?:\/\/\S+/gi, '[address]');
  if (err && err.code === '42P01') return 'the simplexcore views are missing (run the setup script)';
  if (err && err.code === '42501') return 'the read-only role is not allowed to read the views';
  if (err && err.code === '28P01') return 'the read-only role\'s password was refused';
  return msg.slice(0, 300);
}

/**
 * Read one product's directory and activity, and store them. Exported for tests (pool injectable).
 * @param {string} key @param {{ pool?: import('pg').Pool|null, now?: () => Date }} [o]
 */
export async function collectProduct(key, { pool = readerPool(key), now = () => new Date() } = {}) {
  const at = now();
  // Health-only platforms (D3) are never read, whatever address or pool is supplied. An activity-only platform
  // (OwnHealth, D21) is read for its one row of counts and nothing else: its tenants and domains are never asked for.
  const scope = (await corePool().query('select data_scope from core.products where key = $1', [key])).rows[0]?.data_scope;
  if (scope !== 'directory' && scope !== 'activity_only') return { directory: 'not_read', activity: 'not_read' };
  const withDirectory = scope === 'directory';
  if (!pool) {
    if (withDirectory) await recordRun(key, 'directory', { state: 'not_configured' }, at);
    await recordRun(key, 'activity', { state: 'not_configured' }, at);
    return { directory: withDirectory ? 'not_configured' : 'not_read', activity: 'not_configured' };
  }
  const out = { directory: withDirectory ? 'failed' : 'not_read', activity: 'failed' };

  if (withDirectory) {
    try {
      const { tenants, domains } = await readOnly(pool, async (c) => ({
        tenants: (await c.query('select * from simplexcore.tenants')).rows.map(normalizeTenant).filter(Boolean),
        domains: (await c.query('select * from simplexcore.domains')).rows.map(normalizeDomain).filter(Boolean),
      }));
      await storeDirectory(key, tenants, domains, at);
      await recordRun(key, 'directory', { state: 'ok', rows: tenants.length + domains.length }, at);
      out.directory = 'ok';
    } catch (e) {
      await recordRun(key, 'directory', { state: 'failed', error: readError(e) }, at);
    }
  }

  try {
    const row = await readOnly(pool, async (c) => (await c.query('select * from simplexcore.activity')).rows[0]);
    const a = normalizeActivity(row);
    if (!a) throw new Error('the activity view returned no usable row');
    await corePool().query(
      `insert into core.activity_daily (product_key, day, users_total, active_1d, active_7d, active_30d, new_30d, taken_at)
       values ($1, ($2::timestamptz at time zone 'UTC')::date, $3,$4,$5,$6,$7,$2)
       on conflict (product_key, day) do update set users_total = excluded.users_total, active_1d = excluded.active_1d,
         active_7d = excluded.active_7d, active_30d = excluded.active_30d, new_30d = excluded.new_30d, taken_at = excluded.taken_at`,
      [key, at, a.users_total, a.active_1d, a.active_7d, a.active_30d, a.new_30d]);
    await recordRun(key, 'activity', { state: 'ok', rows: 1 }, at);
    out.activity = 'ok';
  } catch (e) {
    await recordRun(key, 'activity', { state: 'failed', error: readError(e) }, at);
  }
  return out;
}

/**
 * Upsert the read rows; anything not in a complete read is marked gone (kept, never deleted); a row that comes
 * back is un-gone. One transaction, so the console never sees half a read.
 * @param {string} key @param {ReturnType<typeof normalizeTenant>[]} tenants @param {ReturnType<typeof normalizeDomain>[]} domains @param {Date} at
 */
async function storeDirectory(key, tenants, domains, at) {
  const c = await corePool().connect();
  try {
    await c.query('begin');
    await c.query(
      `insert into core.tenants (product_key, tenant_id, slug, name, status, plan, created_at, first_seen_at, seen_at, gone_at)
       select $1, t.tenant_id, t.slug, t.name, t.status, t.plan, t.created_at, $2, $2, null
         from jsonb_to_recordset($3::jsonb) as t(tenant_id text, slug text, name text, status text, plan text, created_at timestamptz)
       on conflict (product_key, tenant_id) do update set slug = excluded.slug, name = excluded.name, status = excluded.status,
         plan = excluded.plan, created_at = excluded.created_at, seen_at = excluded.seen_at, gone_at = null`,
      [key, at, JSON.stringify(tenants)]);
    await c.query('update core.tenants set gone_at = $2 where product_key = $1 and gone_at is null and seen_at < $2', [key, at]);
    await c.query(
      `insert into core.domains (product_key, host, tenant_id, is_primary, state, verified_at, last_check_at, last_check_error, first_seen_at, seen_at, gone_at)
       select $1, d.host, d.tenant_id, d.is_primary, d.state, d.verified_at, d.last_check_at, d.last_check_error, $2, $2, null
         from jsonb_to_recordset($3::jsonb) as d(host text, tenant_id text, is_primary boolean, state text, verified_at timestamptz, last_check_at timestamptz, last_check_error text)
       on conflict (product_key, host) do update set tenant_id = excluded.tenant_id, is_primary = excluded.is_primary, state = excluded.state,
         verified_at = excluded.verified_at, last_check_at = excluded.last_check_at, last_check_error = excluded.last_check_error,
         seen_at = excluded.seen_at, gone_at = null`,
      [key, at, JSON.stringify(domains)]);
    await c.query('update core.domains set gone_at = $2 where product_key = $1 and gone_at is null and seen_at < $2', [key, at]);
    await c.query('commit');
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** @param {{ now?: () => Date }} [o] */
export async function collectTick({ now = () => new Date() } = {}) {
  return exclusive(COLLECT_LOCK, async () => {
    const products = (await corePool().query(`select key from core.products where enabled and data_scope in ('directory', 'activity_only') order by sort, key`)).rows;
    const out = {};
    for (const p of products) out[p.key] = await collectProduct(p.key, { now });
    await sendPending().catch((e) => console.error('alerts:', /** @type {Error} */ (e).message));
    return out;
  });
}

/**
 * The day's monthly Presence rescans (D15): only in the hour RESCAN_HOUR_UTC, only with presence switched on, and only on
 * the instance that takes the lock. Nothing due is a quiet no-op; a company that fails stays due for tomorrow.
 * @param {{ now?: () => Date, run?: typeof monthlyRescans }} [o] tests only
 */
export async function rescanTick({ now = () => new Date(), run = monthlyRescans } = {}) {
  const at = now();
  if (!presenceOn() || at.getUTCHours() !== RESCAN_HOUR_UTC) return null;
  return exclusive(RESCAN_LOCK, () => run({ now: at }));
}

/**
 * Scans the platforms asked for (D38), one at a time on one instance. Switched off, they wait.
 * @param {{ now?: () => Date, run?: typeof runRequests }} [o] tests only
 */
export async function requestTick({ now = () => new Date(), run = runRequests } = {}) {
  if (!presenceOn()) return null;
  return exclusive(REQUEST_LOCK, () => run({ now }));
}

/** Tenants' logos that are due (D42), on one instance. @param {{ now?: () => Date, run?: typeof refreshLogos }} [o] tests only */
export async function logoTick({ now = () => new Date(), run = refreshLogos } = {}) {
  return exclusive(LOGO_LOCK, () => run({ now: now() }));
}

/** Start the loops. Returns a stop function. Errors are logged; a loop never dies on one bad tick. */
export function startMonitor() {
  const safe = (name, fn) => async () => { try { await fn(); } catch (e) { console.error(`monitor ${name}:`, /** @type {Error} */ (e).message); } };
  const health = safe('health', () => healthTick());
  const collect = safe('collect', () => collectTick());
  const prune = safe('prune', async () => { await pruneChecks(); await pruneGoogleDetails(); await pruneTelemetry(); });
  const meta = safe('meta', () => metaTick());
  const metaPrune = safe('meta prune', () => pruneMeta());
  const google = safe('google', () => googleTick());
  const googlePrune = safe('google prune', () => pruneGoogle());
  const rescan = safe('rescan', () => rescanTick());
  const requests = safe('presence requests', () => requestTick());
  const logos = safe('logos', () => logoTick());
  setTimeout(health, 2_000);
  setTimeout(collect, 5_000);
  setTimeout(logos, 30_000); // after the first read of the tenants and their addresses
  const timers = [setInterval(health, HEALTH_EVERY_MS), setInterval(collect, COLLECT_EVERY_MS), setInterval(prune, 3_600_000), setInterval(rescan, 3_600_000),
    setInterval(requests, HEALTH_EVERY_MS), setInterval(meta, HEALTH_EVERY_MS), setInterval(metaPrune, 3_600_000), setInterval(google, HEALTH_EVERY_MS), setInterval(googlePrune, 3_600_000), setInterval(logos, COLLECT_EVERY_MS)];
  return () => timers.forEach(clearInterval);
}
