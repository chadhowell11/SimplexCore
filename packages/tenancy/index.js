// @ts-check
// @simplexit/tenancy: which tenant a request's host belongs to (PLATFORM-STANDARD §2–§4).
//
// Derived from Restful (lib/tenants.js, middleware/tenant.js, lib/platform.js), TatamiWay (lib/registry.js,
// middleware/tenant.js) and MorphSight (app/lib/tenancy/resolve.ts, reserved.ts). The rules every one of them keeps:
//   - Tenants and their domains are rows. This package never reads a database: the platform passes `loadRows`, so
//     its own database client (and its own boundary file) stays the only one.
//   - Failure is not absence. A refresh that fails keeps the last good copy; boot refuses to start without one. A
//     host claimed by two tenants refuses the whole copy rather than guess.
//   - An unknown host is never silently another tenant.
//   - Old addresses after a slug change answer a 302 (never 301: the slug can be reused) with path and query kept.
//
// Pure functions first (normalizeHost, buildRegistry, resolveHost, redirectFor), then the stateful registry and the
// Express-style middleware built on them. MorphSight (Next.js proxy) uses the pure ones directly.

/**
 * @typedef {{ id: string, slug: string, status?: string, [k: string]: unknown }} TenantRow
 * @typedef {{ tenant_id: string, host: string, is_primary?: boolean, verified_at?: string | Date | null, last_check_error?: string | null }} DomainRow
 * @typedef {{ tenant_id: string, old_slug: string, expires_at: string | Date }} SlugRedirectRow
 * @typedef {{ tenants: TenantRow[], domains?: DomainRow[], slugRedirects?: SlugRedirectRow[] }} RegistryRows
 * @typedef {TenantRow & { hosts: readonly string[], primaryHost: string | null, canonicalHost: string | null, pendingHost: string | null, instantHost: string | null }} Tenant
 * @typedef {{ byHost: Map<string, Tenant>, bySlug: Map<string, Tenant>, byId: Map<string, Tenant>, oldSlugs: Map<string, { tenant: Tenant, expiresAt: Date }> }} Snapshot
 * @typedef {{ base?: string | null, platformHosts?: readonly string[], consoleLabel?: string, describe?: (row: TenantRow) => Record<string, unknown> }} BuildOptions
 * @typedef {{ kind: 'tenant', tenant: Tenant, via: 'host' | 'instant' | 'local' }
 *   | { kind: 'old_slug', tenant: Tenant }
 *   | { kind: 'console' } | { kind: 'platform' } | { kind: 'unknown' }} HostMatch
 */

/**
 * The slugs no tenant may take. The union of the three platforms' lists (Restful 8, TatamiWay 19, MorphSight 52), so a
 * name reserved anywhere is reserved everywhere. A platform may add its own; it should not remove any.
 */
export const RESERVED_SLUGS = Object.freeze([
  'access', 'account', 'admin', 'api', 'app', 'assets', 'auth', 'beta', 'billing', 'blog', 'cdn', 'console', 'demo',
  'dev', 'docs', 'email', 'files', 'go', 'help', 'hooks', 'img', 'imap', 'login', 'm', 'mail', 'media', 'mobile', 'mx',
  'news', 'ns', 'ns1', 'ns2', 'pay', 'platform', 'pop', 'preview', 'sandbox', 'send', 'shop', 'signup', 'smtp',
  'stage', 'staging', 'static', 'status', 'store', 'stripe', 'support', 'test', 'try', 'webhooks', 'well-known', 'www',
]);

/** Paths a host redirect never moves: health checks, APIs and domain proofs must answer on the host they were asked. */
export const NEVER_REDIRECT = /^\/(healthz|api|\.well-known)(\/|$)/;

/**
 * Lowercase; the first value of a comma list (a proxy's X-Forwarded-Host); no port, no trailing dot; an IPv6 literal
 * loses its brackets ('[::1]:3000' becomes '::1'). Empty string when absent.
 * Drift: Restful strips brackets, MorphSight keeps them and takes the first comma value, TatamiWay keeps a trailing dot.
 * @param {string | null | undefined} raw
 */
