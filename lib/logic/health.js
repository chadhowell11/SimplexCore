// @ts-check
// Pure rules for a platform's health state. No clock, no I/O: `now` is an input.
//
//   unknown   never checked (or not since SimplexCore started watching). Never shown as down.
//   up        the last check passed.
//   slow      the last check passed but took longer than SLOW_MS.
//   degraded  1 or 2 checks in a row failed: one bad check is a blip, not an outage.
//   down      DOWN_AFTER or more checks in a row failed.

export const SLOW_MS = 3000;
export const DOWN_AFTER = 3;
export const STATES = /** @type {const} */ (['unknown', 'up', 'slow', 'degraded', 'down']);

/**
 * Whether one probe passed: a 2xx answer whose JSON body, when it has `ok`, does not say false.
 * Every platform's health route answers `{ ok: true|false, ... }` (a real read and write of its database).
 * @param {{ httpStatus: number|null, body: unknown, error?: string|null }} p
 */
export function probePassed(p) {
  if (p.error || p.httpStatus == null) return false;
  if (p.httpStatus < 200 || p.httpStatus > 299) return false;
  const b = p.body;
  if (b && typeof b === 'object' && 'ok' in b && /** @type {any} */ (b).ok === false) return false;
  return true;
}

/**
 * @typedef {{ state: string, since: Date|string, consecutive_failures: number, last_ok_at?: Date|string|null }} Status
 * @param {Status|null} prev  null when the product has never been checked
 * @param {{ ok: boolean, latencyMs: number|null }} probe
 * @param {Date} now
 * @returns {{ state: string, since: Date, consecutive_failures: number, last_ok_at: Date|null }}
 */
export function nextStatus(prev, probe, now) {
  const failures = probe.ok ? 0 : (prev ? prev.consecutive_failures : 0) + 1;
  let state;
  if (probe.ok) state = probe.latencyMs != null && probe.latencyMs > SLOW_MS ? 'slow' : 'up';
  else state = failures >= DOWN_AFTER ? 'down' : 'degraded';
  const changed = !prev || prev.state !== state;
  return {
    state,
    since: changed ? now : new Date(prev.since),
    consecutive_failures: failures,
    last_ok_at: probe.ok ? now : prev && prev.last_ok_at ? new Date(prev.last_ok_at) : null,
  };
}

/** A short reason for a failed probe, in words, never a stack trace. @param {{ httpStatus: number|null, error?: string|null, body?: unknown }} p */
export function failureReason(p) {
  if (p.error) return p.error;
  if (p.httpStatus != null && (p.httpStatus < 200 || p.httpStatus > 299)) return `answered HTTP ${p.httpStatus}`;
  return 'answered ok: false';
}
