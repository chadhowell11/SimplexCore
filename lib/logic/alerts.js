// @ts-check
// Pure rules for when to email the owner, and what the email says. No clock, no I/O.
//
//   down            a platform reaches `down` (DOWN_AFTER failed checks in a row) from anything else.
//   recovered       a platform that was `down` passes a check again. Degraded on its own is a blip: no email.
//   read_failing    a platform's tenant/domain/activity read has been failing for READ_FAILING_AFTER_MS.
//   read_recovered  that read works again, after we had emailed about it.

export const READ_FAILING_AFTER_MS = 60 * 60_000;
export const ALERT_KINDS = /** @type {const} */ (['down', 'recovered', 'read_failing', 'read_recovered', 'test']);
export const MAX_ATTEMPTS = 5;

/** @param {string|null|undefined} prev @param {string} next @returns {'down'|'recovered'|null} */
export function healthAlert(prev, next) {
  if (next === 'down' && prev !== 'down') return 'down';
  if (prev === 'down' && (next === 'up' || next === 'slow')) return 'recovered';
  return null;
}

/**
 * @param {{ state: string, failing_since?: Date|string|null, alerted_at?: Date|string|null }} run  after this attempt
 * @param {Date} now
 * @returns {'read_failing'|'read_recovered'|null}
 */
export function readAlert(run, now) {
  if (run.state === 'failed' && run.failing_since && !run.alerted_at
      && now.getTime() - new Date(run.failing_since).getTime() >= READ_FAILING_AFTER_MS) return 'read_failing';
  if (run.state === 'ok' && run.alerted_at) return 'read_recovered';
  return null;
}

/**
 * The email for one alert, as plain text.
 * @param {string} kind
 * @param {{ product?: string, reason?: string|null, since?: Date|string|null, what?: string, consoleUrl?: string|null }} d
 * @returns {{ subject: string, body: string }}
 */
export function alertEmail(kind, d) {
  const p = d.product || 'A platform';
  const since = d.since ? new Date(d.since).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : null;
  const link = d.consoleUrl ? `\n\nOpen the console: ${d.consoleUrl}` : '';
  switch (kind) {
    case 'down': return { subject: `${p} is down`, body: `${p} failed its health check three times in a row${d.reason ? `: ${d.reason}` : ''}.\n\nSimplexCore keeps checking every minute and will email you when it recovers.${link}` };
    case 'recovered': return { subject: `${p} is back up`, body: `${p} is passing its health check again${since ? ` (it had been down since ${since})` : ''}.${link}` };
    case 'read_failing': return { subject: `Can't read ${p}'s ${d.what || 'data'}`, body: `SimplexCore has not been able to read ${p}'s ${d.what || 'data'} for over an hour${d.reason ? `: ${d.reason}` : ''}.\n\nThe console still shows the last good copy, marked stale. The platform itself is not affected.${link}` };
    case 'read_recovered': return { subject: `${p}'s ${d.what || 'data'} is readable again`, body: `SimplexCore can read ${p}'s ${d.what || 'data'} again.${link}` };
    case 'test': return { subject: 'SimplexCore test alert', body: `This is a test alert from SimplexCore. If you are reading it, alerts reach you.${link}` };
    default: throw new Error(`unknown alert kind: ${kind}`);
  }
}
