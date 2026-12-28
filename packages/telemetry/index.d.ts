// Generated from index.js by scripts/package-types.mjs; don't edit it here.
/**
 * Where a visit came from, as one word. A tag on the link wins over the referring site.
 * @param {{ referrer?: string, tag?: string, ownHosts?: string[] }} o referrer: a hostname only
 * @returns {string | null} null when the referrer is one of the tenant's own hosts: the same visit going on
 */
export function sourceOf({ referrer, tag, ownHosts }: {
    referrer?: string;
    tag?: string;
    ownHosts?: string[];
}): string | null;
/** @param {string} ua */
export function deviceOf(ua: string): "unknown" | "tablet" | "phone" | "computer";
/** Known bots, link previews and scripts. No user agent at all counts as one. @param {string} ua */
export function isBot(ua: string): boolean;
/** The date where the tenant is. @param {Date} at @param {string} timeZone */
export function localDay(at: Date, timeZone: string): string;
/**
 * @typedef {{ id: string, timeZone: string, hosts?: string[] }} Tenant hosts: every domain of theirs
 * @typedef {{ pages: string[], taps?: string[], outcomes?: string[], adminPages?: string[], adminActions?: string[], roles?: string[] }} Names
 *   The platform's strict lists. A public event with a name that isn't here is dropped.
 */
/**
 * @param {{ url: string | null, product: string, key: string | null, names: Names,
 *   itemAllowed?: (tenantId: string, item: string) => boolean | Promise<boolean>,
 *   flushMs?: number, keepMs?: number, perMinute?: number, timeoutMs?: number,
 *   fetchImpl?: typeof fetch, now?: () => Date, log?: (m: string) => void, timers?: boolean }} o
 *   url: SimplexCore's address. No url or key: telemetry is off here, and every method does nothing.
 *   itemAllowed: is this item published for this tenant? Without it, item views are dropped.
 */
export function createTelemetry({ url, product, key, names, itemAllowed, flushMs, keepMs, perMinute, timeoutMs, fetchImpl, now, log, timers }: {
    url: string | null;
    product: string;
    key: string | null;
    names: Names;
    itemAllowed?: (tenantId: string, item: string) => boolean | Promise<boolean>;
    flushMs?: number;
    keepMs?: number;
    perMinute?: number;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    now?: () => Date;
    log?: (m: string) => void;
    timers?: boolean;
}): {
    on: boolean;
    accept: ({ body, headers, address, tenant, staff }: {
        body: unknown;
        headers: any;
        address: string;
        tenant: Tenant | null;
        staff?: boolean;
    }) => Promise<void>;
    handler: ({ tenantOf, isStaff, addressOf }: {
        tenantOf: (req: any) => Tenant | null | Promise<Tenant | null>;
        isStaff?: (req: any) => boolean;
        addressOf?: (req: any) => string;
    }) => (/** @type {any} */ req: any, /** @type {any} */ res: any) => Promise<void>;
    counted: (headers: any) => boolean;
    /**
     * An order, a request or a sign-up that just succeeded. Call it once, only when the record is new.
     * @param {Tenant} tenant @param {string} name @param {{ headers?: any }} [o] the request's headers: an uncounted browser's order is still an order
     */
    outcome(tenant: Tenant, name: string, { headers }?: {
        headers?: any;
    }): void;
    /** The items of a new order: one order each, however many plates. @param {Tenant} tenant @param {Array<{ id: string, quantity: number }>} items */
    itemsOrdered(tenant: Tenant, items: Array<{
        id: string;
        quantity: number;
    }>): void;
    /** An admin page was opened. The tenant and role come from the session, never the browser. @param {Tenant} tenant @param {string} role @param {string} page */
    adminPage(tenant: Tenant, role: string, page: string): void;
    /** A key admin action succeeded. @param {Tenant} tenant @param {string} role @param {string} name */
    adminAction(tenant: Tenant, role: string, name: string): void;
    /**
     * Close a finished day: every tracked tenant, with the platform's own database totals, those with nothing included.
     * Throws when SimplexCore didn't take it, so the platform's nightly job can try again. Safe to repeat.
     * @param {string} day @param {Array<{ tenant: string, totals: Record<string, number>, items?: Array<{ id: string, name: string, orderable?: boolean }> }>} tenants
     */
    closeDay(day: string, tenants: Array<{
        tenant: string;
        totals: Record<string, number>;
        items?: Array<{
            id: string;
            name: string;
            orderable?: boolean;
        }>;
    }>): Promise<void>;
    /** One tenant's website report for the platform's admin page. Throws when it can't be read: say so, never show 0. @param {string} tenantId @param {number} days */
    report(tenantId: string, days: number): Promise<any>;
    flush: () => any;
    /** Send what is left, at shutdown. */
    stop(): Promise<void>;
    stats: () => {
        on: boolean;
        counting: number;
        waiting: number;
        dropped: number;
    };
};
export const MAX_BODY: 1024;
/** Rows in one batch: well under the collector's 256 kB, whatever the ids look like. */
export const BATCH_ROWS: 600;
export const UNCOUNTED: "uncounted";
export const PLATFORM_TENANT: "_platform";
/**
 * hosts: every domain of theirs
 */
export type Tenant = {
    id: string;
    timeZone: string;
    hosts?: string[];
};
/**
 * The platform's strict lists. A public event with a name that isn't here is dropped.
 */
export type Names = {
    pages: string[];
    taps?: string[];
    outcomes?: string[];
    adminPages?: string[];
    adminActions?: string[];
    roles?: string[];
};
