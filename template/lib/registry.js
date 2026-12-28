// @ts-check
// Which tenant a request belongs to (@simplexit/tenancy). Tenants and domains are rows; a console change calls refresh().
import { createRegistry } from '@simplexit/tenancy';
import { platformQuery } from './db.js';
import { env } from './env.js';

/** @type {ReturnType<typeof createRegistry> | null} */ let registry = null;

async function loadRows() {
  const [t, d, s] = await Promise.all([
    platformQuery('select id, slug, name, status, plan, features, timezone, accent, reply_to from platform.tenants'),
    platformQuery('select tenant_id, host, is_primary, status, verified_at, last_check_error from platform.tenant_domains'),
    platformQuery('select tenant_id, old_slug, expires_at from platform.slug_redirects where expires_at > now()'),
  ]);
  return { tenants: t.rows, domains: d.rows, slugRedirects: s.rows };
}

export function tenants() {
  if (!registry) registry = createRegistry({ base: env('baseDomain'), loadRows });
  return registry;
}
export function resetRegistry() { if (registry) registry.stop(); registry = null; }
/** Where a tenant's own pages live. @param {import('@simplexit/tenancy').Tenant} t */
export const hostOf = (t) => String(t.primaryHost || t.instantHost);
export const consoleHost = () => `console.${env('baseDomain')}`;
