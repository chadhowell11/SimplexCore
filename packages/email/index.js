// @ts-check
// @simplexit/email: the provider transport, the outbox drainer and the suppression list (PLATFORM-STANDARD §7).
//
// Derived from Restful (lib/email.js, lib/outbox.js), TatamiWay (lib/outbox.js, after Restful's) and MorphSight
// (app/lib/email/outbox.ts, webhookSig.ts). The rules every platform keeps:
//   - All mail leaves through an outbox table, drained on a timer; no route calls the provider.
//   - The outbox row id is the provider's idempotency key, so a retry never delivers twice.
//   - Claiming is a lease under FOR UPDATE SKIP LOCKED: two processes never take one row; a process that dies
//     mid-send leaves the row to be retried after the lease.
//   - Retry 1 / 5 / 15 / 60 minutes; the fifth failure is final. "Not configured" and a refused key wait without
//     spending attempts: nothing about the message is wrong.
//   - A suppressed address is never sent to. A marketing email without its unsubscribe link and headers never goes.
// The provider is Resend (all three platforms). The package reads no env var: the platform's email boundary file
// passes the key.

/** @typedef {'BAD_ADDRESS' | 'NOT_CONFIGURED' | 'PROVIDER_UNAVAILABLE' | 'PROVIDER_UNREACHABLE' | 'PROVIDER_REFUSED' | 'PROVIDER_REJECTED' | 'SUPPRESSION_UNREADABLE' | 'NO_UNSUBSCRIBE' | 'UNKNOWN_TEMPLATE' | 'NO_TENANT' | 'INTERNAL'} EmailCode */

export class EmailError extends Error {
  /** @param {EmailCode | string} code @param {string} message */
  constructor(code, message) { super(message); this.name = 'EmailError'; this.code = code; }
}

export const RESEND_ENDPOINT = 'https://api.resend.com/emails';
export const BACKOFF_MINUTES = Object.freeze([1, 5, 15, 60]);
export const MAX_ATTEMPTS = BACKOFF_MINUTES.length + 1;
/** Codes about our setup, not this message: the row waits and keeps its attempts. */
export const WAITING_CODES = Object.freeze(['NOT_CONFIGURED', 'PROVIDER_REFUSED']);
/** Codes worth retrying with backoff. */
export const RETRYABLE_CODES = Object.freeze(['PROVIDER_UNAVAILABLE', 'PROVIDER_UNREACHABLE', 'SUPPRESSION_UNREADABLE']);

/**
 * What happens to a row after a failed send. Pure. `attempts` is the count before this try.
 * @param {string} code @param {number} attempts @param {{ waitMinutes?: number }} [o]
 * @returns {{ status: 'pending' | 'failed', attempts: number, retryInMinutes: number | null, waiting: boolean }}
 */
export function afterFailure(code, attempts, { waitMinutes = 5 } = {}) {
  if (WAITING_CODES.includes(code)) return { status: 'pending', attempts, retryInMinutes: waitMinutes, waiting: true };
  if (!RETRYABLE_CODES.includes(code)) return { status: 'failed', attempts: attempts + 1, retryInMinutes: null, waiting: false };
  const n = attempts + 1;
  if (n >= MAX_ATTEMPTS) return { status: 'failed', attempts: n, retryInMinutes: null, waiting: false };
  return { status: 'pending', attempts: n, retryInMinutes: BACKOFF_MINUTES[n - 1], waiting: false };
}

