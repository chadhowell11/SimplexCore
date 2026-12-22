// @ts-check
// Telemetry's rows (D27, docs/TELEMETRY-DESIGN.md): applying what a platform sends, and reading reports back.
// The platforms' counts live in SimplexCore's own database; nothing here reads or writes a platform.
import { corePool } from './db.js';
import { MAX_ROWS_PER_TENANT_DAY, addDays, foldRow, mergeRows, rowKey } from './logic/telemetry/rows.js';
import { adminReport, daysToLoad, siteReport, startHere, RESULTS_DAYS } from './logic/telemetry/report.js';
import { PLATFORM_TENANT, siteNames } from './logic/telemetry/names.js';

export const KEEP_MONTHS = 25;
const COUNTS_LOCK = 7_320_110;
const q = (/** @type {string} */ sql, /** @type {any[]} */ params = []) => corePool().query(sql, params).then((r) => r.rows);
const DIMS = 'tenant_id, surface, day, event, page, action, item, source, device, role';

/** May this platform send counts? Only one whose tenants SimplexCore may know (never OwnHealth). @param {string} product */
export async function sendsTelemetry(product) {
  return (await q(`select 1 from core.products where key = $1 and data_scope = 'directory'`, [product])).length > 0;
}

/**
 * Apply one batch, once. The batch's id and its counts are saved together or not at all, so a retry is always safe.
 * Past MAX_ROWS_PER_TENANT_DAY different rows for a tenant's day, new kinds of row made by browsers go to "(other)";
 * outcomes and orders, which only the platform's server records, never do.
 * @param {string} product @param {string} batch @param {import('./logic/telemetry/rows.js').Row[]} rows
 * @returns {Promise<{ repeat: boolean, applied: number, folded: number }>}
 */
