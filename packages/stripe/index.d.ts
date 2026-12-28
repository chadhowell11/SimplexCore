// Generated from index.js by scripts/package-types.mjs; don't edit it here.
/**
 * The kill switch's value: off, false, 0 or no is off; unset is `unsetMeans`.
 * Drift: Restful and TatamiWay read unset as on; MorphSight reads only "true" as on (unset is off). The standard says
 * the switch exists; pass `unsetMeans: false` to keep MorphSight's behaviour.
 * @param {string | undefined | null} v @param {{ unsetMeans?: boolean }} [o]
 */
export function parseEnabled(v: string | undefined | null, { unsetMeans }?: {
    unsetMeans?: boolean;
}): boolean;
/**
 * The config a platform's boundary file builds from its own env vars, with names that keep its prefix:
 * `fromEnv(env, 'TS_')` reads TS_STRIPE_TEST_SECRET_KEY, TS_STRIPE_LIVE_WEBHOOK_SECRET, TS_STRIPE_ENABLED and
 * TS_STRIPE_API_BASE. Call it inside `config` so a changed variable is read on the next call.
 * @param {Record<string, string | undefined>} env @param {string} [prefix] @param {{ unsetMeans?: boolean }} [o]
 * @returns {StripeConfig}
 */
export function fromEnv(env: Record<string, string | undefined>, prefix?: string, o?: {
    unsetMeans?: boolean;
}): StripeConfig;
/**
 * An idempotency key from what makes the request unique: a form's per-submission id, a webhook's event id, a
 * scheduled job's date and row values. Never the clock. The scope names the action (`sub_start`, `price_change`).
 * @param {string} scope @param {...(string | number)} parts
 */
export function idempotencyKey(scope: string, ...parts: (string | number)[]): string;
/**
 * The wrapper.
 * @param {{ Stripe: any, config: () => StripeConfig, apiVersion: string, appName: string, production?: boolean,
 *   maxNetworkRetries?: number, timeoutMs?: number }} o
 *   Stripe: the SDK's default export (the class). apiVersion: pinned, never "latest". production: refuses apiBase.
 */
export function createStripe({ Stripe, config, apiVersion, appName, production, maxNetworkRetries, timeoutMs }: {
    Stripe: any;
    config: () => StripeConfig;
    apiVersion: string;
    appName: string;
    production?: boolean;
    maxNetworkRetries?: number;
    timeoutMs?: number;
}): Readonly<{
    caller: (mode: string, { account }?: {
        account?: string | null;
    }) => {
        mode: "test" | "live";
        account: string | null;
        /** @param {string} path @param {unknown[]} [args] @param {string} [key] @returns {Promise<any>} */
        call(path: string, args?: unknown[], key?: string): Promise<any>;
    };
    verifyWebhook: (mode: string, rawBody: Buffer | string, signature: string | undefined, { secret }?: {
        secret?: string;
    }) => any;
    enabled: () => boolean;
    configured: (mode: string) => boolean;
    webhookConfigured: (mode: string) => boolean;
    status: () => {
        enabled: boolean;
        apiVersion: string;
        modes: {
            [k: string]: {
                configured: boolean;
                webhook: boolean;
            };
        };
    };
    configWarnings: () => string[];
    apiVersion: string;
}>;
/**
 * @typedef {{ tenantId: string, [k: string]: unknown }} WebhookTenant
 * @typedef {{
 *   claim: (evt: any, mode: string, tenantId: string) => Promise<boolean>,
 *   finish: (eventId: string, error?: string) => Promise<void>,
 *   record: (evt: any, mode: string, tenantId: string | null, note: string) => Promise<void>,
 *   note?: (eventId: string, note: string) => Promise<void>,
 * }} Ledger
 *   claim   insert-or-skip the event id; false means it was already claimed (a repeat).
 *   finish  success: set processed_at. With an error: release the claim (delete it) so Stripe's retry is a real retry.
 *   record  an event that is recorded and not handled (unknown type, no tenant, billing off), already processed.
 *   note    an event already claimed that stopped part-way because billing went off; kept, not retried.
 */
/**
 * The webhook: verify, find the tenant, claim, handle. Returns { status, body } for the route to send.
 * @param {{ stripe: ReturnType<typeof createStripe>, ledger: Ledger,
 *   handlers: Record<string, (ctx: { tenant: WebhookTenant, mode: string, object: any, event: any }) => Promise<unknown>>,
 *   findTenant: (mode: string, event: any) => Promise<WebhookTenant | null>,
 *   report?: (e: unknown, tags: Record<string, unknown>) => void }} o
 */
