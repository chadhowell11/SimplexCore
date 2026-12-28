// Generated from index.js by scripts/package-types.mjs; don't edit it here.
/**
 * The state machine. Pure.
 * @param {DomainStatus} current @param {number} failures @param {CheckFacts} f @returns {Transition}
 */
export function nextStatus(current: DomainStatus, failures: number, f: CheckFacts): Transition;
/**
 * Is a domain due for its background check? Live: hourly. Pending: every 10 minutes for 3 days, hourly to 14 days,
 * then daily. Failed: never (a person retries it). Times in ms.
 * @param {DomainStatus} status @param {number} createdAt @param {number | null} lastCheckAt @param {number} now
 */
export function nextCheckDue(status: DomainStatus, createdAt: number, lastCheckAt: number | null, now: number): boolean;
/** This round's live probes all failed, and there were at least two: our outage. @param {{ live: boolean, probe: boolean }[]} results */
export function isProbeOutage(results: {
    live: boolean;
    probe: boolean;
}[]): boolean;
/** @param {string} host */
export function isApex(host: string): boolean;
/** The DNS zone people edit: example.com or example.co.uk. @param {string} host */
export function zoneOf(host: string): string;
/** example.com and www.example.com are a pair. @param {string} host */
export function wwwPair(host: string): string | null;
/**
 * Is this a domain a tenant may add? Refuses IPs, malformed names and addresses under the platform's own domain
 * (those are given automatically).
 * @param {string} raw @param {string} platformDomain @param {{ allowLocalhost?: boolean }} [o]
 * @returns {{ ok: true, host: string, apex: boolean } | { ok: false, reason: string }}
 */
export function checkCustomHost(raw: string, platformDomain: string, { allowLocalhost }?: {
    allowLocalhost?: boolean;
}): {
    ok: true;
    host: string;
    apex: boolean;
} | {
    ok: false;
    reason: string;
};
/**
 * The records a person adds at their DNS host, names relative to the zone (what GoDaddy, Namecheap and Cloudflare ask
 * for). `brand` names the TXT record: `_<label>.<host>` with value `<label>-verify=<token>` (MorphSight's are
 * `_morphsight` and `ms-verify`; pass `{ label: 'morphsight', valuePrefix: 'ms-verify' }` to keep them).
 * @param {string} host @param {{ token: string, target: string, apexIp: string, brand: { label: string, name: string, valuePrefix?: string } }} o
 * @returns {{ purpose: string, type: 'TXT' | 'CNAME' | 'A', name: string, value: string, note?: string }[]}
 */
export function dnsInstructions(host: string, { token, target, apexIp, brand }: {
    token: string;
    target: string;
    apexIp: string;
    brand: {
        label: string;
        name: string;
        valuePrefix?: string;
    };
}): {
    purpose: string;
    type: "TXT" | "CNAME" | "A";
    name: string;
    value: string;
    note?: string;
}[];
/**
 * Does the ownership TXT record carry this token? DNS failing is "not yet", never an error.
 * @param {string} host @param {string} token @param {{ label: string, valuePrefix?: string, resolveTxt?: (name: string) => Promise<string[][]> }} o
 */
export function checkTxt(host: string, token: string, { label, valuePrefix, resolveTxt }: {
    label: string;
    valuePrefix?: string;
    resolveTxt?: (name: string) => Promise<string[][]>;
}): Promise<boolean>;
/**
 * @param {unknown} body @param {string} label @param {string} host @param {string} tenantId @param {string} secret
 */
export function checkProof(body: unknown, label: string, host: string, tenantId: string, secret: string): boolean;
/**
 * The HTTPS probe: GET https://<host><proofPath> with valid TLS (fetch checks it), no redirects, a short timeout, and
 * the answer checked against the proof. Never throws.
 * @param {string} host @param {{ label: string, tenantId: string, secret: string, fetchImpl?: typeof fetch, timeoutMs?: number }} o
 * @returns {Promise<{ ok: boolean, error: string | null }>}
 */
export function probeDomain(host: string, { label, tenantId, secret, fetchImpl, timeoutMs }: {
    label: string;
    tenantId: string;
    secret: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
}): Promise<{
    ok: boolean;
    error: string | null;
}>;
/**
 * @typedef {{ ok: true, id: string | null, verified: boolean } | { ok: false, permanent: boolean, error: string }} ProviderResult
 * @typedef {{ name: 'render' | 'manual', add: (host: string) => Promise<ProviderResult>, verify: (host: string) => Promise<ProviderResult>, remove: (host: string) => Promise<{ ok: boolean, error?: string }> }} DomainProvider
 */
