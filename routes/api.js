// @ts-check
// The console's data, for signed-in operators only. Everything here reads SimplexCore's own database; nothing
// calls a platform. The one write is to SimplexCore's own product registry (health address, on/off), audited.
import { Router } from 'express';
import { corePool } from '../lib/db.js';
import { HttpError } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { requireOperator } from '../lib/auth/session.js';
import { attentionItems } from '../lib/logic/attention.js';
import { readerEnvName } from '../lib/env.js';
import { metaOverview } from '../lib/meta-store.js';
import { googleOverview } from '../lib/google-store.js';
import { logoIndex, logoOf } from '../lib/tenant-logos.js';
import { siteTraffic } from '../lib/telemetry-store.js';
import { enqueue, sendPending, alertTargets } from '../lib/alerts.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const q = (sql, params = []) => corePool().query(sql, params).then((r) => r.rows);

async function productKeys() {
  return (await q('select key from core.products')).map((r) => r.key);
}

/** @param {unknown} v @param {string[]} keys */
async function productParam(v, keys) {
  if (v == null || v === '') return null;
  const k = String(v);
  if (!keys.includes(k)) throw new HttpError(404, 'NO_SUCH_PRODUCT', `There is no product "${k}". Products: ${keys.join(', ')}.`);
  return k;
}

