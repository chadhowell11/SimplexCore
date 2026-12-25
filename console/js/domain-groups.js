// Domains under the tenant each belongs to (D42). Pure: no DOM, so a unit test can hold it. A domain whose tenant isn't
// known is never dropped: it goes under "No tenant" for its platform, last.

/** Anything but a working address needs a look. @param {{ state: string }} d */
export const needsLook = (d) => d.state !== 'active';

/**
 * @param {any[]} domains rows of GET /api/domains, already in platform order
 * @param {{ search?: string, attention?: boolean }} [f] a search matches the address or the tenant's name; a tenant that
 *   matches by name keeps all its domains
 * @returns {Array<{ product_key: string, product_name: string, tenant_id: string|null, name: string|null, status: string|null, domains: any[], look: number }>}
 */
export function groupDomains(domains, { search = '', attention = false } = {}) {
  const q = search.trim().toLowerCase();
  const platforms = [...new Set(domains.map((d) => d.product_key))];
  const groups = new Map();
  for (const d of domains) {
    if (attention && !needsLook(d)) continue;
    if (q && !d.host.toLowerCase().includes(q) && !(d.tenant_name || '').toLowerCase().includes(q)) continue;
    const known = d.tenant_id != null && d.tenant_name;
    const key = JSON.stringify([d.product_key, known ? d.tenant_id : null]);
    if (!groups.has(key)) groups.set(key, { product_key: d.product_key, product_name: d.product_name, tenant_id: known ? d.tenant_id : null, name: known ? d.tenant_name : null, status: known ? d.tenant_status || null : null, domains: [], look: 0 });
    const g = groups.get(key);
    g.domains.push(d);
    if (needsLook(d)) g.look += 1;
  }
  for (const g of groups.values()) g.domains.sort((a, b) => Number(!!b.is_primary) - Number(!!a.is_primary) || a.host.localeCompare(b.host));
  return [...groups.values()].sort((a, b) => platforms.indexOf(a.product_key) - platforms.indexOf(b.product_key)
    || Number(a.name === null) - Number(b.name === null) || (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }));
}
