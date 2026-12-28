// Generated from index.js by scripts/package-types.mjs; don't edit it here.
/**
 * What happens to a row after a failed send. Pure. `attempts` is the count before this try.
 * @param {string} code @param {number} attempts @param {{ waitMinutes?: number }} [o]
 * @returns {{ status: 'pending' | 'failed', attempts: number, retryInMinutes: number | null, waiting: boolean }}
 */
export function afterFailure(code: string, attempts: number, { waitMinutes }?: {
    waitMinutes?: number;
}): {
    status: "pending" | "failed";
    attempts: number;
    retryInMinutes: number | null;
    waiting: boolean;
};
/**
 * @typedef {{ subject: string, text: string, html: string }} Content
 * @typedef {{ to: string, content: Content, from: string | null, replyTo?: string | null, idempotencyKey?: string,
 *   headers?: Record<string, string> | null, about?: Record<string, unknown> }} Message
 *   from: "Name <address>"; null means "not configured" and is never replaced with another sender.
 *   about: what the log line says (tenant id, template, kind). Never the body.
 */
/**
 * The transport. `config()` is read on every send so a key set while the server runs takes effect.
 * Outside production, with no key, a message is logged instead of sent ("logged"); in production that is
 * NOT_CONFIGURED, its own state, never "failed".
 * @param {{ config: () => { apiKey: string | null | undefined, endpoint?: string | null }, fetchImpl?: typeof fetch,
 *   isSuppressed?: (email: string) => Promise<string | null>, log?: (entry: Record<string, unknown>) => void,
 *   production?: boolean, timeoutMs?: number }} o
 */
export function createMailer({ config, fetchImpl, isSuppressed, log, production, timeoutMs }: {
    config: () => {
        apiKey: string | null | undefined;
        endpoint?: string | null;
    };
    fetchImpl?: typeof fetch;
    isSuppressed?: (email: string) => Promise<string | null>;
    log?: (entry: Record<string, unknown>) => void;
    production?: boolean;
    timeoutMs?: number;
}): ({ to, content, from, replyTo, idempotencyKey, headers, about }: Message) => Promise<{
    status: "sent" | "suppressed" | "logged";
    id?: string;
    reason?: string;
}>;
/**
 * Sender identity: the platform's name and sending domain by default, or a tenant's name on the platform's domain with
 * the tenant's reply-to, or the tenant's own verified sending domain (Restful D157).
 * @param {{ platformName: string, sendingDomain: string | null, localPart?: string, tenant?: { name: string, replyTo?: string | null, ownDomain?: string | null } | null }} o
 * @returns {{ from: string, replyTo: string | null, own: boolean } | null} null when there is no sending domain
 */
export function senderFor({ platformName, sendingDomain, localPart, tenant }: {
    platformName: string;
    sendingDomain: string | null;
    localPart?: string;
    tenant?: {
        name: string;
        replyTo?: string | null;
        ownDomain?: string | null;
    } | null;
}): {
    from: string;
    replyTo: string | null;
    own: boolean;
} | null;
/**
 * The outbox drainer over a plain `query(sql, params)`, on the table from sql/outbox.sql.
 *   build(row) makes the message from the row (Restful renders from the current record at send time, so a reminder
 *   says what is true now), or says why it should not go now ({ skip: 'the order was cancelled' }).
 * Outcomes: sent; suppressed; skipped (never sent late); expired (past its expires_at: a sign-in link); failed (about
 * this message, or the fifth retryable failure, or still pending `giveUpHours` after it was queued: never a day-late
 * flood, TatamiWay); waiting (not configured or a refused key: attempts kept).
 * @param {{ query: (sql: string, params: unknown[]) => Promise<{ rows: any[] }>, send: ReturnType<typeof createMailer>,
 *   build: (row: any) => Promise<Message | { skip: string }>, table?: string, batch?: number, leaseMinutes?: number,
 *   giveUpHours?: number | null, scrubOnFinish?: readonly string[], log?: (m: string) => void, intervalMs?: number }} o
 */
