// @ts-check
// @simplexit/stripe: the Stripe wrapper and the webhook ledger (PLATFORM-STANDARD §6.3).
//
// Derived from Restful (lib/stripe.js, lib/billing-webhooks.js, test/static/stripe-calls.test.js), TatamiWay
// (lib/stripe.js, Connect) and MorphSight (app/app/api/webhooks/stripe/route.ts). The rules every platform keeps:
//   - One file in the platform talks to Stripe and reads its keys. That file creates this wrapper and passes the SDK
//     class and a `config()` that reads its own env vars; this package never reads the environment itself.
//   - Every write carries an idempotency key, refused here before anything leaves. Keys never come from the clock.
//   - The kill switch is checked on every call. Off: no call leaves, webhooks are recorded and answered 200.
//   - "Not configured" is its own state (503), never "failed". The API version is pinned.
//   - Webhooks: verified per mode, each event id claimed in a ledger before it is handled, the claim released when a
//     handler fails so Stripe retries; an event for no known tenant, or of an unhandled type, is recorded and 200.
// The SDK is a peer: the platform keeps its own pinned `stripe` version.
import { createHash } from 'node:crypto';

export const MODES = Object.freeze(/** @type {const} */ (['test', 'live']));

/** Why a call can't be made. Routes answer 503 with it (never 502: Render's edge can replace a 502). */
export class StripeUnavailable extends Error {
  /** @param {'STRIPE_OFF' | 'STRIPE_NOT_CONFIGURED'} code @param {string} message */
  constructor(code, message) { super(message); this.name = 'StripeUnavailable'; this.code = code; this.status = 503; }
}

/**
 * The kill switch's value: off, false, 0 or no is off; unset is `unsetMeans`.
 * Drift: Restful and TatamiWay read unset as on; MorphSight reads only "true" as on (unset is off). The standard says
 * the switch exists; pass `unsetMeans: false` to keep MorphSight's behaviour.
 * @param {string | undefined | null} v @param {{ unsetMeans?: boolean }} [o]
 */
export function parseEnabled(v, { unsetMeans = true } = {}) {
  const s = String(v ?? '').trim();
  if (!s) return unsetMeans;
  if (/^(off|false|0|no)$/i.test(s)) return false;
  return /^(on|true|1|yes)$/i.test(s) ? true : unsetMeans;
}

/**
 * The config a platform's boundary file builds from its own env vars, with names that keep its prefix:
 * `fromEnv(env, 'TS_')` reads TS_STRIPE_TEST_SECRET_KEY, TS_STRIPE_LIVE_WEBHOOK_SECRET, TS_STRIPE_ENABLED and
 * TS_STRIPE_API_BASE. Call it inside `config` so a changed variable is read on the next call.
 * @param {Record<string, string | undefined>} env @param {string} [prefix] @param {{ unsetMeans?: boolean }} [o]
 * @returns {StripeConfig}
 */
export function fromEnv(env, prefix = '', o = {}) {
  const v = (/** @type {string} */ n) => String(env[`${prefix}${n}`] || '').trim();
  return {
    enabled: parseEnabled(env[`${prefix}STRIPE_ENABLED`], o),
    modes: {
      test: { secret: v('STRIPE_TEST_SECRET_KEY'), webhookSecret: v('STRIPE_TEST_WEBHOOK_SECRET') },
      live: { secret: v('STRIPE_LIVE_SECRET_KEY'), webhookSecret: v('STRIPE_LIVE_WEBHOOK_SECRET') },
    },
    apiBase: v('STRIPE_API_BASE') || null,
  };
}

