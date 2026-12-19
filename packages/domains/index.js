// @ts-check
// @simplexit/domains: a tenant's own domain, from "add" to "active" (PLATFORM-STANDARD §4).
//
// Derived from MorphSight (app/lib/domains/: state.ts, hostname.ts, proof.ts, probe.ts, provider.ts), which the
// standard names as the one to copy, with Restful's port of the Render provider (lib/hosting.js). The rules:
//   - Ownership is proven by a TXT record, and the HTTPS probe asks the new host for a proof only this platform can
//     make for this host and tenant (an HMAC). A domain pointed at someone else's server, or at another platform on
//     the same host, cannot pass.
//   - States: pending_dns, pending_tls, active, degraded, failed. Pending is never failed, however long it waits. An
//     active domain degrades only after three failed probes in a row, and keeps routing while degraded. A round in
//     which every live domain failed is our outage, not theirs, and isn't counted.
//   - Render's API adds and verifies the domain when its key is set; without it the provider is "manual".
//   - Nothing here throws on a network failure: Render or DNS being down is a result.
// Drift found: Restful proves a domain by /healthz answering a body with `registry` and `write` keys, which shows the
// host reaches some Restful deploy (a staging copy would pass too) but not which restaurant. TatamiWay asks
// /api/tenant-config for the slug, following redirects. Neither has a TXT step. This package closes both gaps.
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';

/** @typedef {'pending_dns' | 'pending_tls' | 'active' | 'degraded' | 'failed'} DomainStatus */
/** @typedef {'txt' | 'provider' | 'probe'} CheckStep */
/**
 * @typedef {{ txt: boolean, provider: 'verified' | 'unverified' | 'rejected' | null, probe: boolean, probeOutage?: boolean, error?: string }} CheckFacts
 *   provider null: no provider configured (manual).
 * @typedef {{ status: DomainStatus, failures: number, step: CheckStep | null, error: string | null, verified: boolean, notify: boolean }} Transition
 */

export const DEGRADE_AFTER = 3;
export const STATUSES = Object.freeze(/** @type {const} */ (['pending_dns', 'pending_tls', 'active', 'degraded', 'failed']));
/** Words for a person. Pending reads as waiting, never as broken. */
export const STATUS_WORDS = Object.freeze({
  pending_dns: 'Waiting for DNS', pending_tls: 'Waiting for the certificate', active: 'Active', degraded: 'Not answering (still routed)', failed: 'Refused',
});

/**
 * The state machine. Pure.
 * @param {DomainStatus} current @param {number} failures @param {CheckFacts} f @returns {Transition}
 */
export function nextStatus(current, failures, f) {
  const live = current === 'active' || current === 'degraded';
  if (f.provider === 'rejected') return { status: 'failed', failures, step: 'provider', error: f.error ?? 'The hosting provider refused this domain.', verified: false, notify: current !== 'failed' };
  if (live) {
    if (f.probe) return { status: 'active', failures: 0, step: null, error: null, verified: true, notify: current === 'degraded' };
    if (f.probeOutage) return { status: current, failures, step: 'probe', error: f.error ?? 'Probe outage: not counted.', verified: true, notify: false };
    const n = failures + 1;
    const degraded = n >= DEGRADE_AFTER;
    return { status: degraded ? 'degraded' : current, failures: n, step: 'probe', error: f.error ?? 'The domain did not answer with this site.', verified: true, notify: degraded && current !== 'degraded' };
  }
  if (!f.txt) return { status: 'pending_dns', failures: 0, step: 'txt', error: f.error ?? 'The ownership TXT record was not found yet.', verified: false, notify: false };
  if (f.provider === 'unverified') return { status: 'pending_dns', failures: 0, step: 'provider', error: f.error ?? 'The hosting provider has not verified the DNS yet.', verified: false, notify: false };
  if (!f.probe) return { status: 'pending_tls', failures: 0, step: 'probe', error: f.error ?? 'Waiting for the certificate and routing.', verified: false, notify: false };
  return { status: 'active', failures: 0, step: null, error: null, verified: true, notify: true };
}

/**
 * Is a domain due for its background check? Live: hourly. Pending: every 10 minutes for 3 days, hourly to 14 days,
 * then daily. Failed: never (a person retries it). Times in ms.
 * @param {DomainStatus} status @param {number} createdAt @param {number | null} lastCheckAt @param {number} now
 */
