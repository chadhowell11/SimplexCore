// @ts-check
// @simplexit/ops: the health check, honest errors and security headers (PLATFORM-STANDARD §8).
//
// Derived from Restful (routes/public.js healthz, lib/errors.js, middleware/errors.js, middleware/security.js),
// TatamiWay (lib/health.js, lib/security-headers.js) and MorphSight (app/lib/health.ts). The rules:
//   - /healthz is healthy only when the database can be read AND written and the registry is loaded; otherwise 503,
//     so a deploy that can't reach its database never goes live. Each probe has a timeout; checks that arrive together
//     share one probe and a result is reused for a few seconds. The reply names the failed check, never the
//     database's own error text (that goes to the log).
//   - The status code names the party at fault: a datastore failure on a write is 503 "nothing was saved", never 400;
//     no membership is 403, never 401; an off feature is 404. A 5xx carries a request id the log also has.
// Drift: three shapes. Restful answers { ok, db, write, registry: {…} } with no timeout or cache; TatamiWay
// { ok, checks: { read, write, registry } } with both; MorphSight's /api/health { ok, ts, db } with only a write probe
// (it returns the row it wrote). SimplexCore's monitor reads any of them (the status code and `ok`), so this package
// answers TatamiWay's shape plus `ts`. Restful's domain check reads its own shape: keep it until Restful adopts
// @simplexit/domains, whose proof path replaces that check.
import { randomUUID } from 'node:crypto';

/** @param {Promise<unknown>} p @param {number} ms @param {string} what */
function withTimeout(p, ms, what) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */ let t;
  const late = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(t));
}

/**
 * @param {{ checks: Record<string, () => unknown>, timeoutMs?: number, cacheMs?: number, log?: (m: string) => void, now?: () => number }} o
 *   checks: name → a function that resolves (ok) or throws / resolves false (failed). Restful and TatamiWay use
 *   { read, write, registry }. Run in parallel, so a database that doesn't answer costs one timeout, not two.
 */
export function createHealth({ checks, timeoutMs = 3000, cacheMs = 5000, log = (m) => console.error(m), now = Date.now }) {
  const names = Object.keys(checks);
  if (!names.length) throw new Error('createHealth: name at least one check');
  async function probe() {
    /** @type {Record<string, 'ok' | 'failed'>} */ const out = {};
    await Promise.all(names.map(async (n) => {
      try {
        const r = await withTimeout(Promise.resolve().then(checks[n]), timeoutMs, n);
        out[n] = r === false ? 'failed' : 'ok';
        if (r === false) log(`healthz: ${n} failed`);
      } catch (e) { out[n] = 'failed'; log(`healthz: ${n} failed: ${/** @type {Error} */ (e).message}`); }
    }));
    const ordered = Object.fromEntries(names.map((n) => [n, out[n]]));
    return { ok: names.every((n) => out[n] === 'ok'), ts: now(), checks: ordered };
  }
  /** @type {{ at: number, result: Awaited<ReturnType<typeof probe>> } | null} */ let last = null;
  /** @type {ReturnType<typeof probe> | null} */ let running = null;
  async function check() {
    if (last && now() - last.at < cacheMs) return last.result;
    if (!running) running = probe().then((result) => { last = { at: now(), result }; return result; }).finally(() => { running = null; });
    return running;
  }
  /** @param {any} _req @param {any} res */
  async function handler(_req, res) {
    const r = await check();
    res.set('Cache-Control', 'no-store');
    res.status(r.ok ? 200 : 503).json(r);
  }
  return { probe, check, handler, reset() { last = null; running = null; } };
}

/** The write probe's SQL: one row, upserted, so the probe never grows a table (TatamiWay 0061, Restful heartbeat). */
export const HEALTH_WRITE_SQL = 'insert into platform.health_checks (id, checked_at) values (1, now()) on conflict (id) do update set checked_at = excluded.checked_at';

