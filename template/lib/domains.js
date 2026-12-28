// @ts-check
// A tenant's own web address, from added to active (@simplexit/domains). The registry already routes a pending one, so it
// works the moment DNS arrives; links and redirects use it only once it is verified.
import { checkCustomHost, checkDomain, dnsInstructions, hostingProvider, isProbeOutage, newVerifyToken, nextCheckDue, proofBody, proofPath, STATUS_WORDS } from '@simplexit/domains';
import { env } from './env.js';
import { platformQuery, platformTx } from './db.js';
import { HttpError, invalid, notFound } from './errors.js';
import { queueEmail } from './email.js';
import { PLATFORM } from './platform.js';
import { tenants } from './registry.js';

const RENDER_APEX_IP = '216.24.57.1'; // Render's address for a bare domain (docs/OWNER-STEPS.md says how to check it)
const provider = () => hostingProvider({ apiKey: env('renderKey'), serviceId: env('renderService') });
/** null until Render's own host name is set: then nobody can be told where to point a domain. */
export const domainsConfigured = () => !!env('renderHost');
export const PROOF_PATH = proofPath(PLATFORM.key);
/** @param {string} host @param {string} tenantId */
export const proof = (host, tenantId) => proofBody(PLATFORM.key, host, tenantId, String(env('secret')));

/** @param {string} tenantId */
export async function listDomains(tenantId) {
  const rows = (await platformQuery('select id, host, is_primary, status, verify_token, last_check_at, last_check_error from platform.tenant_domains where tenant_id = $1 order by created_at', [tenantId])).rows;
  return rows.map(({ verify_token, ...d }) => ({ ...d, words: STATUS_WORDS[/** @type {'active'} */ (d.status)],
    records: domainsConfigured() && ['pending_dns', 'pending_tls', 'failed'].includes(d.status) ? dnsInstructions(d.host, { token: verify_token, target: String(env('renderHost')), apexIp: RENDER_APEX_IP, brand: PLATFORM }) : [] }));
}

/** @param {string} tenantId @param {unknown} raw */
export async function addDomain(tenantId, raw) {
  if (!domainsConfigured()) throw new HttpError(503, 'NOT_CONFIGURED', "Adding a domain isn't set up on this server yet. Nothing was saved.");
  const c = checkCustomHost(String(raw || ''), String(env('baseDomain')));
  if (!c.ok) throw invalid(c.reason, 'host');
  const r = await platformQuery(`insert into platform.tenant_domains (tenant_id, host, verify_token, is_primary)
    values ($1, $2, $3, not exists (select 1 from platform.tenant_domains where tenant_id = $1 and is_primary)) on conflict (host) do nothing returning id`, [tenantId, c.host, newVerifyToken()]);
  if (!r.rows[0]) throw new HttpError(409, 'DOMAIN_TAKEN', `${c.host} is already in use here. If it's yours, use Ask ${PLATFORM.name}.`);
  const added = await provider().add(c.host);
  if (!added.ok) await platformQuery('update platform.tenant_domains set status = $2, last_check_error = $3 where id = $1', [r.rows[0].id, added.permanent ? 'failed' : 'pending_dns', added.error]);
  await tenants().refresh();
  return r.rows[0].id;
}

/** @param {string} tenantId @param {string} id */
export async function removeDomain(tenantId, id) {
  const d = (await platformQuery('select host from platform.tenant_domains where id = $1 and tenant_id = $2', [id, tenantId])).rows[0];
  if (!d) throw notFound();
  const gone = await provider().remove(d.host);
  if (!gone.ok) throw new HttpError(503, 'HOSTING_UNAVAILABLE', "The hosting provider didn't remove it, so nothing was changed. Try again in a moment.");
  await platformQuery('delete from platform.tenant_domains where id = $1 and tenant_id = $2', [id, tenantId]);
  await tenants().refresh();
}

/** Only a verified domain can be the main address. @param {string} tenantId @param {string} id */
export async function makePrimary(tenantId, id) {
  await platformTx(async (q) => {
    const d = (await q('select verified_at from platform.tenant_domains where id = $1 and tenant_id = $2 for update', [id, tenantId])).rows[0];
    if (!d) throw notFound();
    if (!d.verified_at) throw new HttpError(409, 'NOT_VERIFIED', "This domain isn't connected yet, so it can't be the main address.");
    await q('update platform.tenant_domains set is_primary = false where tenant_id = $1 and is_primary', [tenantId]);
    await q('update platform.tenant_domains set is_primary = true where id = $1', [id]);
  });
  await tenants().refresh();
}

/** Check one tenant's domains now, or (no tenant) every one that is due. @param {{ tenantId?: string, now?: Date }} [o] */
export async function checkDomains({ tenantId, now = new Date() } = {}) {
  const all = (await platformQuery('select * from platform.tenant_domains where $1::uuid is null or tenant_id = $1', [tenantId || null])).rows;
  const due = tenantId ? all : all.filter((d) => nextCheckDue(d.status, d.created_at.getTime(), d.last_check_at && d.last_check_at.getTime(), now.getTime()));
  const opts = { label: PLATFORM.key, secret: String(env('secret')), provider: provider() };
  const rowOf = (/** @type {any} */ d) => ({ host: d.host, status: d.status, failures: d.failures, token: d.verify_token, tenantId: d.tenant_id });
  const results = await Promise.all(due.map(async (d) => ({ d, r: await checkDomain(rowOf(d), opts) })));
  // Every live domain failing at once is our outage, not theirs: it isn't counted against them.
  const outage = !tenantId && isProbeOutage(results.map(({ d, r }) => ({ live: ['active', 'degraded'].includes(d.status), probe: r.facts.probe })));
  for (const { d, r } of results) {
    if (outage && ['active', 'degraded'].includes(d.status)) continue;
    const saved = await platformQuery(`update platform.tenant_domains set status = $2, failures = $3, last_check_error = $4, last_check_at = $5,
      verified_at = case when $6 then coalesce(verified_at, $5) else null end where id = $1 and status = $7`, [d.id, r.status, r.failures, r.error, now, r.verified, d.status]);
    if (r.notify && saved.rowCount === 1) await notifyOwners(d, r);
  }
  if (due.length) await tenants().refresh();
  return due.length;
}
/** @param {any} d @param {{ status: string, error: string | null }} r */
async function notifyOwners(d, r) {
  const owners = (await platformQuery("select email from public.memberships where tenant_id = $1 and role = 'owner'", [d.tenant_id])).rows;
  for (const o of owners) await queueEmail({ tenantId: d.tenant_id, to: o.email, template: 'domain_status', data: { host: d.host, status: r.status, error: r.error } }).catch((e) => console.error('domain notice not queued:', e.message));
}
