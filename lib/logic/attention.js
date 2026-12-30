// @ts-check
// What needs a person today, worked out from the rows the console already has. Pure: `now` is an input.
// Each item names the product, what is wrong, since when, the page that shows it (`href`), and the tenant when it is one's. Order: critical first, then warnings, then notes.

export const STALE_AFTER_MS = 60 * 60 * 1000;          // a collector with no good read for an hour
export const DOMAIN_PENDING_WARN_MS = 7 * 24 * 3600e3; // a domain waiting on DNS for a week
export const TELEMETRY_SILENT_MS = 48 * 60 * 60 * 1000; // a platform that hasn't closed a day of counts for two days
const RANK = { critical: 0, warning: 1, note: 2 };

/**
 * @param {{
 *   products: Array<{ key: string, name: string, enabled: boolean, data_scope: string }>,
 *   status: Array<{ product_key: string, state: string, since: string|Date, last_error?: string|null }>,
 *   runs: Array<{ product_key: string, collector: string, state: string, last_ok_at?: string|Date|null, last_error?: string|null }>,
 *   domains: Array<{ product_key: string, tenant_id?: string|null, tenant_name?: string|null, host: string, state: string, first_seen_at: string|Date, last_check_error?: string|null, gone_at?: string|Date|null }>,
 *   telemetry?: Array<{ product_key: string, last_closed_at: string|Date }>,
 *   meta?: Array<{ product_key: string, tenant_id?: string, tenant_name: string, state: string }>,
 *   google?: Array<{ product_key: string, tenant_id?: string, tenant_name: string, state: string }>,
 * }} input
 * @param {Date} now
 */
export function attentionItems({ products, status, runs, domains, telemetry = [], meta = [], google = [] }, now) {
  /** @type {Array<{ level: 'critical'|'warning'|'note', product_key: string, product: string, kind: string, text: string, since: Date|null, href: string, tenant: { tenant_id: string, name: string }|null }>} */
  const items = [];
  const HREF = { health: '/products', collector: '/products', domain: '/domains?attention=1', telemetry: '/traffic', meta: '/meta', google: '/google' };
  const out = { push: (/** @type {any} */ i) => items.push({ tenant: null, ...i, href: HREF[/** @type {keyof typeof HREF} */ (i.kind)] }) };
  const name = (k) => products.find((p) => p.key === k)?.name || k;
  const enabled = new Set(products.filter((p) => p.enabled).map((p) => p.key));

  for (const s of status) {
    if (!enabled.has(s.product_key)) continue;
    if (s.state === 'down') out.push({ level: 'critical', product_key: s.product_key, product: name(s.product_key), kind: 'health', text: `Down: ${s.last_error || 'health check failing'}`, since: new Date(s.since) });
    else if (s.state === 'degraded') out.push({ level: 'warning', product_key: s.product_key, product: name(s.product_key), kind: 'health', text: `Health check failed: ${s.last_error || 'no detail'}`, since: new Date(s.since) });
    else if (s.state === 'slow') out.push({ level: 'note', product_key: s.product_key, product: name(s.product_key), kind: 'health', text: 'Health check is slow', since: new Date(s.since) });
  }

  for (const p of products) {
    if (!p.enabled) continue;
    const collectors = p.data_scope === 'directory' ? ['directory', 'activity'] : p.data_scope === 'activity_only' ? ['activity'] : [];
    for (const collector of collectors) {
      const r = runs.find((x) => x.product_key === p.key && x.collector === collector);
      const label = collector === 'directory' ? 'tenants and domains' : 'activity';
      if (!r || r.state === 'not_configured') {
        out.push({ level: 'note', product_key: p.key, product: p.name, kind: 'collector', text: `Not connected yet: can't read ${label} (owner step: setup/${p.key}.sql)`, since: null });
      } else if (r.state === 'failed') {
        const okAt = r.last_ok_at ? new Date(r.last_ok_at) : null;
        const stale = !okAt || now.getTime() - okAt.getTime() > STALE_AFTER_MS;
        out.push({ level: stale ? 'warning' : 'note', product_key: p.key, product: p.name, kind: 'collector', text: `Couldn't read ${label}: ${r.last_error || 'no detail'}${okAt ? ' (showing the last good read)' : ''}`, since: okAt });
      }
    }
  }

  for (const d of domains) {
    if (d.gone_at || !enabled.has(d.product_key)) continue;
    const tenant = d.tenant_id && d.tenant_name ? { tenant_id: d.tenant_id, name: d.tenant_name } : null;
    if (d.state === 'failed' || d.state === 'degraded') {
      out.push({ level: 'warning', product_key: d.product_key, product: name(d.product_key), kind: 'domain', tenant, text: `${d.host} is ${d.state}${d.last_check_error ? `: ${d.last_check_error}` : ''}`, since: null });
    } else if (d.state.startsWith('pending') && now.getTime() - new Date(d.first_seen_at).getTime() > DOMAIN_PENDING_WARN_MS) {
      out.push({ level: 'note', product_key: d.product_key, product: name(d.product_key), kind: 'domain', tenant, text: `${d.host} has been waiting on DNS or TLS for over a week`, since: new Date(d.first_seen_at) });
    }
  }

  // Only platforms that have closed a day before: one that never started is "not measured yet", not a problem.
  for (const t of telemetry) {
    const at = new Date(t.last_closed_at);
    if (!enabled.has(t.product_key) || now.getTime() - at.getTime() <= TELEMETRY_SILENT_MS) continue;
    out.push({ level: 'warning', product_key: t.product_key, product: name(t.product_key), kind: 'telemetry', text: 'Stopped sending website counts: no day has been closed for over two days', since: at });
  }

  for (const m of meta) {
    if (m.state !== 'reconnect' || !enabled.has(m.product_key)) continue;
    out.push({ level: 'warning', product_key: m.product_key, product: name(m.product_key), kind: 'meta', tenant: m.tenant_id ? { tenant_id: m.tenant_id, name: m.tenant_name } : null, text: `${m.tenant_name}: Facebook has to be connected again before anything can be posted`, since: null });
  }

  for (const g of google) {
    if (g.state !== 'reconnect' || !enabled.has(g.product_key)) continue;
    out.push({ level: 'warning', product_key: g.product_key, product: name(g.product_key), kind: 'google', tenant: g.tenant_id ? { tenant_id: g.tenant_id, name: g.tenant_name } : null, text: `${g.tenant_name}: Google has to be connected again before reviews can be read or anything posted`, since: null });
  }

  return items.sort((a, b) => RANK[a.level] - RANK[b.level] || a.product.localeCompare(b.product));
}
