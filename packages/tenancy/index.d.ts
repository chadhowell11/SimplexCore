// Generated from index.js by scripts/package-types.mjs; don't edit it here.
/**
 * Lowercase; the first value of a comma list (a proxy's X-Forwarded-Host); no port, no trailing dot; an IPv6 literal
 * loses its brackets ('[::1]:3000' becomes '::1'). Empty string when absent.
 * Drift: Restful strips brackets, MorphSight keeps them and takes the first comma value, TatamiWay keeps a trailing dot.
 * @param {string | null | undefined} raw
 */
export function normalizeHost(raw: string | null | undefined): string;
/**
 * Is this a slug a tenant may take? Lowercase letters, digits and dashes, no dash at either end, not reserved, not
 * starting with an underscore. Length is the platform's choice (TatamiWay 1–40, MorphSight 3–40); the default is 3–40.
 * @param {string} slug @param {{ min?: number, max?: number, reserved?: readonly string[] }} [o]
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function checkSlug(slug: string, { min, max, reserved }?: {
    min?: number;
    max?: number;
    reserved?: readonly string[];
}): {
    ok: true;
} | {
    ok: false;
    reason: string;
};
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
export function buildRegistry(rows: RegistryRows, { base, platformHosts, describe }?: BuildOptions): Snapshot;
/**
 * What a host is. Pure. Order: the console's host, the platform's own hosts, a tenant's own host, its instant address
 * (`<slug>.<base>`), a local development address (`<slug>.localhost`), an old slug still redirecting (a current slug
 * always wins; an expired one answers nothing), else unknown.
 * @param {Snapshot} snap @param {string | null | undefined} rawHost
 * @param {{ base?: string | null, platformHosts?: readonly string[], consoleLabel?: string, now?: Date }} [o]
 * @returns {HostMatch}
 */
export function resolveHost(snap: Snapshot, rawHost: string | null | undefined, { base, platformHosts, consoleLabel, now }?: {
    base?: string | null;
    platformHosts?: readonly string[];
    consoleLabel?: string;
    now?: Date;
}): HostMatch;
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
export function redirectFor(match: HostMatch, { method, url, requestHost, scheme, keep }: {
    method: string;
    url: string;
    requestHost: string;
    scheme?: string;
    keep?: RegExp | null;
}): {
    status: 301 | 302;
    location: string;
} | null;
/**
 * Search engines may index a tenant's site only on its own verified host and only while it is live (Restful's
 * `indexable`, CLAUDE.md "keep noindex until live"). Instant and platform addresses are always noindex.
 * @param {Tenant} tenant @param {string} host @param {{ liveStatus?: string }} [o]
 */
export function indexable(tenant: Tenant, host: string, { liveStatus }?: {
    liveStatus?: string;
}): boolean;
/**
 * The registry a process keeps: loaded at boot, refreshed every `refreshMs`, the last good copy kept when a refresh
 * fails. `start()` throws when no copy could be read after `bootTries`, so the server refuses to start and the
 * previous deploy keeps serving.
 * @param {BuildOptions & { loadRows: () => Promise<RegistryRows>, refreshMs?: number, bootTries?: number, bootWaitMs?: number,
 *   retryable?: (e: unknown) => boolean, log?: (m: string) => void, now?: () => Date, sleep?: (ms: number) => Promise<void> }} o
 */
export function createRegistry(o: BuildOptions & {
    loadRows: () => Promise<RegistryRows>;
    refreshMs?: number;
    bootTries?: number;
    bootWaitMs?: number;
    retryable?: (e: unknown) => boolean;
    log?: (m: string) => void;
    now?: () => Date;
    sleep?: (ms: number) => Promise<void>;
}): {
    load: () => Promise<number>;
    refresh: () => Promise<boolean>;
    start(): Promise<void>;
    stop(): void;
    /** @param {string | null | undefined} host @returns {HostMatch} */
    resolve(host: string | null | undefined): HostMatch;
    /** @param {string} slug */ bySlug(slug: string): Tenant | undefined;
    /** @param {string} id */ byId(id: string): Tenant | undefined;
    tenants(): Tenant[];
    loaded(): boolean;
    status(): {
        tenants: number;
        loaded_at: string | null;
        last_error: string | null;
    };
    /** Tests: install rows directly. @param {RegistryRows} rows */
    __set(rows: RegistryRows): void;
};
/**
 * Express-style middleware (works with Express 4 and 5): sets `req.tenant` and `req.hostMatch`, sends redirects, and
 * leaves unknown, console and platform hosts to the routes after it with `req.tenant = null` (Restful serves its
 * landing there; TatamiWay passes `unknown: 'not_found'` for its 404). A tenant whose status is in `hidden` is a 404.
 * @param {{ registry: ReturnType<typeof createRegistry>, attach?: (t: Tenant) => any, unknown?: 'next' | 'not_found',
 *   hidden?: readonly string[], scheme?: string, keep?: RegExp | null }} o
 */
export function tenantMiddleware({ registry, attach, unknown, hidden, scheme, keep }: {
    registry: ReturnType<typeof createRegistry>;
    attach?: (t: Tenant) => any;
    unknown?: "next" | "not_found";
    hidden?: readonly string[];
    scheme?: string;
    keep?: RegExp | null;
}): (req: any, res: any, next: (e?: unknown) => void) => any;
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
export const RESERVED_SLUGS: readonly string[];
/** Paths a host redirect never moves: health checks, APIs and domain proofs must answer on the host they were asked. */
export const NEVER_REDIRECT: RegExp;
export function isSchemaCacheMiss(e: unknown): boolean;
export type TenantRow = {
    id: string;
    slug: string;
    status?: string;
    [k: string]: unknown;
};
export type DomainRow = {
    tenant_id: string;
    host: string;
    is_primary?: boolean;
    verified_at?: string | Date | null;
    last_check_error?: string | null;
};
export type SlugRedirectRow = {
    tenant_id: string;
    old_slug: string;
    expires_at: string | Date;
};
export type RegistryRows = {
    tenants: TenantRow[];
    domains?: DomainRow[];
    slugRedirects?: SlugRedirectRow[];
};
export type Tenant = TenantRow & {
    hosts: readonly string[];
    primaryHost: string | null;
    canonicalHost: string | null;
    pendingHost: string | null;
    instantHost: string | null;
};
export type Snapshot = {
    byHost: Map<string, Tenant>;
    bySlug: Map<string, Tenant>;
    byId: Map<string, Tenant>;
    oldSlugs: Map<string, {
        tenant: Tenant;
        expiresAt: Date;
    }>;
};
export type BuildOptions = {
    base?: string | null;
    platformHosts?: readonly string[];
    consoleLabel?: string;
    describe?: (row: TenantRow) => Record<string, unknown>;
};
export type HostMatch = {
    kind: "tenant";
    tenant: Tenant;
    via: "host" | "instant" | "local";
} | {
    kind: "old_slug";
    tenant: Tenant;
} | {
    kind: "console";
} | {
    kind: "platform";
} | {
    kind: "unknown";
};