export function normalizeHost(raw) {
  if (!raw) return '';
  let h = String(raw).split(',')[0].trim().toLowerCase();
  if (h.startsWith('[')) { const end = h.indexOf(']'); return end > 0 ? h.slice(1, end) : h; }
  const colon = h.indexOf(':');
  if (colon >= 0) h = h.slice(0, colon);
  return h.replace(/\.$/, '');
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Is this a slug a tenant may take? Lowercase letters, digits and dashes, no dash at either end, not reserved, not
 * starting with an underscore. Length is the platform's choice (TatamiWay 1–40, MorphSight 3–40); the default is 3–40.
 * @param {string} slug @param {{ min?: number, max?: number, reserved?: readonly string[] }} [o]
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function checkSlug(slug, { min = 3, max = 40, reserved = RESERVED_SLUGS } = {}) {
  const s = String(slug || '');
  const rule = `A short name is ${min} to ${max} lowercase letters, numbers and dashes, not starting or ending with a dash.`;
  if (s.length < min || s.length > max || !/^[a-z0-9-]+$/.test(s) || s.startsWith('-') || s.endsWith('-')) return { ok: false, reason: rule };
  if (reserved.includes(s)) return { ok: false, reason: `"${s}" is reserved. Choose another short name.` };
  return { ok: true };
}

/** @param {unknown} v */
const isSet = (v) => v !== null && v !== undefined && v !== '' && v !== false;

/**
 * Rows to lookup maps. Pure. Throws when a host is claimed by two tenants or a domain names a tenant that isn't there
 * (the caller keeps the copy it had).
 *
 * Every domain row is claimed, verified or not (TatamiWay), so a domain serves the moment DNS reaches the platform; but
 * links and redirects point only at a verified one. `primaryHost` is where links go: the verified primary, else the
 * instant address `<slug>.<base>`, else the first verified host. `canonicalHost` is where a tenant's other hosts
 * redirect: only an explicit primary that is verified and whose last check passed (Restful D219), else null (no
 * redirect: an alias that shows the site beats a redirect to an address that may not answer).
 * @param {RegistryRows} rows @param {BuildOptions} [o]
 * @returns {Snapshot}
 */
export function buildRegistry(rows, { base = null, platformHosts = [], describe = (r) => ({ ...r }) } = {}) {
  const baseHost = base ? normalizeHost(base) : null;
  const reservedHosts = new Set(platformHosts.map(normalizeHost));
  /** @type {Map<string, Tenant>} */ const byId = new Map();
  /** @type {Map<string, Tenant>} */ const bySlug = new Map();
  /** @type {Map<string, Tenant>} */ const byHost = new Map();
  const domainsOf = new Map();
  for (const d of rows.domains || []) {
    if (!domainsOf.has(d.tenant_id)) domainsOf.set(d.tenant_id, []);
    domainsOf.get(d.tenant_id).push(d);
  }
  const ids = new Set(rows.tenants.map((t) => t.id));
  for (const d of rows.domains || []) if (!ids.has(d.tenant_id)) throw new Error(`domain ${d.host} names a tenant that isn't in the tenant list`);
  for (const r of rows.tenants) {
    const domains = domainsOf.get(r.id) || [];
    const verified = domains.filter((d) => isSet(d.verified_at));
    const hosts = verified.map((d) => normalizeHost(d.host)).sort();
    const primary = domains.find((d) => d.is_primary);
    const instant = baseHost && r.slug ? `${r.slug}.${baseHost}` : null;
    const primaryVerified = primary && isSet(primary.verified_at) ? normalizeHost(primary.host) : null;
    /** @type {Tenant} */
    const t = Object.freeze({
      ...describe(r), id: r.id, slug: r.slug,
      hosts: Object.freeze(hosts),
      primaryHost: primaryVerified || instant || hosts[0] || null,
      canonicalHost: primaryVerified && !isSet(primary && primary.last_check_error) ? primaryVerified : null,
      pendingHost: primary && !primaryVerified ? normalizeHost(primary.host) : null,
      instantHost: instant,
    });
    byId.set(t.id, t);
    if (bySlug.has(t.slug)) throw new Error(`slug ${t.slug} is used by two tenants`);
    bySlug.set(t.slug, t);
    for (const d of domains) {
      const h = normalizeHost(d.host);
      if (reservedHosts.has(h)) throw new Error(`host ${h} is the platform's own and can't be ${t.slug}'s`);
      const had = byHost.get(h);
      if (had && had.id !== t.id) throw new Error(`host ${h} is claimed by both ${had.slug} and ${t.slug}`);
      byHost.set(h, t);
    }
  }
  /** @type {Snapshot['oldSlugs']} */ const oldSlugs = new Map();
  for (const s of rows.slugRedirects || []) {
    const t = byId.get(s.tenant_id);
    if (t) oldSlugs.set(String(s.old_slug), { tenant: t, expiresAt: new Date(s.expires_at) });
  }
  return { byHost, bySlug, byId, oldSlugs };
}

/**
 * What a host is. Pure. Order: the console's host, the platform's own hosts, a tenant's own host, its instant address
 * (`<slug>.<base>`), a local development address (`<slug>.localhost`), an old slug still redirecting (a current slug
 * always wins; an expired one answers nothing), else unknown.
 * @param {Snapshot} snap @param {string | null | undefined} rawHost
 * @param {{ base?: string | null, platformHosts?: readonly string[], consoleLabel?: string, now?: Date }} [o]
 * @returns {HostMatch}
 */
export function resolveHost(snap, rawHost, { base = null, platformHosts = [], consoleLabel = 'console', now = new Date() } = {}) {
  const host = normalizeHost(rawHost);
  if (!host) return { kind: 'unknown' };
  const b = base ? normalizeHost(base) : null;
  if ((b && host === `${consoleLabel}.${b}`) || host === `${consoleLabel}.localhost`) return { kind: 'console' };
  if (platformHosts.map(normalizeHost).includes(host) || (b && (host === b || host === `www.${b}`))) return { kind: 'platform' };
  const own = snap.byHost.get(host);
  if (own) return { kind: 'tenant', tenant: own, via: 'host' };
  /** @param {string} suffix */
  const labelUnder = (suffix) => {
    if (!host.endsWith(`.${suffix}`)) return null;
    const label = host.slice(0, -(suffix.length + 1));
    return LABEL.test(label) ? label : null;
  };
  const label = (b && labelUnder(b)) || null;
  if (label) {
    const t = snap.bySlug.get(label);
    if (t) return { kind: 'tenant', tenant: t, via: 'instant' };
    const old = snap.oldSlugs.get(label);
    if (old && old.expiresAt.getTime() > now.getTime()) return { kind: 'old_slug', tenant: old.tenant };
    return { kind: 'unknown' };
  }
  const local = labelUnder('localhost');
  if (local && snap.bySlug.has(local)) return { kind: 'tenant', tenant: /** @type {Tenant} */ (snap.bySlug.get(local)), via: 'local' };
  return { kind: 'unknown' };
}

/** @param {string} to @param {string} requestHost @param {string} url @param {string} scheme */
function absolute(to, requestHost, url, scheme) {
  const raw = String(requestHost || '').trim().toLowerCase();
  const port = raw.startsWith('[') ? '' : (raw.split(':')[1] || '');
  const local = to === 'localhost' || to.endsWith('.localhost');
  return `${local ? 'http' : scheme}://${to}${local && port ? `:${port}` : ''}${url && String(url).startsWith('/') ? url : '/'}`;
}

/**
 * Where a request should go instead, or null to answer it here. Pure. GET and HEAD only (a redirected POST loses its
 * body), and never for NEVER_REDIRECT paths (plus `keep`, the platform's own: assets, its console path).
 *   old slug                         302 to the tenant's canonical, primary or instant address
 *   instant address, tenant has its own verified primary   301 there (TatamiWay)
 *   a verified alias that isn't the canonical host         301 to it (Restful D219)
 * The path and query are kept; a local host keeps http and its port.
 * @param {HostMatch} match @param {{ method: string, url: string, requestHost: string, scheme?: string, keep?: RegExp | null }} req
 * @returns {{ status: 301 | 302, location: string } | null}
 */
export function redirectFor(match, { method, url, requestHost, scheme = 'https', keep = null }) {
  if (method !== 'GET' && method !== 'HEAD') return null;
  const path = String(url || '/').split('?')[0];
  if (NEVER_REDIRECT.test(path) || (keep && keep.test(path))) return null;
  if (match.kind === 'old_slug') {
    const t = match.tenant;
    const to = t.canonicalHost || t.primaryHost || t.instantHost;
    return to ? { status: 302, location: absolute(to, requestHost, url, scheme) } : null;
  }
  if (match.kind !== 'tenant') return null;
  const t = match.tenant;
  const host = normalizeHost(requestHost);
  if (match.via === 'instant' && t.primaryHost && t.primaryHost !== host && t.primaryHost !== t.instantHost) {
    return { status: 301, location: absolute(t.primaryHost, requestHost, url, scheme) };
  }
  if (match.via === 'host' && t.canonicalHost && host !== t.canonicalHost && t.hosts.includes(host)) {
    return { status: 301, location: absolute(t.canonicalHost, requestHost, url, scheme) };
  }
  return null;
}

/**
 * Search engines may index a tenant's site only on its own verified host and only while it is live (Restful's
 * `indexable`, CLAUDE.md "keep noindex until live"). Instant and platform addresses are always noindex.
 * @param {Tenant} tenant @param {string} host @param {{ liveStatus?: string }} [o]
 */
export function indexable(tenant, host, { liveStatus = 'live' } = {}) {
  return tenant.status === liveStatus && tenant.hosts.includes(normalizeHost(host));
}

/** A PostgREST "not in the schema cache" error (PGRST200–205): a table a migration just added. Retry at boot (Restful D239). @param {unknown} e */
export const isSchemaCacheMiss = (e) => /\bPGRST20[0-5]\b/.test(String(/** @type {any} */ (e)?.message || e));

/**
 * The registry a process keeps: loaded at boot, refreshed every `refreshMs`, the last good copy kept when a refresh
 * fails. `start()` throws when no copy could be read after `bootTries`, so the server refuses to start and the
 * previous deploy keeps serving.
 * @param {BuildOptions & { loadRows: () => Promise<RegistryRows>, refreshMs?: number, bootTries?: number, bootWaitMs?: number,
 *   retryable?: (e: unknown) => boolean, log?: (m: string) => void, now?: () => Date, sleep?: (ms: number) => Promise<void> }} o
 */
export function createRegistry(o) {
  const { loadRows, refreshMs = 60_000, bootTries = 5, bootWaitMs = 2000, retryable = () => true,
    log = (m) => console.error(m), now = () => new Date(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = o;
  /** @type {{ snap: Snapshot | null, loadedAt: Date | null, lastError: string | null }} */
  let state = { snap: null, loadedAt: null, lastError: null };
  /** @type {ReturnType<typeof setInterval> | null} */ let timer = null;

  async function load() {
    let rows;
    try { rows = await loadRows(); } catch (e) { state = { ...state, lastError: String(/** @type {Error} */ (e).message || e) }; throw e; }
    if (!rows || !Array.isArray(rows.tenants)) { state = { ...state, lastError: 'the registry read returned no rows' }; throw new Error(state.lastError); }
    let snap;
    try { snap = buildRegistry(rows, o); } catch (e) { state = { ...state, lastError: String(/** @type {Error} */ (e).message) }; throw e; }
    state = { snap, loadedAt: now(), lastError: null };
    return snap.byId.size;
  }
  /** Re-read now (after a console change). A failure keeps the copy that's serving, logs, and returns false. */
  async function refresh() {
    try { await load(); return true; } catch (e) { log(`registry: refresh failed, keeping the last good copy: ${/** @type {Error} */ (e).message}`); return false; }
  }
  return {
    load, refresh,
    async start() {
      for (let i = 1; ; i++) {
        try { await load(); break; } catch (e) {
          if (i >= bootTries || !retryable(e)) throw new Error(`registry: couldn't read the tenants: ${/** @type {Error} */ (e).message}`);
          log(`registry: couldn't read the tenants (try ${i} of ${bootTries}): ${/** @type {Error} */ (e).message}`);
          await sleep(bootWaitMs);
        }
      }
      if (!timer && refreshMs > 0) { timer = setInterval(refresh, refreshMs); if (timer.unref) timer.unref(); }
    },
    stop() { if (timer) clearInterval(timer); timer = null; },
    /** @param {string | null | undefined} host @returns {HostMatch} */
    resolve(host) {
      if (!state.snap) return { kind: 'unknown' };
      return resolveHost(state.snap, host, { base: o.base, platformHosts: o.platformHosts, consoleLabel: o.consoleLabel, now: now() });
    },
    /** @param {string} slug */ bySlug(slug) { return state.snap ? state.snap.bySlug.get(slug) : undefined; },
    /** @param {string} id */ byId(id) { return state.snap ? state.snap.byId.get(id) : undefined; },
    tenants() { return state.snap ? [...state.snap.byId.values()] : []; },
    loaded() { return !!state.snap; },
    status() { return { tenants: state.snap ? state.snap.byId.size : 0, loaded_at: state.loadedAt ? state.loadedAt.toISOString() : null, last_error: state.lastError }; },
    /** Tests: install rows directly. @param {RegistryRows} rows */
    __set(rows) { state = { snap: buildRegistry(rows, o), loadedAt: now(), lastError: null }; },
  };
}

/**
 * Express-style middleware (works with Express 4 and 5): sets `req.tenant` and `req.hostMatch`, sends redirects, and
 * leaves unknown, console and platform hosts to the routes after it with `req.tenant = null` (Restful serves its
 * landing there; TatamiWay passes `unknown: 'not_found'` for its 404). A tenant whose status is in `hidden` is a 404.
 * @param {{ registry: ReturnType<typeof createRegistry>, attach?: (t: Tenant) => any, unknown?: 'next' | 'not_found',
 *   hidden?: readonly string[], scheme?: string, keep?: RegExp | null }} o
 */
export function tenantMiddleware({ registry, attach = (t) => t, unknown = 'next', hidden = ['archived'], scheme = 'https', keep = null }) {
  /** @param {any} req @param {any} res @param {(e?: unknown) => void} next */
  return function resolveTenant(req, res, next) {
    const requestHost = String(req.headers.host || '');
    const match = registry.resolve(requestHost);
    if (typeof res.vary === 'function') res.vary('Host');
    req.hostMatch = match;
    req.tenant = null;
    const to = redirectFor(match, { method: req.method, url: req.originalUrl || req.url, requestHost, scheme, keep });
    if (to) {
      res.set('Cache-Control', to.status === 302 ? 'no-store' : 'public, max-age=3600');
      return res.redirect(to.status, to.location);
    }
    if (match.kind === 'tenant' || match.kind === 'old_slug') {
      if (hidden.includes(String(match.tenant.status))) return next(notFound());
      req.tenant = attach(match.tenant);
      return next();
    }
    if (match.kind === 'unknown' && unknown === 'not_found') return next(notFound());
    return next();
  };
}

function notFound() { return Object.assign(new Error('Not found.'), { status: 404, code: 'NOT_FOUND', expose: true }); }