export class HttpError extends Error {
  /** @param {number} status @param {string} code @param {Record<string, unknown> | string} [body] message, or extra body fields */
  constructor(status, code, body) {
    const extra = typeof body === 'string' ? { message: body } : (body || {});
    super(typeof extra.message === 'string' ? extra.message : code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.body = { code, ...extra, message: typeof extra.message === 'string' ? extra.message : (DEFAULT_MESSAGES[code] || (status >= 500 ? 'Something went wrong on our side.' : code)) };
  }
}

/** Words that say what happened and whose move it is. Tenant-neutral: a platform adds its own. */
export const DEFAULT_MESSAGES = Object.freeze({
  NOT_SIGNED_IN: 'Sign in to continue.',
  INVALID_TOKEN: 'Your session has expired. Sign in again.',
  NOT_A_MEMBER: "You don't have access to this admin.",
  INSUFFICIENT_ROLE: "Your role doesn't allow this.",
  NOT_PLATFORM_ADMIN: 'Platform administrators only.',
  NOT_FOUND: 'Not found.',
  STORE_UNAVAILABLE: 'Nothing was saved. Try again in a moment.',
  STORE_READ_UNAVAILABLE: "We couldn't read that right now. Try again in a moment.",
  AUTH_UNAVAILABLE: "The sign-in service didn't respond. Try again in a moment.",
  STALE: 'Someone else changed this first. Here is what it is now.',
});

/**
 * Anything thrown → { status, body }. An HttpError as it is; an error that marks itself `expose` with a status (the
 * other Core Kit packages' 404s and 503s) with its code and message; body-parser's errors as the caller's; anything
 * else a generic 500 (the detail goes to the log, not to the client).
 * @param {unknown} err @returns {{ status: number, body: Record<string, unknown> }}
 */
export function toResponse(err) {
  if (err instanceof HttpError) return { status: err.status, body: err.body };
  const e = /** @type {any} */ (err);
  if (e && e.type === 'entity.parse.failed') return { status: 400, body: { code: 'BAD_JSON', message: 'The request body is not valid JSON.' } };
  if (e && e.type === 'entity.too.large') {
    const n = Number(e.limit);
    const size = n >= 1024 * 1024 ? `${Math.round(n / (1024 * 1024))} MB` : `${Math.round(n / 1024)} KB`;
    return { status: 413, body: { code: 'TOO_LARGE', message: `That's too large to send: the limit is ${size}. Nothing was saved.` } };
  }
  if (e && Number.isInteger(e.status) && e.status >= 400 && e.status < 600 && (e.expose === true || e.code === 'ENOENT' || e.name === 'StripeUnavailable')) {
    const code = typeof e.code === 'string' && e.code !== 'ENOENT' ? e.code : e.status === 404 ? 'NOT_FOUND' : `HTTP_${e.status}`;
    return { status: e.status, body: { code, message: e.status === 404 ? DEFAULT_MESSAGES.NOT_FOUND : String(e.message) } };
  }
  return { status: 500, body: { code: 'INTERNAL', message: 'Something went wrong on our side.' } };
}

/**
 * A Postgres or PostgREST error from a read or write → the HttpError that names the right party. Network failures,
 * 5xx and anything unattributable are the datastore's (503: on a write, "nothing was saved"). RLS refusals are 403;
 * constraint violations are the caller's 400, in plain words (the column names go to the log, not to the person).
 * @param {any} error @param {'read' | 'write'} op @param {{ log?: (m: string) => void }} [o]
 */
export function fromStoreError(error, op, { log = (m) => console.error(m) } = {}) {
  const code = error && (error.code || error.sqlState);
  if (code === '42501') return new HttpError(403, 'FORBIDDEN', 'Not allowed.');
  if (code === 'PGRST116' || code === 'P0002') return new HttpError(404, 'NOT_FOUND');
  if (code === '23505') return new HttpError(409, 'CONFLICT', { message: 'That already exists.' });
  if (code === '22023') return new HttpError(400, 'VALIDATION', { message: String(error.message), fields: {} });
  if (code === '23514' || code === '23502' || code === '22P02' || code === '23503') {
    log(`[store] ${op} refused (${code}): ${error.message}`);
    const message = code === '23502' ? 'A required value is missing.' : code === '22P02' ? 'A value has the wrong form.'
      : code === '23503' ? "That refers to something that doesn't exist, or is still in use." : 'That change breaks a rule on this data, so nothing was saved.';
    return new HttpError(400, 'VALIDATION', { message, fields: {} });
  }
  return op === 'write' ? new HttpError(503, 'STORE_UNAVAILABLE') : new HttpError(503, 'STORE_READ_UNAVAILABLE');
}

/** A URL as it may be logged: long hex tokens and token query params replaced. @param {string} url */
export const redactUrl = (url) => String(url).replace(/\/[0-9a-f]{20,}(?=[/?#]|$)/gi, '/<token>').replace(/([?&](token|token_hash|code|key)=)[^&]+/gi, '$1<token>');

/**
 * The last middleware: /api/* answers JSON, pages a small HTML page with the same message. A 5xx gets a short request
 * id, sent as X-Request-Id and written in the log line, and is reported to error tracking.
 * @param {{ capture?: (err: unknown, ctx: Record<string, unknown>) => void, log?: (...a: unknown[]) => void, page?: (status: number, message: string, req: any) => string | null }} [o]
 */
export function errorHandler({ capture = () => {}, log = (...a) => console.error(...a), page } = {}) {
  /** @param {unknown} err @param {any} req @param {any} res @param {Function} _next */
  return function onError(err, req, res, _next) {
    const { status, body } = toResponse(err);
    const ref = status >= 500 && status !== 501 ? randomUUID().slice(0, 8) : null;
    if (ref) {
      log(`[${req.method} ${redactUrl(req.originalUrl || req.url)}] tenant=${req.tenant && req.tenant.slug ? req.tenant.slug : '-'} ref=${ref}`, err);
      capture(err, { requestId: ref, status, method: req.method, path: redactUrl(req.path || ''), tenant: req.tenant && req.tenant.slug ? req.tenant.slug : null });
    }
    if (res.headersSent) return res.end();
    if (ref) res.set('X-Request-Id', ref);
    if (String(req.path || '').startsWith('/api/')) return res.status(status).json(body);
    const custom = page ? page(status, String(body.message), req) : null;
    const esc = (/** @type {string} */ s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    res.status(status).type('html').send(custom || `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${status}</title></head><body><h1>${esc(String(body.message))}</h1>${ref ? `<p>Reference ${ref}</p>` : ''}</body></html>`);
  };
}

/**
 * Headers every response carries: no framing, no sniffing, a strict referrer, HSTS in production only (without
 * includeSubDomains: a tenant's own domain may have hosts that aren't ours), and a CSP. The default CSP is the floor
 * all three platforms already send; pass a stricter one (SimplexCore's console sends default-src 'self').
 * @param {{ production?: boolean, csp?: string }} [o]
 */
export function securityHeaders({ production = false, csp = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" } = {}) {
  /** @param {any} _req @param {any} res @param {() => void} next */
  return (_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Content-Security-Policy', csp);
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (production) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  };
}