const ADDRESS = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;
/** @param {string} email */
const domainOf = (email) => email.split('@')[1] || '?';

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
export function createMailer({ config, fetchImpl, isSuppressed = async () => null, log = (e) => console.log(JSON.stringify({ evt: 'email', ...e })), production = false, timeoutMs = 15_000 }) {
  const doFetch = fetchImpl || fetch;
  /** @param {Message} m @returns {Promise<{ status: 'sent' | 'suppressed' | 'logged', id?: string, reason?: string }>} */
  return async function send({ to, content, from, replyTo = null, idempotencyKey, headers = null, about = {} }) {
    const email = String(to || '').trim().toLowerCase();
    if (!ADDRESS.test(email)) throw new EmailError('BAD_ADDRESS', `not an email address: ${JSON.stringify(to)}`);
    if (!content || typeof content.subject !== 'string' || typeof content.html !== 'string' || typeof content.text !== 'string') throw new EmailError('UNKNOWN_TEMPLATE', 'a message needs a subject, text and html');
    const line = { ...about, from, reply_to: replyTo || null };
    let reason;
    try { reason = await isSuppressed(email); } catch (e) {
      throw new EmailError('SUPPRESSION_UNREADABLE', `could not read the suppression list: ${/** @type {Error} */ (e).message}`);
    }
    if (reason) { log({ ...line, to_domain: domainOf(email), status: 'suppressed', reason }); return { status: 'suppressed', reason }; }
    const { apiKey, endpoint } = config() || {};
    if (!apiKey || !from) {
      if (production) throw new EmailError('NOT_CONFIGURED', 'email is not configured (no provider key or no sender)');
      log({ ...line, to: email, status: 'logged', subject: content.subject, text: content.text });
      return { status: 'logged' };
    }
    let res;
    try {
      res = await doFetch(endpoint || RESEND_ENDPOINT, {
        method: 'POST', signal: AbortSignal.timeout(timeoutMs),
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}) },
        body: JSON.stringify({ from, to: [email], subject: content.subject, text: content.text, html: content.html, ...(replyTo ? { reply_to: replyTo } : {}), ...(headers ? { headers } : {}) }),
      });
    } catch (e) {
      log({ ...line, to_domain: domainOf(email), status: 'failed', error: 'network' });
      throw new EmailError('PROVIDER_UNREACHABLE', `email provider unreachable: ${/** @type {Error} */ (e).message}`);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      log({ ...line, to_domain: domainOf(email), status: 'failed', http: res.status, error: body && body.message });
      // 429 and 5xx are worth retrying; 401 and 403 are our key or sender (wait, don't spend attempts); other 4xx are
      // about this message.
      const code = res.status >= 500 || res.status === 429 ? 'PROVIDER_UNAVAILABLE' : res.status === 401 || res.status === 403 ? 'PROVIDER_REFUSED' : 'PROVIDER_REJECTED';
      throw new EmailError(code, `email provider returned ${res.status}: ${(body && body.message) || ''}`.trim());
    }
    log({ ...line, to_domain: domainOf(email), status: 'sent', id: body.id });
    return { status: 'sent', id: body.id };
  };
}

/**
 * Sender identity: the platform's name and sending domain by default, or a tenant's name on the platform's domain with
 * the tenant's reply-to, or the tenant's own verified sending domain (Restful D157).
 * @param {{ platformName: string, sendingDomain: string | null, localPart?: string, tenant?: { name: string, replyTo?: string | null, ownDomain?: string | null } | null }} o
 * @returns {{ from: string, replyTo: string | null, own: boolean } | null} null when there is no sending domain
 */