export function apiRoutes() {
  const r = Router();
  r.use(requireOperator);

  r.get('/overview', wrap(async (_req, res) => {
    const [products, status, runs, tenantCounts, domainRows, activity, uptime, telemetry, meta, google, newest] = await Promise.all([
      q('select key, name, base_url, health_url, kind, data_scope, enabled, sort from core.products order by sort, key'),
      q('select * from core.product_status'),
      q('select * from core.collector_runs'),
      q(`select product_key, count(*)::int as tenants,
                count(*) filter (where status in ('live','active'))::int as live,
                count(*) filter (where created_at > now() - interval '30 days')::int as new_30d
           from core.tenants where gone_at is null group by product_key`),
      q(`select d.product_key, d.tenant_id, t.name as tenant_name, d.host, d.state, d.first_seen_at, d.last_check_error, d.gone_at from core.domains d
           left join core.tenants t on t.product_key = d.product_key and t.tenant_id = d.tenant_id`),
      q(`select distinct on (product_key) * from core.activity_daily order by product_key, day desc`),
      q(`select product_key, count(*)::int as checks, count(*) filter (where ok)::int as passed
           from core.health_checks where checked_at > now() - interval '24 hours' group by product_key`),
      q('select product_key, max(closed_at) as last_closed_at from core.telemetry_days group by product_key'),
      metaOverview(),
      googleOverview(),
      q(`select t.product_key, t.tenant_id, t.name, t.status, t.created_at, p.name as product_name from core.tenants t join core.products p on p.key = t.product_key
          where t.gone_at is null and t.created_at is not null order by t.created_at desc, t.tenant_id limit 6`),
    ]);
    const items = attentionItems({ products, status, runs, domains: domainRows, telemetry, meta: meta.connections, google: google.connections }, new Date());
    res.json({
      products: products.map((p) => ({
        ...p,
        reader_env: p.data_scope !== 'health_only' ? readerEnvName(p.key) : null,
        status: status.find((s) => s.product_key === p.key) || null,
        runs: runs.filter((x) => x.product_key === p.key),
        counts: {
          tenants: tenantCounts.find((t) => t.product_key === p.key) || null,
          domains: domainRows.filter((d) => d.product_key === p.key && !d.gone_at).length,
        },
        activity: activity.find((a) => a.product_key === p.key) || null,
        uptime_24h: uptime.find((u) => u.product_key === p.key) || null,
      })),
      attention: items,
      newest_tenants: newest,
      generated_at: new Date().toISOString(),
    });
  }));

  r.get('/products/:key/checks', wrap(async (req, res) => {
    const key = await productParam(req.params.key, await productKeys());
    const hours = Math.min(Math.max(Number(req.query.hours) || 24, 1), 24 * 30);
    res.json({ checks: await q(
      `select checked_at, ok, http_status, latency_ms, error from core.health_checks
        where product_key = $1 and checked_at > now() - make_interval(hours => $2) order by checked_at desc limit 2000`, [key, hours]) });
  }));

  r.patch('/products/:key', wrap(async (req, res) => {
    const key = await productParam(req.params.key, await productKeys());
    const b = req.body || {};
    const sets = {};
    for (const f of ['health_url', 'base_url']) {
      if (b[f] === undefined) continue;
      const v = String(b[f]).trim();
      if (!/^https?:\/\/[^\s]+$/.test(v)) throw new HttpError(400, 'VALIDATION', `${f === 'health_url' ? 'The health address' : 'The address'} must start with https:// or http://.`);
      sets[f] = v;
    }
    if (b.enabled !== undefined) {
      if (typeof b.enabled !== 'boolean') throw new HttpError(400, 'VALIDATION', 'enabled must be true or false.');
      sets.enabled = b.enabled;
    }
    if (!Object.keys(sets).length) throw new HttpError(400, 'VALIDATION', 'Nothing to change.');
    const before = (await q('select health_url, base_url, enabled from core.products where key = $1', [key]))[0];
    const cols = Object.keys(sets);
    const row = (await q(`update core.products set ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() where key = $1 returning *`,
      [key, ...cols.map((c) => sets[c])]))[0];
    const from = Object.fromEntries(cols.map((c) => [c, before[c]]));
    await audit({ operatorId: /** @type {any} */ (req).operator.id, action: 'product.update', target: key, detail: { from, to: sets }, ip: req.ip || null });
    res.json({ product: row });
  }));

  r.get('/tenants', wrap(async (req, res) => {
    const keys = await productKeys();
    const product = await productParam(req.query.product, keys);
    const includeGone = req.query.include_gone === '1';
    const search = String(req.query.q || '').trim().toLowerCase();
    const rows = await q(
      `select t.*, p.name as product_name,
              (select count(*)::int from core.domains d where d.product_key = t.product_key and d.tenant_id = t.tenant_id and d.gone_at is null) as domains
         from core.tenants t join core.products p on p.key = t.product_key
        where ($1::text is null or t.product_key = $1) and ($2 or t.gone_at is null)
          and ($3 = '' or lower(t.name) like '%' || $3 || '%' or lower(coalesce(t.slug, '')) like '%' || $3 || '%')
        order by p.sort, lower(t.name) limit 2000`, [product, includeGone, search]);
    const runs = await q(`select product_key, state, last_ok_at, last_error, last_attempt_at from core.collector_runs where collector = 'directory'`);
    res.json({ tenants: rows, runs });
  }));

  // Everything SimplexCore knows about one tenant, for the panel that opens from its name on any page (D42).
  r.get('/tenants/:product/:tenant', wrap(async (req, res) => {
    const product = /** @type {string} */ (await productParam(req.params.product, await productKeys()));
    const at = [product, String(req.params.tenant)];
    const tenant = (await q(`select t.*, p.name as product_name from core.tenants t join core.products p on p.key = t.product_key where t.product_key = $1 and t.tenant_id = $2`, at))[0];
    if (!tenant) throw new HttpError(404, 'NO_SUCH_TENANT', 'SimplexCore hasn\'t read a tenant like that from this platform.');
    const [domains, logo, presence, meta, google, traffic] = await Promise.all([
      q('select host, is_primary, state, verified_at, last_check_at, last_check_error from core.domains where product_key = $1 and tenant_id = $2 and gone_at is null order by is_primary desc, host', at),
      q('select state, host, why, checked_at from core.tenant_logos where product_key = $1 and tenant_id = $2', at),
      q(`select c.id::text as company_id, c.name, s.id::text as scan_id, s.score, s.status, s.created_at from core.company_links l join core.companies c on c.id = l.company_id
           left join lateral (select id, score, status, created_at from core.presence_scans where company_id = c.id and status <> 'withdrawn' order by created_at desc, id desc limit 1) s on true
          where l.product_key = $1 and l.tenant_id = $2`, at),
      q('select state, page_name, ig_username, problem from core.meta_connections where product_key = $1 and tenant_id = $2', at),
      q('select state, title, address, problem from core.google_connections where product_key = $1 and tenant_id = $2', at),
      siteTraffic(at[0], at[1], 28),
    ]);
    res.json({ tenant, domains, logo: logo[0] || null, presence: presence[0] || null, meta: meta[0] || null, google: google[0] || null,
      traffic: { state: traffic.state, since: traffic.since, closed_through: traffic.closed_through, visits: traffic.visits, follow_through: traffic.follow_through } });
  }));

  // Tenants' logos (D42): the versions, for the pages to know which exist, and one picture. Kept copies only.
  r.get('/logos', wrap(async (_req, res) => { res.json({ logos: await logoIndex() }); }));
  r.get('/logos/:product/:tenant', wrap(async (req, res) => {
    const l = await logoOf(String(req.params.product), String(req.params.tenant));
    if (!l) throw new HttpError(404, 'NO_LOGO', 'There is no logo for this tenant.');
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': req.query.v === l.sha ? 'private, max-age=31536000, immutable' : 'private, no-cache' }).send(l.png);
  }));

  r.get('/domains', wrap(async (req, res) => {
    const product = await productParam(req.query.product, await productKeys());
    const rows = await q(
      `select d.*, p.name as product_name, t.name as tenant_name, t.status as tenant_status
         from core.domains d join core.products p on p.key = d.product_key
         left join core.tenants t on t.product_key = d.product_key and t.tenant_id = d.tenant_id
        where ($1::text is null or d.product_key = $1) and d.gone_at is null
        order by p.sort, d.state, d.host limit 5000`, [product]);
    const runs = await q(`select product_key, state, last_ok_at, last_error, last_attempt_at from core.collector_runs where collector = 'directory'`);
    res.json({ domains: rows, runs });
  }));

  r.get('/activity', wrap(async (req, res) => {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const rows = await q(`select a.*, p.name as product_name from core.activity_daily a join core.products p on p.key = a.product_key
                           where a.day > current_date - $1::int order by p.sort, a.day`, [days]);
    const runs = await q(`select product_key, state, last_ok_at, last_error, last_attempt_at from core.collector_runs where collector = 'activity'`);
    res.json({ activity: rows, runs });
  }));

  r.get('/alerts', wrap(async (_req, res) => {
    res.json({ ...alertTargets(), alerts: await q(
      `select a.id, a.kind, a.subject, a.state, a.attempts, a.last_error, a.created_at, a.sent_at, p.name as product_name
         from core.alerts a left join core.products p on p.key = a.product_key order by a.created_at desc, a.id desc limit 50`) });
  }));

  r.post('/alerts/test', wrap(async (req, res) => {
    const t = alertTargets();
    if (!t.configured) throw new HttpError(409, 'ALERTS_NOT_CONFIGURED', 'Alerts are not set up yet: SXC_RESEND_KEY, SXC_ALERT_FROM and SXC_ALERT_TO are needed on the server.');
    const id = await enqueue(corePool(), 'test', null, {});
    await sendPending({ only: id });
    const row = (await q('select id, state, last_error, sent_at from core.alerts where id = $1', [id]))[0];
    await audit({ operatorId: /** @type {any} */ (req).operator.id, action: 'alerts.test', target: t.to.join(', '), detail: { state: row.state }, ip: req.ip || null });
    if (row.state !== 'sent') throw new HttpError(502, 'ALERT_NOT_SENT', `The test alert was not sent: ${row.last_error || 'unknown reason'}. It will be retried with the next check.`);
    res.json({ alert: row, to: t.to });
  }));

  r.get('/audit', wrap(async (_req, res) => {
    res.json({ entries: await q(`select a.at, a.action, a.target, a.detail, o.email as operator from core.audit_log a
                                   left join core.operators o on o.id = a.operator_id order by a.at desc limit 200`) });
  }));

  r.use((req, _res, next) => next(new HttpError(404, 'NOT_FOUND', `No such API: ${req.method} ${req.originalUrl}`)));
  return r;
}