export function nextCheckDue(status, createdAt, lastCheckAt, now) {
  const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  if (status === 'failed') return false;
  const since = lastCheckAt == null ? Infinity : now - lastCheckAt;
  if (status === 'active' || status === 'degraded') return since >= HOUR - MIN;
  const age = now - createdAt;
  const every = age < 72 * HOUR ? 10 * MIN : age < 14 * DAY ? HOUR : DAY;
  return since >= every - MIN;
}

/** This round's live probes all failed, and there were at least two: our outage. @param {{ live: boolean, probe: boolean }[]} results */
export function isProbeOutage(results) {
  const live = results.filter((r) => r.live);
  return live.length >= 2 && live.every((r) => !r.probe);
}

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
/** Two-label public suffixes people commonly register under. Not exhaustive: an unlisted one means "CNAME" instructions. */
const TWO_LABEL_SUFFIXES = new Set(['co.uk', 'org.uk', 'me.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'com.br', 'com.mx', 'co.za', 'co.jp', 'com.sg']);

/** What a person typed to a host: no scheme, path or trailing dot. @param {string} raw */
export const normalizeCustomHost = (raw) => String(raw || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '');
/** @param {string} host */
export function isApex(host) {
  const labels = host.split('.');
  return labels.length === (TWO_LABEL_SUFFIXES.has(labels.slice(-2).join('.')) ? 3 : 2);
}
/** The DNS zone people edit: example.com or example.co.uk. @param {string} host */
export function zoneOf(host) {
  const labels = host.split('.');
  return labels.slice(TWO_LABEL_SUFFIXES.has(labels.slice(-2).join('.')) ? -3 : -2).join('.');
}
/** A name relative to its zone, as DNS hosts ask for it: '@', 'www', '_restful.shop'. @param {string} name @param {string} zone */
export const relativeName = (name, zone) => (name === zone ? '@' : name.endsWith(`.${zone}`) ? name.slice(0, -(zone.length + 1)) : name);
/** example.com and www.example.com are a pair. @param {string} host */
export function wwwPair(host) {
  if (host.startsWith('www.')) return host.slice(4);
  return isApex(host) ? `www.${host}` : null;
}
/** The www half of a pair shares the apex's TXT record. @param {string} host */
export const ownershipHost = (host) => (host.startsWith('www.') && isApex(host.slice(4)) ? host.slice(4) : host);

/**
 * Is this a domain a tenant may add? Refuses IPs, malformed names and addresses under the platform's own domain
 * (those are given automatically).
 * @param {string} raw @param {string} platformDomain @param {{ allowLocalhost?: boolean }} [o]
 * @returns {{ ok: true, host: string, apex: boolean } | { ok: false, reason: string }}
 */
export function checkCustomHost(raw, platformDomain, { allowLocalhost = false } = {}) {
  const host = normalizeCustomHost(raw);
  if (!host || host.length > 253) return { ok: false, reason: 'Enter a domain like example.com or www.example.com.' };
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return { ok: false, reason: 'Use a domain name, not an IP address.' };
  const labels = host.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return { ok: false, reason: 'That is not a valid domain name.' };
  const platform = String(platformDomain || '').toLowerCase();
  if (platform && (host === platform || host.endsWith(`.${platform}`))) return { ok: false, reason: `Addresses under ${platform} are given automatically. Add your own domain instead.` };
  if (host === 'localhost' || host.endsWith('.localhost')) return allowLocalhost ? { ok: true, host, apex: labels.length === 2 } : { ok: false, reason: 'localhost addresses only work in development.' };
  if (/^\d+$/.test(labels[labels.length - 1])) return { ok: false, reason: 'That is not a valid domain name.' };
  return { ok: true, host, apex: isApex(host) };
}

/** A fresh verification token for a domain row. */
export const newVerifyToken = () => randomBytes(18).toString('base64url');

/**
 * The records a person adds at their DNS host, names relative to the zone (what GoDaddy, Namecheap and Cloudflare ask
 * for). `brand` names the TXT record: `_<label>.<host>` with value `<label>-verify=<token>` (MorphSight's are
 * `_morphsight` and `ms-verify`; pass `{ label: 'morphsight', valuePrefix: 'ms-verify' }` to keep them).
 * @param {string} host @param {{ token: string, target: string, apexIp: string, brand: { label: string, name: string, valuePrefix?: string } }} o
 * @returns {{ purpose: string, type: 'TXT' | 'CNAME' | 'A', name: string, value: string, note?: string }[]}
 */
export function dnsInstructions(host, { token, target, apexIp, brand }) {
  if (!/^[a-z0-9-]+$/.test(brand.label)) throw new Error('brand.label is one DNS label');
  const zone = zoneOf(host);
  /** @type {{ purpose: string, type: 'TXT' | 'CNAME' | 'A', name: string, value: string, note?: string }[]} */
  const records = [{ purpose: 'Proves you own the domain', type: 'TXT', name: relativeName(`_${brand.label}.${ownershipHost(host)}`, zone), value: `${brand.valuePrefix || `${brand.label}-verify`}=${token}` }];
  if (isApex(host)) records.push({ purpose: `Points the domain at ${brand.name}`, type: 'A', name: '@', value: apexIp, note: `Or an ALIAS/ANAME record to ${target}, if your DNS host offers one.` });
  else records.push({ purpose: `Points the address at ${brand.name}`, type: 'CNAME', name: relativeName(host, zone), value: target });
  return records;
}

/**
 * Does the ownership TXT record carry this token? DNS failing is "not yet", never an error.
 * @param {string} host @param {string} token @param {{ label: string, valuePrefix?: string, resolveTxt?: (name: string) => Promise<string[][]> }} o
 */
export async function checkTxt(host, token, { label, valuePrefix, resolveTxt }) {
  const resolve = resolveTxt || (await import('node:dns/promises')).resolveTxt;
  const want = `${valuePrefix || `${label}-verify`}=${token}`;
  try { return (await resolve(`_${label}.${ownershipHost(host)}`)).some((parts) => parts.join('') === want); } catch { return false; }
}

/** The path the probe asks for. @param {string} label */
export const proofPath = (label) => `/.well-known/${label}-domain`;
/** @param {string} label @param {string} host @param {string} tenantId @param {string} secret */
export const proofFor = (label, host, tenantId, secret) => createHmac('sha256', secret).update(`${label}-domain:${host}:${tenantId}`).digest('hex');
/** What the proof path answers on a tenant's host. @param {string} label @param {string} host @param {string} tenantId @param {string} secret */
export const proofBody = (label, host, tenantId, secret) => ({ host, tenant: tenantId, proof: proofFor(label, host, tenantId, secret) });
/**
 * @param {unknown} body @param {string} label @param {string} host @param {string} tenantId @param {string} secret
 */
export function checkProof(body, label, host, tenantId, secret) {
  const b = /** @type {any} */ (body || {});
  if (b.host !== host || b.tenant !== tenantId || typeof b.proof !== 'string' || b.proof.length !== 64) return false;
  const want = Buffer.from(proofFor(label, host, tenantId, secret), 'hex'), got = Buffer.from(b.proof, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * The HTTPS probe: GET https://<host><proofPath> with valid TLS (fetch checks it), no redirects, a short timeout, and
 * the answer checked against the proof. Never throws.
 * @param {string} host @param {{ label: string, tenantId: string, secret: string, fetchImpl?: typeof fetch, timeoutMs?: number }} o
 * @returns {Promise<{ ok: boolean, error: string | null }>}
 */
export async function probeDomain(host, { label, tenantId, secret, fetchImpl, timeoutMs = 8000 }) {
  const f = fetchImpl || fetch;
  let res;
  try { res = await f(`https://${host}${proofPath(label)}`, { redirect: 'manual', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) }); } catch (e) {
    const err = /** @type {any} */ (e);
    const why = String((err.cause && (err.cause.code || err.cause.message)) || err.message);
    return { ok: false, error: /CERT|SSL|TLS|self.signed/i.test(why) ? `No valid certificate yet (${why}).` : `Could not reach the domain (${why}).` };
  }
  if (res.status !== 200) return { ok: false, error: `The domain answered ${res.status} instead of this site.` };
  const body = await res.json().catch(() => null);
  return checkProof(body, label, host, tenantId, secret) ? { ok: true, error: null } : { ok: false, error: 'The domain answered, but not as this site for this tenant.' };
}

/**
 * @typedef {{ ok: true, id: string | null, verified: boolean } | { ok: false, permanent: boolean, error: string }} ProviderResult
 * @typedef {{ name: 'render' | 'manual', add: (host: string) => Promise<ProviderResult>, verify: (host: string) => Promise<ProviderResult>, remove: (host: string) => Promise<{ ok: boolean, error?: string }> }} DomainProvider
 */

/** No API key: the operator adds the domain in Render's dashboard by hand. @returns {DomainProvider} */
export function manualProvider() {
  return { name: 'manual', async add() { return { ok: true, id: null, verified: false }; }, async verify() { return { ok: true, id: null, verified: false }; }, async remove() { return { ok: true }; } };
}

/**
 * Render's API (https://api.render.com/v1/services/{serviceId}/custom-domains). A 4xx other than 404 or 429 is the
 * domain's problem (permanent); a 5xx, a 429 or no answer is Render's (try later).
 * @param {{ apiKey: string, serviceId: string, fetchImpl?: typeof fetch, timeoutMs?: number }} o @returns {DomainProvider}
 */
export function renderProvider({ apiKey, serviceId, fetchImpl, timeoutMs = 10_000 }) {
  const f = fetchImpl || fetch;
  const base = `https://api.render.com/v1/services/${encodeURIComponent(serviceId)}/custom-domains`;
  const headers = { authorization: `Bearer ${apiKey}`, accept: 'application/json', 'content-type': 'application/json' };
  /** @param {Response} res */
  const read = async (res) => { try { return await res.json(); } catch { return {}; } };
  /** @param {Response} res @returns {Promise<ProviderResult>} */
  const toResult = async (res) => {
    const body = await read(res);
    const d = Array.isArray(body) ? body[0] : body;
    if (res.ok) return { ok: true, id: (d && d.id) || null, verified: !!d && d.verificationStatus === 'verified' };
    return { ok: false, permanent: res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 404, error: String((d && d.message) || `Render answered ${res.status}`) };
  };
  /** @param {string} method @param {string} path @param {unknown} [body] */
  const call = async (method, path, body) => {
    try { return await f(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) }); } catch (e) { return new Response(JSON.stringify({ message: `Could not reach Render: ${/** @type {Error} */ (e).message}` }), { status: 503 }); }
  };
  /** @type {DomainProvider} */
  const p = {
    name: 'render',
    async add(host) { const res = await call('POST', '', { name: host }); return res.status === 409 ? p.verify(host) : toResult(res); },
    async verify(host) {
      const res = await call('POST', `/${encodeURIComponent(host)}/verify`);
      if (!res.ok && res.status !== 404) return toResult(res);
      return toResult(await call('GET', `/${encodeURIComponent(host)}`));
    },
    async remove(host) {
      const res = await call('DELETE', `/${encodeURIComponent(host)}`);
      if (res.ok || res.status === 404) return { ok: true };
      const body = await read(res);
      return { ok: false, error: String((body && body.message) || `Render answered ${res.status}`) };
    },
  };
  return p;
}

/** Render when both the key and the service id are given, else manual. @param {{ apiKey?: string | null, serviceId?: string | null, fetchImpl?: typeof fetch }} o */
export const hostingProvider = ({ apiKey, serviceId, fetchImpl }) => (apiKey && serviceId ? renderProvider({ apiKey, serviceId, fetchImpl }) : manualProvider());

/**
 * One check of one domain: TXT, provider, probe, then the state machine. The caller saves the transition and, when
 * `notify`, tells the owner. Never throws for DNS, Render or the network.
 * @param {{ host: string, status: DomainStatus, failures: number, token: string, tenantId: string }} row
 * @param {{ label: string, valuePrefix?: string, secret: string, provider: DomainProvider, probeOutage?: boolean,
 *   resolveTxt?: (name: string) => Promise<string[][]>, fetchImpl?: typeof fetch }} o
 */
export async function checkDomain(row, { label, valuePrefix, secret, provider, probeOutage = false, resolveTxt, fetchImpl }) {
  const live = row.status === 'active' || row.status === 'degraded';
  const txt = live ? true : await checkTxt(row.host, row.token, { label, valuePrefix, resolveTxt });
  /** @type {CheckFacts['provider']} */ let prov = null;
  let error;
  if (provider.name !== 'manual' && (txt || live)) {
    const r = await provider.verify(row.host);
    prov = r.ok ? (r.verified ? 'verified' : 'unverified') : r.permanent ? 'rejected' : 'unverified';
    if (!r.ok) error = r.error;
  }
  const pr = (txt && prov !== 'unverified' && prov !== 'rejected') || live ? await probeDomain(row.host, { label, tenantId: row.tenantId, secret, fetchImpl }) : { ok: false, error: null };
  const facts = { txt, provider: prov, probe: pr.ok, probeOutage, ...(error || pr.error ? { error: error || pr.error || undefined } : {}) };
  return { facts, ...nextStatus(row.status, row.failures, facts) };
}