/** The env var names fromEnv reads, for tooling and docs that must name them. @param {string} [prefix] */
export const envNames = (prefix = '') => Object.freeze({
  testSecret: `${prefix}STRIPE_TEST_SECRET_KEY`, liveSecret: `${prefix}STRIPE_LIVE_SECRET_KEY`,
  testWebhook: `${prefix}STRIPE_TEST_WEBHOOK_SECRET`, liveWebhook: `${prefix}STRIPE_LIVE_WEBHOOK_SECRET`,
  enabled: `${prefix}STRIPE_ENABLED`, apiBase: `${prefix}STRIPE_API_BASE`,
});

/**
 * @typedef {{ secret: string, webhookSecret: string }} ModeKeys
 * @typedef {{ enabled: boolean, modes: { test: ModeKeys, live: ModeKeys }, apiBase?: string | null }} StripeConfig
 */

/** A read never needs an idempotency key; everything else is a write. @param {string} path */
export const isRead = (path) => /\.(retrieve|list|search|listLineItems|retrieveUpcoming|createPreview)$/.test(path);

/**
 * An idempotency key from what makes the request unique: a form's per-submission id, a webhook's event id, a
 * scheduled job's date and row values. Never the clock. The scope names the action (`sub_start`, `price_change`).
 * @param {string} scope @param {...(string | number)} parts
 */
export function idempotencyKey(scope, ...parts) {
  if (!/^[a-z][a-z0-9_]{1,40}$/.test(scope)) throw new Error(`idempotency scope "${scope}" must be a short snake_case name`);
  if (!parts.length || parts.some((p) => p === undefined || p === null || p === '')) throw new Error(`idempotency key ${scope}: every part must be set`);
  return `${scope}_${createHash('sha256').update(parts.map(String).join('\u0000')).digest('hex').slice(0, 40)}`;
}

/**
 * The wrapper.
 * @param {{ Stripe: any, config: () => StripeConfig, apiVersion: string, appName: string, production?: boolean,
 *   maxNetworkRetries?: number, timeoutMs?: number }} o
 *   Stripe: the SDK's default export (the class). apiVersion: pinned, never "latest". production: refuses apiBase.
 */