export function senderFor({ platformName, sendingDomain, localPart = 'hello', tenant = null }) {
  const quote = (/** @type {string} */ s) => (/[",<>@;:()[\]\\]/.test(s) ? `"${s.replace(/["\\]/g, '')}"` : s);
  if (tenant && tenant.ownDomain) return { from: `${quote(tenant.name)} <${localPart}@${tenant.ownDomain}>`, replyTo: tenant.replyTo || null, own: true };
  if (!sendingDomain) return null;
  if (tenant) return { from: `${quote(tenant.name)} <${localPart}@${sendingDomain}>`, replyTo: tenant.replyTo || null, own: false };
  return { from: `${quote(platformName)} <${localPart}@${sendingDomain}>`, replyTo: null, own: false };
}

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
export function createOutbox({ query, send, build, table = 'platform.email_outbox', batch = 20, leaseMinutes = 5, giveUpHours = 24, scrubOnFinish = [], log = (m) => console.warn(`[outbox] ${m}`), intervalMs = 30_000 }) {
  if (!/^[a-z_]+\.[a-z_]+$/.test(table)) throw new Error(`bad table name ${table}`);
  const scrub = scrubOnFinish.length ? ', data = data - $5::text[]' : '';
  const scrubArg = scrubOnFinish.length ? [[...scrubOnFinish]] : [];
  /** @param {string} id @param {string} status @param {Record<string, unknown>} set */
  const finish = (id, status, { provider_id = null, last_error = null } = {}) => query(
    `update ${table} set status = $2, provider_id = coalesce($3, provider_id), last_error = $4, sent_at = case when $2 = 'sent' then now() else sent_at end, updated_at = now()${scrub} where id = $1`,
    [id, status, provider_id, last_error, ...scrubArg]);

  async function drainOnce({ onlyTenant = null } = {}) {
    const counts = { claimed: 0, sent: 0, logged: 0, suppressed: 0, skipped: 0, expired: 0, failed: 0, retry: 0, waiting: 0 };
    const claimed = (await query(`update ${table} o set send_after = now() + make_interval(mins => $3::int), attempted_at = now()
      where o.id in (select id from ${table} where status = 'pending' and send_after <= now() and ($2::uuid is null or tenant_id = $2::uuid)
                     order by send_after limit $1 for update skip locked)
      returning o.*`, [batch, onlyTenant, leaseMinutes])).rows;
    counts.claimed = claimed.length;
    let waitLogged = false;
    for (const row of claimed) {
      /** @param {string} code @param {string} message */
      const fail = async (code, message) => {
        const gaveUp = giveUpHours != null && row.created_at && Date.now() - new Date(row.created_at).getTime() > giveUpHours * 3600_000;
        const f = afterFailure(code, row.attempts || 0);
        if (gaveUp && f.status === 'pending') {
          counts.failed++;
          await query(`update ${table} set status = 'failed', last_error = $2, updated_at = now() where id = $1`, [row.id, `gave up after ${giveUpHours} hours: ${message}`.slice(0, 500)]);
          return;
        }
        if (f.waiting) {
          counts.waiting++;
          if (!waitLogged) { log(code === 'NOT_CONFIGURED' ? `email is not configured; ${claimed.length} message(s) wait` : `the provider refuses our key or sender (${message}); messages wait until it is fixed`); waitLogged = true; }
        } else if (f.status === 'failed') counts.failed++; else counts.retry++;
        await query(`update ${table} set status = $2, attempts = $3, last_error = $4,
          send_after = case when $5::int is null then send_after else now() + make_interval(mins => $5::int) end, updated_at = now() where id = $1`,
        [row.id, f.status, f.attempts, message.slice(0, 500), f.retryInMinutes]);
      };
      try {
        if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) { counts.expired++; await finish(row.id, 'expired', { last_error: 'past its expiry; never sent late' }); continue; }
        const m = await build(row);
        if (m && 'skip' in m) { counts.skipped++; await finish(row.id, 'skipped', { last_error: `skipped: ${m.skip}` }); continue; }
        if (row.category === 'marketing') {
          const h = m.headers || {};
          if (!h['List-Unsubscribe'] || !h['List-Unsubscribe-Post']) { await fail('NO_UNSUBSCRIBE', 'a marketing email needs its List-Unsubscribe headers'); continue; }
          const link = /<([^>]+)>/.exec(h['List-Unsubscribe']);
          if (!link || !m.content.html.includes(link[1])) { await fail('NO_UNSUBSCRIBE', 'a marketing email needs its unsubscribe link in the body'); continue; }
        }
        const r = await send({ ...m, idempotencyKey: row.id });
        if (r.status === 'suppressed') { counts.suppressed++; await finish(row.id, 'suppressed', { last_error: `suppressed: ${r.reason}` }); }
        else { counts[r.status === 'logged' ? 'logged' : 'sent']++; await finish(row.id, 'sent', { provider_id: r.id || r.status }); }
      } catch (e) {
        const code = e instanceof EmailError ? e.code : 'INTERNAL';
        try { await fail(code, `${code}: ${/** @type {Error} */ (e).message}`); } catch (e2) { log(`could not record the failure of ${row.id}: ${/** @type {Error} */ (e2).message}`); }
      }
    }
    return counts;
  }

  /** @type {ReturnType<typeof setInterval> | null} */ let timer = null;
  /** @type {Promise<unknown> | null} */ let running = null;
  /** One pass at a time per process. */
  const tick = () => { if (!running) running = drainOnce().catch((e) => log(`pass failed: ${e.message}`)).finally(() => { running = null; }); return running; };
  return {
    drainOnce, tick,
    start() { if (!timer) { timer = setInterval(tick, intervalMs); if (timer.unref) timer.unref(); } },
    stop() { if (timer) clearInterval(timer); timer = null; },
    /** Finished rows older than `days` (TatamiWay keeps 30). */
    purge(days = 30) { return query(`delete from ${table} where status in ('sent', 'suppressed', 'skipped', 'expired', 'failed') and updated_at < now() - make_interval(days => $1::int)`, [days]); },
    /** Counts by status for a console or the attention list. */
    async stats() { return (await query(`select status, count(*)::int as n from ${table} group by status`, [])).rows; },
  };
}

/**
 * Queue one message. The row carries ids and the data the template needs, not a rendered body (Restful), unless the
 * platform renders at queue time (TatamiWay) and puts it in `data`.
 * @param {(sql: string, params: unknown[]) => Promise<{ rows: any[] }>} query
 * @param {{ tenantId: string | null, to: string, template: string, data?: Record<string, unknown>, category?: 'transactional' | 'marketing',
 *   sendAfter?: Date | null, expiresAt?: Date | null, table?: string, dedupeKey?: string | null }} m
 */
export async function enqueue(query, { tenantId, to, template, data = {}, category = 'transactional', sendAfter = null, expiresAt = null, table = 'platform.email_outbox', dedupeKey = null }) {
  if (!/^[a-z_]+\.[a-z_]+$/.test(table)) throw new Error(`bad table name ${table}`);
  if (!ADDRESS.test(String(to || '').trim())) throw new EmailError('BAD_ADDRESS', `not an email address: ${JSON.stringify(to)}`);
  const r = await query(`insert into ${table} (tenant_id, to_address, template, data, category, send_after, expires_at, dedupe_key)
    values ($1, lower($2), $3, $4::jsonb, $5, coalesce($6::timestamptz, now()), $7, $8)
    on conflict (dedupe_key) where dedupe_key is not null do nothing returning id`,
  [tenantId, String(to).trim(), template, JSON.stringify(data), category, sendAfter, expiresAt, dedupeKey]);
  return r.rows[0] ? r.rows[0].id : null;
}

/** The template-per-event guard: events with no template. @param {readonly string[]} events @param {Record<string, unknown>} templates */
export const missingTemplates = (events, templates) => events.filter((e) => typeof templates[e] !== 'function');

/**
 * Verify a Resend (Svix) webhook: `svix-id`, `svix-timestamp`, `svix-signature` ("v1,<base64> v1,<base64>"), HMAC-SHA256
 * over "id.timestamp.body" with the secret after "whsec_", within `toleranceSec` of now.
 * @param {{ secret: string, headers: Record<string, string | undefined>, body: string, now?: number, toleranceSec?: number }} o
 */
export async function verifySvix({ secret, headers, body, now = Date.now(), toleranceSec = 300 }) {
  const { createHmac, timingSafeEqual } = await import('node:crypto');
  const id = headers['svix-id'], ts = headers['svix-timestamp'], sigs = headers['svix-signature'];
  if (!secret || !id || !ts || !sigs) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > toleranceSec) return false;
  const key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
  const want = createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest();
  return String(sigs).split(' ').some((part) => {
    const [v, s] = part.split(',');
    if (v !== 'v1' || !s) return false;
    const got = Buffer.from(s, 'base64');
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

/**
 * A provider event to a suppression: a hard bounce or a complaint suppresses the address; anything else is null.
 * @param {any} evt Resend's webhook body
 * @returns {{ email: string, reason: 'bounced' | 'complained' } | null}
 */
export function suppressionFrom(evt) {
  const to = evt && evt.data && (Array.isArray(evt.data.to) ? evt.data.to[0] : evt.data.to);
  if (!to) return null;
  const email = String(to).trim().toLowerCase();
  if (evt.type === 'email.complained') return { email, reason: 'complained' };
  if (evt.type === 'email.bounced') {
    const kind = evt.data.bounce && String(evt.data.bounce.type || '').toLowerCase();
    return kind && kind !== 'permanent' && kind !== 'hard' ? null : { email, reason: 'bounced' };
  }
  return null;
}