export async function applyBatch(product, batch, rows) {
  const c = await corePool().connect();
  try {
    await c.query('begin');
    // One batch at a time per platform, so two at once can't both take the last free row.
    await c.query('select pg_advisory_xact_lock($1, hashtext($2))', [COUNTS_LOCK, product]);
    const claimed = await c.query('insert into core.telemetry_batches (product_key, batch_id) values ($1, $2) on conflict do nothing returning 1', [product, batch]);
    if (!claimed.rows.length) { await c.query('commit'); return { repeat: true, applied: 0, folded: 0 }; }
    const { rows: ready, folded } = await foldPastLimit(c, product, rows);
    if (ready.length) {
      await c.query(`insert into core.telemetry_daily as d (product_key, ${DIMS}, n, units)
        select $1, tenant, surface, day, event, page, action, item, source, device, role, n, units
          from jsonb_to_recordset($2::jsonb) as x(tenant text, surface text, day date, event text, page text, action text, item text, source text, device text, role text, n bigint, units bigint)
        on conflict (product_key, ${DIMS}) do update set n = d.n + excluded.n, units = d.units + excluded.units`, [product, JSON.stringify(ready)]);
    }
    await c.query('commit');
    return { repeat: false, applied: ready.length, folded };
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}

/** @param {import('pg').PoolClient} c @param {string} product @param {import('./logic/telemetry/rows.js').Row[]} rows */
async function foldPastLimit(c, product, rows) {
  /** @type {Map<string, import('./logic/telemetry/rows.js').Row[]>} */ const groups = new Map();
  for (const r of rows) { const k = `${r.day}\u0001${r.tenant}`; groups.set(k, [...(groups.get(k) || []), r]); }
  const counts = new Map((await c.query(`select tenant_id, day::text as day, count(*)::int as n from core.telemetry_daily
    where product_key = $1 and tenant_id = any($2::text[]) and day = any($3::date[]) group by 1, 2`,
  [product, [...new Set(rows.map((r) => r.tenant))], [...new Set(rows.map((r) => r.day))]])).rows.map((r) => [`${r.day}\u0001${r.tenant_id}`, r.n]));
  const out = []; let folded = 0;
  for (const list of groups.values()) {
    const { tenant, day } = list[0];
    const have = counts.get(`${day}\u0001${tenant}`) || 0;
    if (have + list.length <= MAX_ROWS_PER_TENANT_DAY) { out.push(...list); continue; }
    const known = new Set((await c.query(`select tenant_id as tenant, surface, day::text as day, event, page, action, item, source, device, role
      from core.telemetry_daily where product_key = $1 and tenant_id = $2 and day = $3`, [product, tenant, day])).rows.map(rowKey));
    const server = siteNames(product, tenant);
    const isServers = (/** @type {import('./logic/telemetry/rows.js').Row} */ r) => r.event === 'item_ordered'
      || (r.surface === 'site' && r.event === 'action' && (Object.hasOwn(server.outcomes, r.action) || Object.hasOwn(server.reported, r.action)));
    let room = MAX_ROWS_PER_TENANT_DAY - have;
    for (const r of list) {
      if (known.has(rowKey(r)) || isServers(r)) out.push(r);
      else if (room > 0) { room -= 1; out.push(r); }
      else { folded += 1; out.push(foldRow(r)); }
    }
  }
  return { rows: mergeRows(out), folded };
}

/**
 * Close a finished day for the tenants named, with the platform's own totals. Sending it again replaces their totals.
 * @param {string} product @param {string} day
 * @param {Array<{ tenant: string, totals: Record<string, number>, items: Array<{ id: string, name: string, orderable: boolean }> }>} tenants
 */
export async function closeDay(product, day, tenants) {
  const c = await corePool().connect();
  try {
    await c.query('begin');
    await c.query(`insert into core.telemetry_days (product_key, tenant_id, day, totals)
      select $1, x.tenant, $2, x.totals from jsonb_to_recordset($3::jsonb) as x(tenant text, totals jsonb)
      on conflict (product_key, tenant_id, day) do update set totals = excluded.totals, closed_at = now()`,
    [product, day, JSON.stringify(tenants.map((t) => ({ tenant: t.tenant, totals: t.totals })))]);
    const items = tenants.flatMap((t) => t.items.map((i) => ({ tenant: t.tenant, item: i.id, name: i.name, off: !i.orderable })));
    if (items.length) {
      await c.query(`insert into core.telemetry_items as i (product_key, tenant_id, item, name, unorderable_on)
        select $1, x.tenant, x.item, x.name, case when x.off then $2::date end from jsonb_to_recordset($3::jsonb) as x(tenant text, item text, name text, off boolean)
        on conflict (product_key, tenant_id, item) do update set name = excluded.name, unorderable_on = greatest(i.unorderable_on, excluded.unorderable_on), updated_at = now()`,
      [product, day, JSON.stringify(items)]);
    }
    await c.query('commit');
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  return { closed: tenants.length };
}

const num = (/** @type {any[]} */ rows) => rows.map((r) => ({ ...r, n: Number(r.n), units: Number(r.units || 0) }));

/** One tenant's website report. @param {string} product @param {string} tenant @param {number} days @param {Date} [now] */
export async function siteTraffic(product, tenant, days, now = new Date()) {
  const from = addDays(now.toISOString().slice(0, 10), -daysToLoad(days));
  const [rows, closed, first, items] = await Promise.all([
    q(`select day::text as day, event, page, action, item, source, device, n, units from core.telemetry_daily
        where product_key = $1 and tenant_id = $2 and surface = 'site' and day >= $3`, [product, tenant, from]),
    q('select day::text as day, closed_at, totals from core.telemetry_days where product_key = $1 and tenant_id = $2 and day >= $3', [product, tenant, from]),
    q('select min(day)::text as day, max(day)::text as last from core.telemetry_days where product_key = $1 and tenant_id = $2', [product, tenant]),
    q('select item, name, unorderable_on::text as unorderable_on from core.telemetry_items where product_key = $1 and tenant_id = $2', [product, tenant]),
  ]);
  // Silent for longer than the window: the last day it closed still says since when.
  if (!closed.length && first[0].last) closed.push(...await q('select day::text as day, closed_at, totals from core.telemetry_days where product_key = $1 and tenant_id = $2 and day = $3', [product, tenant, first[0].last]));
  return siteReport({ product, tenant, days, rows: num(rows), closed, since: first[0].day, items, now });
}

const tenantLabel = (/** @type {string} */ productName, /** @type {string} */ tenant, /** @type {string | null | undefined} */ name) =>
  (tenant === PLATFORM_TENANT ? `${productName}'s own website` : name || tenant);

/** Every tenant that sends website counts, one line each. @param {number} days @param {string | null} product @param {Date} [now] */
export async function websites(days, product, now = new Date()) {
  const from = addDays(now.toISOString().slice(0, 10), -daysToLoad(days));
  const [products, tenants, rows, closed, first] = await Promise.all([
    q(`select key, name from core.products where data_scope = 'directory' order by sort, key`),
    q(`select product_key, tenant_id, name from core.tenants where $1::text is null or product_key = $1`, [product]),
    // Items and pages aren't needed for a line, so they are added up here.
    q(`select product_key, tenant_id, day::text as day, event, action, source, sum(n) as n from core.telemetry_daily
        where surface = 'site' and event in ('visit', 'action') and day >= $1 and ($2::text is null or product_key = $2) group by 1, 2, 3, 4, 5, 6`, [from, product]),
    q(`select product_key, tenant_id, day::text as day, closed_at from core.telemetry_days where day >= $1 and ($2::text is null or product_key = $2)`, [from, product]),
    q(`select distinct on (product_key, tenant_id) product_key, tenant_id, min(day) over w::text as since, day::text as last, closed_at
         from core.telemetry_days where $1::text is null or product_key = $1 window w as (partition by product_key, tenant_id) order by product_key, tenant_id, day desc`, [product]),
  ]);
  const key = (/** @type {any} */ r) => `${r.product_key}\u0001${r.tenant_id}`;
  const group = (/** @type {any[]} */ list) => { const m = new Map(); for (const r of list) { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  const byRows = group(num(rows)), byClosed = group(closed), byFirst = new Map(first.map((r) => [key(r), r]));
  const names = new Map(tenants.map((t) => [key(t), t.name]));
  const pName = new Map(products.map((p) => [p.key, p.name]));
  const lines = [...new Set([...byRows.keys(), ...byFirst.keys()])].map((k) => {
    const [p, t] = k.split('\u0001');
    const f = byFirst.get(k);
    const r = siteReport({ product: p, tenant: t, days, rows: byRows.get(k) || [], closed: byClosed.get(k) || (f ? [{ day: f.last, closed_at: f.closed_at }] : []), since: f ? f.since : null, now });
    return { product_key: p, product_name: pName.get(p) || p, tenant_id: t, tenant_name: tenantLabel(pName.get(p) || p, t, names.get(k)), in_directory: t === PLATFORM_TENANT || names.has(k),
      state: r.state, since: r.since, closed_through: r.closed_through, full_days: r.full_days, missing: r.missing.length, visits: r.visits, search_visits: r.search_visits, follow_through: r.follow_through,
      outcomes: r.outcomes.filter((o) => o.counts_in_rate).map((o) => ({ label: o.label, n: o.n })), daily: r.daily };
  });
  lines.sort((a, b) => a.product_name.localeCompare(b.product_name) || b.visits.n - a.visits.n || a.tenant_name.localeCompare(b.tenant_name));
  return { products, websites: lines };
}

/** One tenant, for an operator: the website report and its admin use. @param {string} product @param {string} tenant @param {number} days */
export async function tenantTraffic(product, tenant, days) {
  const [p, t, report, admin] = await Promise.all([
    q(`select name from core.products where key = $1 and data_scope = 'directory'`, [product]),
    q('select name from core.tenants where product_key = $1 and tenant_id = $2', [product, tenant]),
    siteTraffic(product, tenant, days),
    adminUse(product, days, tenant),
  ]);
  if (!p.length) return null;
  return { product_name: p[0].name, tenant_name: tenantLabel(p[0].name, tenant, t[0] && t[0].name), report, admin };
}

/** Admin use on one platform, for everyone or one tenant. Never in the feed. @param {string} product @param {number} days @param {string | null} [tenant] @param {Date} [now] */
export async function adminUse(product, days, tenant = null, now = new Date()) {
  const from = addDays(now.toISOString().slice(0, 10), -(days - 1));
  const rows = await q(`with r as (select tenant_id, event, page, action, role, n from core.telemetry_daily
        where product_key = $1 and surface = 'admin' and day >= $2 and ($3::text is null or tenant_id = $3)),
      t as (select event, page, action, count(distinct tenant_id)::int as tenants from r group by 1, 2, 3)
    select r.event, r.page, r.action, r.role, sum(r.n) as n, t.tenants from r join t using (event, page, action) group by 1, 2, 3, 4, t.tenants`, [product, from, tenant]);
  return adminReport(product, num(rows));
}

/**
 * Results for a company's linked tenants, beside its Presence Score (§9): never part of the score.
 * A company with no linked tenant gets an empty list, and the page leaves Results out.
 * @param {string} companyId
 */
export async function companyResults(companyId) {
  const links = await q(`select l.product_key, l.tenant_id, p.name as product_name, t.name as tenant_name from core.company_links l
      join core.products p on p.key = l.product_key left join core.tenants t on t.product_key = l.product_key and t.tenant_id = l.tenant_id
     where l.company_id = $1 and p.data_scope = 'directory' order by p.sort, l.tenant_id`, [companyId]);
  return Promise.all(links.map(async (l) => {
    const report = await siteTraffic(l.product_key, l.tenant_id, RESULTS_DAYS);
    const { items: _items, pages: _pages, taps: _taps, devices: _devices, ...short } = report;
    return { product_key: l.product_key, product_name: l.product_name, tenant_id: l.tenant_id, tenant_name: l.tenant_name || l.tenant_id, results: short, start_here: startHere(report) };
  }));
}

/** Drop batch ids after 48 hours and counts after KEEP_MONTHS. Run hourly with the monitor's pruning. */
export async function pruneTelemetry() {
  await q(`delete from core.telemetry_batches where received_at < now() - interval '48 hours'`);
  await q(`delete from core.telemetry_daily where day < current_date - make_interval(months => $1)`, [KEEP_MONTHS]);
  await q(`delete from core.telemetry_days where day < current_date - make_interval(months => $1)`, [KEEP_MONTHS]);
}