export function createStripe({ Stripe, config, apiVersion, appName, production = false, maxNetworkRetries = 2, timeoutMs = 20_000 }) {
  if (!Stripe) throw new Error('createStripe: pass the Stripe SDK class');
  if (!/^\d{4}-\d{2}-\d{2}(\.[a-z]+)?$/.test(String(apiVersion || ''))) throw new Error('createStripe: pin apiVersion (e.g. 2026-10-28.endive)');
  /** @param {string} mode */
  const check = (mode) => {
    if (!(/** @type {readonly string[]} */ (MODES)).includes(mode)) throw new Error(`Unknown Stripe mode "${mode}"`);
    return /** @type {'test' | 'live'} */ (mode);
  };
  const cfg = () => config();
  /** @param {'test' | 'live'} m */
  const keysOf = (m) => cfg().modes[m] || { secret: '', webhookSecret: '' };
  const enabled = () => cfg().enabled === true;
  /** @param {string} mode */
  const configured = (mode) => Boolean(keysOf(check(mode)).secret);
  /** @param {string} mode */
  const webhookConfigured = (mode) => Boolean(keysOf(check(mode)).webhookSecret);

  /** @type {Map<string, any>} */ const clients = new Map();
  /** @param {'test' | 'live'} m */
  function client(m) {
    const secret = keysOf(m).secret;
    const baseRaw = cfg().apiBase || null;
    if (baseRaw && production) throw new Error('a test API base is refused in production');
    const base = baseRaw ? new URL(baseRaw) : null;
    const key = `${m}:${createHash('sha256').update(secret).digest('hex')}:${base ? base.href : ''}`;
    let c = clients.get(key);
    if (!c) {
      c = new Stripe(secret, {
        apiVersion, maxNetworkRetries, timeout: timeoutMs, appInfo: { name: appName },
        ...(base ? { host: base.hostname, port: Number(base.port) || (base.protocol === 'https:' ? 443 : 80), protocol: base.protocol.replace(':', '') } : {}),
      });
      clients.set(key, c);
    }
    return c;
  }

  /** "customers.create" or "billingPortal.sessions.create" on a client. @param {any} api @param {string} path */
  function resolveMethod(api, path) {
    const parts = path.split('.');
    const name = /** @type {string} */ (parts.pop());
    let res = api;
    for (const p of parts) { res = res && res[p]; if (!res) throw new Error(`Unknown Stripe resource ${path}`); }
    if (typeof res[name] !== 'function') throw new Error(`Unknown Stripe method ${path}`);
    return res[name].bind(res);
  }
  // stripe-node reads a trailing object as params unless params come first, so a params object always precedes the
  // options: retrieve(id, { idempotencyKey }) would otherwise send the options as query params.
  /** @param {unknown[]} args */
  const withParams = (args) => (!args.length || typeof args[args.length - 1] === 'string' ? [...args, {}] : args);

  /**
   * A caller in one mode, optionally on a connected account (TatamiWay's Connect direct charges: every request carries
   * the Stripe-Account header). Kill switch and key checked first; a write without a key throws before anything leaves.
   * @param {string} mode @param {{ account?: string | null }} [o]
   */
  function caller(mode, { account = null } = {}) {
    const m = check(mode);
    if (account !== null && !/^acct_[A-Za-z0-9]+$/.test(account)) throw new Error(`not a connected account id: ${account}`);
    return {
      mode: m, account,
      /** @param {string} path @param {unknown[]} [args] @param {string} [key] @returns {Promise<any>} */
      async call(path, args = [], key) {
        if (!enabled()) throw new StripeUnavailable('STRIPE_OFF', 'Billing is switched off on this server. Nothing was sent to Stripe.');
        if (!configured(m)) throw new StripeUnavailable('STRIPE_NOT_CONFIGURED', `Stripe ${m} mode isn't configured on this server. Nothing was sent to Stripe.`);
        const write = !isRead(path);
        if (write && !key) throw new Error(`Stripe ${path}: an idempotency key is required`);
        const fn = resolveMethod(client(m), path);
        const opts = { ...(write ? { idempotencyKey: key } : {}), ...(account ? { stripeAccount: account } : {}) };
        return fn(...withParams(args), opts);
      },
    };
  }

  /**
   * Verify a delivery with that mode's signing secret. Throws StripeUnavailable when the secret isn't set (answer 503
   * so Stripe retries until it is) and the SDK's error on a bad signature (answer 400). Works with the switch off.
   * @param {string} mode @param {Buffer | string} rawBody @param {string | undefined} signature @param {{ secret?: string }} [o]
   */
  function verifyWebhook(mode, rawBody, signature, { secret } = {}) {
    const s = secret || keysOf(check(mode)).webhookSecret;
    if (!s) throw new StripeUnavailable('STRIPE_NOT_CONFIGURED', `The Stripe ${mode} webhook isn't configured on this server.`);
    return Stripe.webhooks.constructEvent(rawBody, signature || '', s);
  }

  /** What this server can do, for a console (never a key). */
  const status = () => ({ enabled: enabled(), apiVersion, modes: Object.fromEntries(MODES.map((m) => [m, { configured: configured(m), webhook: webhookConfigured(m) }])) });

  /** Boot warnings: a live key outside production, a key in the wrong slot. */
  function configWarnings() {
    /** @type {string[]} */ const w = [];
    const live = keysOf('live').secret, test = keysOf('test').secret;
    if (live && !production) w.push('A live Stripe key is set outside production: live charges are possible from this server.');
    if (live && !/^(sk|rk)_live_/.test(live)) w.push("The live Stripe key isn't a live key (it should start sk_live_ or rk_live_).");
    if (test && !/^(sk|rk)_test_/.test(test)) w.push("The test Stripe key isn't a test key (it should start sk_test_ or rk_test_).");
    return w;
  }

  return Object.freeze({ caller, verifyWebhook, enabled, configured, webhookConfigured, status, configWarnings, apiVersion });
}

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
export function createWebhook({ stripe, ledger, handlers, findTenant, report = (e, tags) => console.error('[stripe webhook]', tags, e) }) {
  /** @param {string} mode @param {Buffer | string} rawBody @param {string | undefined} signature */
  async function handleDelivery(mode, rawBody, signature) {
    if (!(/** @type {readonly string[]} */ (MODES)).includes(mode)) return { status: 404, body: { error: 'Not found.' } };
    let evt;
    try { evt = stripe.verifyWebhook(mode, rawBody, signature); } catch (e) {
      if (e instanceof StripeUnavailable) return { status: 503, body: { error: 'This webhook is not configured on the server yet.' } };
      return { status: 400, body: { error: 'Bad signature.' } };
    }
    if (evt.livemode !== undefined && evt.livemode !== (mode === 'live')) return { status: 400, body: { error: `A ${evt.livemode ? 'live' : 'test'} event on the ${mode} endpoint.` } };
    const handler = handlers[evt.type];
    const tags = { type: evt.type, event_id: evt.id, mode };
    /** @type {WebhookTenant | null} */ let tenant = null;
    try { tenant = handler ? await findTenant(mode, evt) : null; } catch (e) {
      if (e instanceof StripeUnavailable) { await ledger.record(evt, mode, null, `not acted on: ${e.code}`).catch(() => {}); return { status: 200, body: { received: true, not_acted_on: e.code } }; }
      report(e, { ...tags, step: 'lookup' }); return { status: 500, body: { error: 'Try again.' } };
    }
    try {
      if (!handler) { await ledger.record(evt, mode, null, 'not handled'); return { status: 200, body: { received: true, ignored: true } }; }
      if (!tenant) { await ledger.record(evt, mode, null, 'no tenant for it'); return { status: 200, body: { received: true, ignored: true } }; }
    } catch (e) { report(e, { ...tags, step: 'record' }); return { status: 500, body: { error: 'Try again.' } }; }
    let fresh;
    try { fresh = await ledger.claim(evt, mode, tenant.tenantId); } catch (e) { report(e, { ...tags, step: 'claim' }); return { status: 500, body: { error: 'Try again.' } }; }
    if (!fresh) return { status: 200, body: { received: true, replay: true } };
    try {
      await handler({ tenant, mode, object: evt.data && evt.data.object, event: evt });
      await ledger.finish(evt.id);
      return { status: 200, body: { received: true } };
    } catch (e) {
      if (e instanceof StripeUnavailable) {
        await (ledger.note ? ledger.note(evt.id, `not acted on: ${e.code}`) : ledger.finish(evt.id)).catch(() => {});
        return { status: 200, body: { received: true, not_acted_on: e.code } };
      }
      report(e, { ...tags, step: 'handler' });
      await ledger.finish(evt.id, String(/** @type {Error} */ (e).message || e)).catch(() => {});
      return { status: 500, body: { error: 'Handler failed; Stripe will retry.' } };
    }
  }
  /** Express handler; the route must use a raw body parser. @param {any} req @param {any} res */
  async function expressHandler(req, res) {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const r = await handleDelivery(String(req.params.mode), raw, req.get ? req.get('stripe-signature') : req.headers['stripe-signature']);
    res.status(r.status).set('Cache-Control', 'no-store').json(r.body);
  }
  return Object.freeze({ handleDelivery, expressHandler, events: Object.freeze(Object.keys(handlers)) });
}

