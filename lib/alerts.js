// @ts-check
// Alert email: an outbox in core.alerts, sent through Resend.
//
//   enqueue(client, …)   writes the alert row inside the caller's transaction, so an alert exists exactly when the
//                        change it reports was saved.
//   sendPending()        sends what is pending. The row id is the Resend idempotency key, so a retry after a lost
//                        answer never sends twice. Not configured is its own state, never "failed".
import { corePool } from './db.js';
import { alertConfig, publicOrigin } from './env.js';
import { alertEmail, MAX_ATTEMPTS } from './logic/alerts.js';

export const RESEND_URL = 'https://api.resend.com/emails';
const SEND_TIMEOUT_MS = 10_000;

/**
 * @param {import('pg').PoolClient|import('pg').Pool} c
 * @param {string} kind @param {string|null} productKey
 * @param {{ product?: string, reason?: string|null, since?: Date|string|null, what?: string }} d
 */
export async function enqueue(c, kind, productKey, d) {
  const { subject, body } = alertEmail(kind, { ...d, consoleUrl: publicOrigin() });
  const r = await c.query('insert into core.alerts (product_key, kind, subject, body) values ($1,$2,$3,$4) returning id', [productKey, kind, subject, body]);
  return Number(r.rows[0].id);
}

/** The function that talks to Resend. Tests swap it (setAlertSender) so nothing leaves the machine. */
let sender = /** @type {typeof fetch} */ ((...a) => fetch(...a));
/** @param {typeof fetch} f */
export function setAlertSender(f) { sender = f; }

/** @param {{ fetchImpl?: typeof fetch, only?: number|null }} [o] */
export async function sendPending({ fetchImpl = sender, only = null } = {}) {
  const db = corePool();
  const cfg = alertConfig();
  if (!cfg) {
    await db.query(`update core.alerts set state = 'not_configured' where state = 'pending' ${only ? 'and id = $1' : ''}`, only ? [only] : []);
    return { sent: 0, failed: 0, notConfigured: true };
  }
  const rows = (await db.query(
    `select id, subject, body, attempts from core.alerts where state = 'pending' ${only ? 'and id = $1' : ''} order by id limit 20`, only ? [only] : [])).rows;
  let sent = 0, failed = 0;
  for (const a of rows) {
    let error = null;
    try {
      const res = await fetchImpl(RESEND_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        headers: { authorization: `Bearer ${cfg.key}`, 'content-type': 'application/json', 'idempotency-key': `simplexcore-alert-${a.id}` },
        body: JSON.stringify({ from: cfg.from, to: cfg.to, subject: a.subject, text: a.body }),
      });
      if (!res.ok) {
        const t = await res.text().catch(() => '');
        let msg = t;
        try { msg = JSON.parse(t).message || t; } catch { /* plain text */ }
        error = `Resend answered ${res.status}${msg ? `: ${String(msg).slice(0, 200)}` : ''}`;
      }
    } catch (e) {
      error = `couldn't reach Resend (${/** @type {Error} */ (e).message})`;
    }
    if (!error) {
      await db.query(`update core.alerts set state = 'sent', sent_at = now(), attempts = attempts + 1, last_error = null where id = $1`, [a.id]);
      sent++;
    } else {
      const giveUp = a.attempts + 1 >= MAX_ATTEMPTS;
      await db.query(`update core.alerts set attempts = attempts + 1, last_error = $2, state = $3 where id = $1`, [a.id, error, giveUp ? 'failed' : 'pending']);
      failed++;
      console.error(`alert ${a.id}: ${error}`);
    }
  }
  return { sent, failed, notConfigured: false };
}

/** Who alerts go to, for the console. Never the key. */
export function alertTargets() {
  const cfg = alertConfig();
  return cfg ? { configured: true, to: cfg.to, from: cfg.from } : { configured: false, to: [], from: null };
}
