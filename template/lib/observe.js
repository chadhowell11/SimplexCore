// @ts-check
// Error tracking: the one place an unexpected failure is reported. Every report is one JSON line in the log and, when
// EXC_SENTRY_DSN is set, an event in Sentry (a plain POST, no SDK). It never throws and never holds a request up. It sends
// the error's type, message and stack with a few named tags: never a body, a header, a cookie or an email address.
import { randomUUID } from 'node:crypto';
import { env, isProduction, release } from './env.js';

const MAX_PER_MINUTE = 30;
const scrub = (/** @type {unknown} */ s) => String(s ?? '').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]').slice(0, 4000);
let minute = 0, sent = 0;

/** https://<key>@<host>/<project> to where events go, or null. @param {string | null} dsn */
export function parseDsn(dsn) {
  try {
    const u = new URL(String(dsn));
    const id = u.pathname.replace(/^\/+|\/+$/g, '');
    return u.username && /^\d+$/.test(id) && u.protocol === 'https:' ? { key: u.username, url: `https://${u.host}/api/${id}/envelope/` } : null;
  } catch { return null; }
}

/** @param {unknown} err @param {Record<string, unknown>} [tags] */
export function buildEvent(err, tags = {}) {
  const e = err instanceof Error ? err : new Error(String(err));
  const frames = String(e.stack || '').split('\n').slice(1).map((l) => l.match(/^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/)).filter((m) => !!m)
    .map((m) => ({ function: m[1] || '?', filename: m[2].replace(/^file:\/\//, ''), lineno: Number(m[3]), in_app: !/node_modules|node:/.test(m[2]) })).reverse();
  return {
    event_id: randomUUID().replace(/-/g, ''), timestamp: new Date().toISOString(), platform: 'node', level: 'error',
    release: release() || undefined, environment: isProduction() ? 'production' : 'development',
    tags: Object.fromEntries(Object.entries(tags).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, scrub(v).slice(0, 200)])),
    exception: { values: [{ type: e.name, value: scrub(e.message), stacktrace: { frames } }] },
  };
}

/** @param {unknown} err @param {Record<string, unknown>} [tags] area, tenant, requestId */
export function report(err, tags = {}) {
  try {
    const event = buildEvent(err, tags);
    console.error(JSON.stringify({ level: 'error', ...event.tags, error: event.exception.values[0].value, stack: scrub(err instanceof Error ? err.stack : '') }));
    const to = parseDsn(env('sentryDsn'));
    const now = Math.floor(Date.now() / 60_000);
    if (now !== minute) { minute = now; sent = 0; }
    if (!to || ++sent > MAX_PER_MINUTE) return;
    fetch(to.url, { method: 'POST', signal: AbortSignal.timeout(3000), headers: { 'content-type': 'application/x-sentry-envelope', 'x-sentry-auth': `Sentry sentry_version=7, sentry_key=${to.key}` },
      body: `${JSON.stringify({ event_id: event.event_id })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}` }).catch(() => {});
  } catch { /* reporting never makes things worse */ }
}