/**
 * The ledger over a plain `query(sql, params)` (pg's pool.query, or a wrapper), on the table from sql/stripe-events.sql.
 * @param {(sql: string, params: unknown[]) => Promise<{ rows: any[] }>} query @param {{ table?: string }} [o]
 * @returns {Ledger}
 */
export function sqlLedger(query, { table = 'platform.stripe_events' } = {}) {
  if (!/^[a-z_]+\.[a-z_]+$/.test(table)) throw new Error(`bad table name ${table}`);
  return {
    async claim(evt, mode, tenantId) {
      const r = await query(`insert into ${table} (id, mode, tenant_id, type) values ($1, $2, $3, $4) on conflict (id) do nothing returning id`, [evt.id, mode, tenantId, evt.type]);
      return r.rows.length === 1;
    },
    async finish(id, error) {
      if (error) await query(`delete from ${table} where id = $1 and processed_at is null`, [id]);
      else await query(`update ${table} set processed_at = now(), error = null where id = $1`, [id]);
    },
    async record(evt, mode, tenantId, note) {
      await query(`insert into ${table} (id, mode, tenant_id, type, processed_at, error) values ($1, $2, $3, $4, now(), $5) on conflict (id) do nothing`, [evt.id, mode, tenantId, evt.type, note]);
    },
    async note(id, note) { await query(`update ${table} set processed_at = now(), error = $2 where id = $1`, [id, note]); },
  };
}