export function createWebhook({ stripe, ledger, handlers, findTenant, report }: {
    stripe: ReturnType<typeof createStripe>;
    ledger: Ledger;
    handlers: Record<string, (ctx: {
        tenant: WebhookTenant;
        mode: string;
        object: any;
        event: any;
    }) => Promise<unknown>>;
    findTenant: (mode: string, event: any) => Promise<WebhookTenant | null>;
    report?: (e: unknown, tags: Record<string, unknown>) => void;
}): Readonly<{
    handleDelivery: (mode: string, rawBody: Buffer | string, signature: string | undefined) => Promise<{
        status: number;
        body: {
            error: string;
            received?: undefined;
            not_acted_on?: undefined;
            ignored?: undefined;
            replay?: undefined;
        };
    } | {
        status: number;
        body: {
            received: boolean;
            not_acted_on: "STRIPE_OFF" | "STRIPE_NOT_CONFIGURED";
            error?: undefined;
            ignored?: undefined;
            replay?: undefined;
        };
    } | {
        status: number;
        body: {
            received: boolean;
            ignored: boolean;
            error?: undefined;
            not_acted_on?: undefined;
            replay?: undefined;
        };
    } | {
        status: number;
        body: {
            received: boolean;
            replay: boolean;
            error?: undefined;
            not_acted_on?: undefined;
            ignored?: undefined;
        };
    } | {
        status: number;
        body: {
            received: boolean;
            error?: undefined;
            not_acted_on?: undefined;
            ignored?: undefined;
            replay?: undefined;
        };
    }>;
    expressHandler: (req: any, res: any) => Promise<void>;
    events: readonly string[];
}>;
/**
 * The ledger over a plain `query(sql, params)` (pg's pool.query, or a wrapper), on the table from sql/stripe-events.sql.
 * @param {(sql: string, params: unknown[]) => Promise<{ rows: any[] }>} query @param {{ table?: string }} [o]
 * @returns {Ledger}
 */
export function sqlLedger(query: (sql: string, params: unknown[]) => Promise<{
    rows: any[];
}>, { table }?: {
    table?: string;
}): Ledger;
/**
 * The money-call list (Restful's stripe-calls test, OwnHealth's rail scope): every `.call('path'` in a source file,
 * so a test can compare it with the list the platform keeps and fail on a new or unreadable one.
 * @param {string} source
 * @returns {{ calls: string[], unreadable: number }}
 */
export function stripeCallsIn(source: string): {
    calls: string[];
    unreadable: number;
};
/**
 * A billing event for the control plane (plan doc, "Revenue"): the subscription's state and amounts, never a name,
 * email or card. Null for an event the control plane doesn't need.
 * @param {any} evt @param {string} tenantId
 */
export function billingEventOf(evt: any, tenantId: string): {
    type: string;
    status: any;
    currency: any;
    mrr_cents: any;
    trial_end: string | null;
    cancel_at_period_end: boolean;
    tenant_id: string;
    stripe_event: any;
    at: string;
    live: boolean;
} | {
    type: string;
    amount_cents: any;
    currency: any;
    tenant_id: string;
    stripe_event: any;
    at: string;
    live: boolean;
} | null;
export const MODES: readonly ["test", "live"];
/** Why a call can't be made. Routes answer 503 with it (never 502: Render's edge can replace a 502). */
export class StripeUnavailable extends Error {
    /** @param {'STRIPE_OFF' | 'STRIPE_NOT_CONFIGURED'} code @param {string} message */
    constructor(code: "STRIPE_OFF" | "STRIPE_NOT_CONFIGURED", message: string);
    code: "STRIPE_OFF" | "STRIPE_NOT_CONFIGURED";
    status: number;
}
export function envNames(prefix?: string): Readonly<{
    testSecret: `${string}STRIPE_TEST_SECRET_KEY`;
    liveSecret: `${string}STRIPE_LIVE_SECRET_KEY`;
    testWebhook: `${string}STRIPE_TEST_WEBHOOK_SECRET`;
    liveWebhook: `${string}STRIPE_LIVE_WEBHOOK_SECRET`;
    enabled: `${string}STRIPE_ENABLED`;
    apiBase: `${string}STRIPE_API_BASE`;
}>;
export function isRead(path: string): boolean;
export type WebhookTenant = {
    tenantId: string;
    [k: string]: unknown;
};
/**
 * claim   insert-or-skip the event id; false means it was already claimed (a repeat).
 * finish  success: set processed_at. With an error: release the claim (delete it) so Stripe's retry is a real retry.
 * record  an event that is recorded and not handled (unknown type, no tenant, billing off), already processed.
 * note    an event already claimed that stopped part-way because billing went off; kept, not retried.
 */
export type Ledger = {
    claim: (evt: any, mode: string, tenantId: string) => Promise<boolean>;
    finish: (eventId: string, error?: string) => Promise<void>;
    record: (evt: any, mode: string, tenantId: string | null, note: string) => Promise<void>;
    note?: (eventId: string, note: string) => Promise<void>;
};
export type ModeKeys = {
    secret: string;
    webhookSecret: string;
};
export type StripeConfig = {
    enabled: boolean;
    modes: {
        test: ModeKeys;
        live: ModeKeys;
    };
    apiBase?: string | null;
};