export function createOutbox({ query, send, build, table, batch, leaseMinutes, giveUpHours, scrubOnFinish, log, intervalMs }: {
    query: (sql: string, params: unknown[]) => Promise<{
        rows: any[];
    }>;
    send: ReturnType<typeof createMailer>;
    build: (row: any) => Promise<Message | {
        skip: string;
    }>;
    table?: string;
    batch?: number;
    leaseMinutes?: number;
    giveUpHours?: number | null;
    scrubOnFinish?: readonly string[];
    log?: (m: string) => void;
    intervalMs?: number;
}): {
    drainOnce: ({ onlyTenant }?: {
        onlyTenant?: null | undefined;
    }) => Promise<{
        claimed: number;
        sent: number;
        logged: number;
        suppressed: number;
        skipped: number;
        expired: number;
        failed: number;
        retry: number;
        waiting: number;
    }>;
    tick: () => Promise<unknown>;
    start(): void;
    stop(): void;
    /** Finished rows older than `days` (TatamiWay keeps 30). */
    purge(days?: number): Promise<{
        rows: any[];
    }>;
    /** Counts by status for a console or the attention list. */
    stats(): Promise<any[]>;
};
/**
 * Queue one message. The row carries ids and the data the template needs, not a rendered body (Restful), unless the
 * platform renders at queue time (TatamiWay) and puts it in `data`.
 * @param {(sql: string, params: unknown[]) => Promise<{ rows: any[] }>} query
 * @param {{ tenantId: string | null, to: string, template: string, data?: Record<string, unknown>, category?: 'transactional' | 'marketing',
 *   sendAfter?: Date | null, expiresAt?: Date | null, table?: string, dedupeKey?: string | null }} m
 */
export function enqueue(query: (sql: string, params: unknown[]) => Promise<{
    rows: any[];
}>, { tenantId, to, template, data, category, sendAfter, expiresAt, table, dedupeKey }: {
    tenantId: string | null;
    to: string;
    template: string;
    data?: Record<string, unknown>;
    category?: "transactional" | "marketing";
    sendAfter?: Date | null;
    expiresAt?: Date | null;
    table?: string;
    dedupeKey?: string | null;
}): Promise<any>;
/**
 * Verify a Resend (Svix) webhook: `svix-id`, `svix-timestamp`, `svix-signature` ("v1,<base64> v1,<base64>"), HMAC-SHA256
 * over "id.timestamp.body" with the secret after "whsec_", within `toleranceSec` of now.
 * @param {{ secret: string, headers: Record<string, string | undefined>, body: string, now?: number, toleranceSec?: number }} o
 */
export function verifySvix({ secret, headers, body, now, toleranceSec }: {
    secret: string;
    headers: Record<string, string | undefined>;
    body: string;
    now?: number;
    toleranceSec?: number;
}): Promise<boolean>;
/**
 * A provider event to a suppression: a hard bounce or a complaint suppresses the address; anything else is null.
 * @param {any} evt Resend's webhook body
 * @returns {{ email: string, reason: 'bounced' | 'complained' } | null}
 */
export function suppressionFrom(evt: any): {
    email: string;
    reason: "bounced" | "complained";
} | null;
/** @typedef {'BAD_ADDRESS' | 'NOT_CONFIGURED' | 'PROVIDER_UNAVAILABLE' | 'PROVIDER_UNREACHABLE' | 'PROVIDER_REFUSED' | 'PROVIDER_REJECTED' | 'SUPPRESSION_UNREADABLE' | 'NO_UNSUBSCRIBE' | 'UNKNOWN_TEMPLATE' | 'NO_TENANT' | 'INTERNAL'} EmailCode */
export class EmailError extends Error {
    /** @param {EmailCode | string} code @param {string} message */
    constructor(code: EmailCode | string, message: string);
    code: string;
}
export const RESEND_ENDPOINT: "https://api.resend.com/emails";
export const BACKOFF_MINUTES: readonly number[];
export const MAX_ATTEMPTS: number;
/** Codes about our setup, not this message: the row waits and keeps its attempts. */
export const WAITING_CODES: readonly string[];
/** Codes worth retrying with backoff. */
export const RETRYABLE_CODES: readonly string[];
export function missingTemplates(events: readonly string[], templates: Record<string, unknown>): string[];
export type Content = {
    subject: string;
    text: string;
    html: string;
};
/**
 * from: "Name <address>"; null means "not configured" and is never replaced with another sender.
 * about: what the log line says (tenant id, template, kind). Never the body.
 */
export type Message = {
    to: string;
    content: Content;
    from: string | null;
    replyTo?: string | null;
    idempotencyKey?: string;
    headers?: Record<string, string> | null;
    about?: Record<string, unknown>;
};
export type EmailCode = "BAD_ADDRESS" | "NOT_CONFIGURED" | "PROVIDER_UNAVAILABLE" | "PROVIDER_UNREACHABLE" | "PROVIDER_REFUSED" | "PROVIDER_REJECTED" | "SUPPRESSION_UNREADABLE" | "NO_UNSUBSCRIBE" | "UNKNOWN_TEMPLATE" | "NO_TENANT" | "INTERNAL";
