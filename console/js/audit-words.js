// The change log in plain words. Pure: no DOM, so a unit test can hold it. An action or a detail with no words of its own
// is shown as it was recorded, never dropped.
const ACTIONS = {
  'operator.mfa_enrolled': 'Set up an authenticator', 'product.update': 'Changed a platform', 'alerts.test': 'Sent a test alert', 'meta.disconnect': 'Disconnected Facebook', 'google.disconnect': 'Disconnected Google',
  'operator.sign_in': 'Signed in', 'operator.password_changed': 'Changed the password', 'operator.codes_changed': 'Changed sign-in codes', 'operator.devices_forgotten': 'Forgot remembered devices',
  'presence.scan': 'Scanned a business', 'presence.approve': 'Approved a scan', 'presence.withdraw': 'Withdrew a scan', 'presence.baseline': 'Set a baseline', 'presence.unbaseline': 'Cleared a baseline',
  'presence.auto_approve': 'Changed automatic approval', 'presence.schedule': 'Changed the rescan schedule', 'presence.import': 'Brought in a baseline', 'presence.link': 'Linked a tenant', 'presence.unlink': 'Unlinked a tenant',
  'presence.request_retry': 'Tried a request again', 'presence.sign_up': 'Linked a new sign-up', 'presence.social': 'Read social posts', 'presence.social_approve': 'Approved a social reading', 'presence.social_withdraw': 'Withdrew a social reading',
};
const label = (k) => k.replace(/_/g, ' ');
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const val = (v) => (v === null || v === undefined || v === '' ? 'nothing' : v === true ? 'yes' : v === false ? 'no' : isObj(v) || Array.isArray(v) ? JSON.stringify(v) : String(v));

export const actionWords = (action) => ACTIONS[action] || action;
/** @param {any} detail @returns {string[]} one line per change */
export function detailWords(detail) {
  if (!isObj(detail)) return [];
  const { from, to, ...rest } = detail;
  const out = [];
  if ('from' in detail || 'to' in detail) {
    if (isObj(from) || isObj(to)) {
      for (const k of new Set([...Object.keys(from || {}), ...Object.keys(to || {})])) {
        const a = (from || {})[k], b = (to || {})[k];
        if (a === undefined) out.push(`${label(k)}: ${val(b)}`);
        else if (b === undefined) out.push(`${label(k)}: was ${val(a)}`);
        else if (val(a) !== val(b)) out.push(`${label(k)}: ${val(a)} \u2192 ${val(b)}`);
      }
    } else out.push(`${val(from)} \u2192 ${val(to)}`);
  }
  for (const [k, v] of Object.entries(rest)) out.push(`${label(k)}: ${val(v)}`);
  return out;
}