/**
 * The money-call list (Restful's stripe-calls test, OwnHealth's rail scope): every `.call('path'` in a source file,
 * so a test can compare it with the list the platform keeps and fail on a new or unreadable one.
 * @param {string} source
 * @returns {{ calls: string[], unreadable: number }}
 */
export function stripeCallsIn(source) {
  const all = [...String(source).matchAll(/\.call\(\s*([^,)]*)/g)].map((m) => m[1].trim());
  const calls = all.filter((a) => /^['"][a-zA-Z.]+['"]$/.test(a)).map((a) => a.slice(1, -1));
  return { calls: [...new Set(calls)].sort(), unreadable: all.length - calls.length };
}

/**
 * A billing event for the control plane (plan doc, "Revenue"): the subscription's state and amounts, never a name,
 * email or card. Null for an event the control plane doesn't need.
 * @param {any} evt @param {string} tenantId
 */
export function billingEventOf(evt, tenantId) {
  const o = (evt && evt.data && evt.data.object) || {};
  const base = { tenant_id: tenantId, stripe_event: evt.id, at: new Date((evt.created || 0) * 1000).toISOString(), live: evt.livemode === true };
  if (/^customer\.subscription\./.test(evt.type)) {
    const items = (o.items && o.items.data) || [];
    const monthly = items.reduce((sum, /** @type {any} */ it) => {
      const p = it.price || {}; const r = p.recurring || {}; const q = it.quantity || 1;
      const unit = Number.isInteger(p.unit_amount) ? p.unit_amount : 0;
      const perMonth = r.interval === 'year' ? unit / 12 / (r.interval_count || 1) : r.interval === 'month' ? unit / (r.interval_count || 1) : r.interval === 'week' ? (unit * 52) / 12 : 0;
      return sum + Math.round(perMonth * q);
    }, 0);
    return { ...base, type: 'subscription.changed', status: o.status || null, currency: (items[0] && items[0].price && items[0].price.currency) || null, mrr_cents: ['active', 'past_due'].includes(o.status) ? monthly : 0, trial_end: o.trial_end ? new Date(o.trial_end * 1000).toISOString() : null, cancel_at_period_end: o.cancel_at_period_end === true };
  }
  if (evt.type === 'invoice.paid' || evt.type === 'invoice.payment_failed') return { ...base, type: evt.type === 'invoice.paid' ? 'invoice.paid' : 'invoice.failed', amount_cents: evt.type === 'invoice.paid' ? (o.amount_paid ?? 0) : (o.amount_due ?? 0), currency: o.currency || null };
  if (/^charge\.dispute\./.test(evt.type)) return { ...base, type: evt.type === 'charge.dispute.created' ? 'dispute.opened' : 'dispute.closed', amount_cents: o.amount ?? 0, currency: o.currency || null };
  return null;
}
