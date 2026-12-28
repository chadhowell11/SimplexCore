// Generated from index.js by scripts/package-types.mjs; don't edit it here.
/**
 * @param {{ checks: Record<string, () => unknown>, timeoutMs?: number, cacheMs?: number, log?: (m: string) => void, now?: () => number }} o
 *   checks: name → a function that resolves (ok) or throws / resolves false (failed). Restful and TatamiWay use
 *   { read, write, registry }. Run in parallel, so a database that doesn't answer costs one timeout, not two.
 */
export function createHealth({ checks, timeoutMs, cacheMs, log, now }: {
    checks: Record<string, () => unknown>;
    timeoutMs?: number;
    cacheMs?: number;
    log?: (m: string) => void;
    now?: () => number;
}): {
    probe: () => Promise<{
        ok: boolean;
        ts: number;
        checks: {
            [k: string]: "failed" | "ok";
        };
    }>;
    check: () => Promise<{
        ok: boolean;
        ts: number;
        checks: {
            [k: string]: "failed" | "ok";
        };
    }>;
    handler: (_req: any, res: any) => Promise<void>;
    reset(): void;
};
/**
 * Anything thrown → { status, body }. An HttpError as it is; an error that marks itself `expose` with a status (the
 * other Core Kit packages' 404s and 503s) with its code and message; body-parser's errors as the caller's; anything
 * else a generic 500 (the detail goes to the log, not to the client).
 * @param {unknown} err @returns {{ status: number, body: Record<string, unknown> }}
 */
export function toResponse(err: unknown): {
    status: number;
    body: Record<string, unknown>;
};
/**
 * A Postgres or PostgREST error from a read or write → the HttpError that names the right party. Network failures,
 * 5xx and anything unattributable are the datastore's (503: on a write, "nothing was saved"). RLS refusals are 403;
 * constraint violations are the caller's 400, in plain words (the column names go to the log, not to the person).
 * @param {any} error @param {'read' | 'write'} op @param {{ log?: (m: string) => void }} [o]
 */
export function fromStoreError(error: any, op: "read" | "write", { log }?: {
    log?: (m: string) => void;
}): HttpError;
/**
 * The last middleware: /api/* answers JSON, pages a small HTML page with the same message. A 5xx gets a short request
 * id, sent as X-Request-Id and written in the log line, and is reported to error tracking.
 * @param {{ capture?: (err: unknown, ctx: Record<string, unknown>) => void, log?: (...a: unknown[]) => void, page?: (status: number, message: string, req: any) => string | null }} [o]
 */
export function errorHandler({ capture, log, page }?: {
    capture?: (err: unknown, ctx: Record<string, unknown>) => void;
    log?: (...a: unknown[]) => void;
    page?: (status: number, message: string, req: any) => string | null;
}): (err: unknown, req: any, res: any, _next: Function) => any;
/**
 * Headers every response carries: no framing, no sniffing, a strict referrer, HSTS in production only (without
 * includeSubDomains: a tenant's own domain may have hosts that aren't ours), and a CSP. The default CSP is the floor
 * all three platforms already send; pass a stricter one (SimplexCore's console sends default-src 'self').
 * @param {{ production?: boolean, csp?: string }} [o]
 */
export function securityHeaders({ production, csp }?: {
    production?: boolean;
    csp?: string;
}): (_req: any, res: any, next: () => void) => void;
/** The write probe's SQL: one row, upserted, so the probe never grows a table (TatamiWay 0061, Restful heartbeat). */
export const HEALTH_WRITE_SQL: "insert into platform.health_checks (id, checked_at) values (1, now()) on conflict (id) do update set checked_at = excluded.checked_at";
export class HttpError extends Error {
    /** @param {number} status @param {string} code @param {Record<string, unknown> | string} [body] message, or extra body fields */
    constructor(status: number, code: string, body?: Record<string, unknown> | string);
    status: number;
    code: string;
    body: {
        message: any;
        code: string;
    };
}
/** Words that say what happened and whose move it is. Tenant-neutral: a platform adds its own. */
export const DEFAULT_MESSAGES: Readonly<{
    NOT_SIGNED_IN: "Sign in to continue.";
    INVALID_TOKEN: "Your session has expired. Sign in again.";
    NOT_A_MEMBER: "You don't have access to this admin.";
    INSUFFICIENT_ROLE: "Your role doesn't allow this.";
    NOT_PLATFORM_ADMIN: "Platform administrators only.";
    NOT_FOUND: "Not found.";
    STORE_UNAVAILABLE: "Nothing was saved. Try again in a moment.";
    STORE_READ_UNAVAILABLE: "We couldn't read that right now. Try again in a moment.";
    AUTH_UNAVAILABLE: "The sign-in service didn't respond. Try again in a moment.";
    STALE: "Someone else changed this first. Here is what it is now.";
}>;
export function redactUrl(url: string): string;
