// @ts-check
// Where a browser may be sent back to after connecting an account (D31, D43, D44, D55): one of the tenant's own live
// addresses, and nowhere else. Shared by every connection (Meta, Google).
import { corePool } from './db.js';

/** A tenant's own live address, or null. @param {string} product @param {string} tenant @param {unknown} url */
export async function returnAddress(product, tenant, url) {
  let u; try { u = new URL(String(url)); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash || u.href.length > 1000) return null;
  // Its own working domain, or <slug>.<platform's domain>: TatamiWay and MorphSight answer there without a domain row (D43, D44).
  const ok = await corePool().query(`select 1 from core.domains d join core.tenants t using (product_key, tenant_id)
      where d.product_key = $1 and d.tenant_id = $2 and d.host = $3 and d.state = 'active' and d.gone_at is null and t.gone_at is null
    union all
    select 1 from core.tenants t join core.products p on p.key = t.product_key
      where t.product_key = $1 and t.tenant_id = $2 and t.gone_at is null and t.slug ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'
        and $3 = t.slug || '.' || substring(p.base_url from '^https?://(?:www\\.)?([^/:]+)')`, [product, tenant, u.hostname]);
  return ok.rows.length ? u.toString() : null;
}
