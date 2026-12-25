// Display helpers. Times are shown in the viewer's own time zone.
import { h } from './dom.js';
const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
export function ago(iso) {
  if (!iso) return 'never';
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  const a = Math.abs(s);
  if (a < 60) return rtf.format(Math.round(s), 'second');
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  return rtf.format(Math.round(s / 86400), 'day');
}
export const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
export const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '');
/** A calendar day (YYYY-MM-DD) that has no time of its own, so no time zone may move it. @param {string} d */
export const dayOnly = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' }) : '');
export const num = (n) => (n == null ? '' : Number(n).toLocaleString());
const HEALTH = {
  up: ['good', 'Up'], slow: ['warn', 'Slow'], degraded: ['warn', 'Failing checks'], down: ['bad', 'Down'], unknown: ['plain', 'Not checked yet'],
};
export const healthChip = (state) => { const [c, t] = HEALTH[state] || HEALTH.unknown; return h('span', { class: `chip ${c}` }, t); };
const DOMAIN = {
  active: ['good', 'Active'], pending_dns: ['note', 'Awaiting DNS'], pending_tls: ['note', 'Issuing TLS'], degraded: ['warn', 'Degraded'], failed: ['bad', 'Failed'],
};
export const domainChip = (state) => { const [c, t] = DOMAIN[state] || ['plain', state]; return h('span', { class: `chip ${c}` }, t); };
// A tenant's status, in the platform's own word. One we don't know is shown as it is, uncoloured.
const TENANT = { live: 'good', active: 'good', trial: 'note', trialing: 'note', draft: 'note', setup: 'note', onboarding: 'note', suspended: 'warn', past_due: 'warn', paused: 'warn' };
export const tenantChip = (status) => { const s = String(status || ''); return s ? h('span', { class: `chip ${TENANT[s] || 'plain'}` }, `${s[0].toUpperCase()}${s.slice(1)}`.replace(/_/g, ' ')) : null; };
export const levelChip = (level) => h('span', { class: `chip ${{ critical: 'bad', warning: 'warn', note: 'note' }[level] || 'plain'}` }, { critical: 'Critical', warning: 'Warning', note: 'Note' }[level] || level);

// A collector's state as a sentence: not connected, could not read (with the last good read), or read.
export function readState(run) {
  if (!run || run.state === 'not_configured') return { kind: 'not_configured', text: 'Not connected yet' };
  if (run.state === 'failed') return { kind: 'failed', text: `Couldn't read ${ago(run.last_attempt_at)}: ${run.last_error || 'no detail'}${run.last_ok_at ? `. Showing the read from ${ago(run.last_ok_at)}.` : '. Nothing read yet.'}` };
  return { kind: 'ok', text: `Read ${ago(run.last_ok_at)}` };
}