/** No API key: the operator adds the domain in Render's dashboard by hand. @returns {DomainProvider} */
export function manualProvider(): DomainProvider;
/**
 * Render's API (https://api.render.com/v1/services/{serviceId}/custom-domains). A 4xx other than 404 or 429 is the
 * domain's problem (permanent); a 5xx, a 429 or no answer is Render's (try later).
 * @param {{ apiKey: string, serviceId: string, fetchImpl?: typeof fetch, timeoutMs?: number }} o @returns {DomainProvider}
 */
export function renderProvider({ apiKey, serviceId, fetchImpl, timeoutMs }: {
    apiKey: string;
    serviceId: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
}): DomainProvider;
/**
 * One check of one domain: TXT, provider, probe, then the state machine. The caller saves the transition and, when
 * `notify`, tells the owner. Never throws for DNS, Render or the network.
 * @param {{ host: string, status: DomainStatus, failures: number, token: string, tenantId: string }} row
 * @param {{ label: string, valuePrefix?: string, secret: string, provider: DomainProvider, probeOutage?: boolean,
 *   resolveTxt?: (name: string) => Promise<string[][]>, fetchImpl?: typeof fetch }} o
 */
export function checkDomain(row: {
    host: string;
    status: DomainStatus;
    failures: number;
    token: string;
    tenantId: string;
}, { label, valuePrefix, secret, provider, probeOutage, resolveTxt, fetchImpl }: {
    label: string;
    valuePrefix?: string;
    secret: string;
    provider: DomainProvider;
    probeOutage?: boolean;
    resolveTxt?: (name: string) => Promise<string[][]>;
    fetchImpl?: typeof fetch;
}): Promise<{
    status: DomainStatus;
    failures: number;
    step: CheckStep | null;
    error: string | null;
    verified: boolean;
    notify: boolean;
    facts: {
        error?: string | undefined;
        txt: boolean;
        provider: "verified" | "unverified" | "rejected" | null;
        probe: boolean;
        probeOutage: boolean;
    };
}>;
/** @typedef {'pending_dns' | 'pending_tls' | 'active' | 'degraded' | 'failed'} DomainStatus */
/** @typedef {'txt' | 'provider' | 'probe'} CheckStep */
/**
 * @typedef {{ txt: boolean, provider: 'verified' | 'unverified' | 'rejected' | null, probe: boolean, probeOutage?: boolean, error?: string }} CheckFacts
 *   provider null: no provider configured (manual).
 * @typedef {{ status: DomainStatus, failures: number, step: CheckStep | null, error: string | null, verified: boolean, notify: boolean }} Transition
 */
export const DEGRADE_AFTER: 3;
export const STATUSES: readonly ["pending_dns", "pending_tls", "active", "degraded", "failed"];
/** Words for a person. Pending reads as waiting, never as broken. */
export const STATUS_WORDS: Readonly<{
    pending_dns: "Waiting for DNS";
    pending_tls: "Waiting for the certificate";
    active: "Active";
    degraded: "Not answering (still routed)";
    failed: "Refused";
}>;
export function normalizeCustomHost(raw: string): string;
export function relativeName(name: string, zone: string): string;
export function ownershipHost(host: string): string;
export function newVerifyToken(): string;
export function proofPath(label: string): string;
export function proofFor(label: string, host: string, tenantId: string, secret: string): string;
export function proofBody(label: string, host: string, tenantId: string, secret: string): {
    host: string;
    tenant: string;
    proof: string;
};
export function hostingProvider({ apiKey, serviceId, fetchImpl }: {
    apiKey?: string | null;
    serviceId?: string | null;
    fetchImpl?: typeof fetch;
}): DomainProvider;
export type ProviderResult = {
    ok: true;
    id: string | null;
    verified: boolean;
} | {
    ok: false;
    permanent: boolean;
    error: string;
};
export type DomainProvider = {
    name: "render" | "manual";
    add: (host: string) => Promise<ProviderResult>;
    verify: (host: string) => Promise<ProviderResult>;
    remove: (host: string) => Promise<{
        ok: boolean;
        error?: string;
    }>;
};
export type DomainStatus = "pending_dns" | "pending_tls" | "active" | "degraded" | "failed";
export type CheckStep = "txt" | "provider" | "probe";
/**
 * provider null: no provider configured (manual).
 */
export type CheckFacts = {
    txt: boolean;
    provider: "verified" | "unverified" | "rejected" | null;
    probe: boolean;
    probeOutage?: boolean;
    error?: string;
};
export type Transition = {
    status: DomainStatus;
    failures: number;
    step: CheckStep | null;
    error: string | null;
    verified: boolean;
    notify: boolean;
};
