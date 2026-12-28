// @ts-check
// Who may do what. No session is 401, no membership here is 403, a sign-in or database that can't be read is 503: the
// status always names the right party.
import { platformQuery, tenantDb } from '../lib/db.js';
import { HttpError, reading } from '../lib/errors.js';
import { roleAtLeast } from '../lib/platform.js';
import { currentUser } from '../lib/session.js';

/** @param {any} req @param {any} res */
async function signedIn(req, res) {
  res.set('Cache-Control', 'no-store');
  const u = await currentUser(req, res);
  if (!u) throw new HttpError(401, 'NOT_SIGNED_IN');
  return u;
}

/** A member of this tenant with at least this role. Sets req.member and req.db, the tenant's own scoped database. @param {'staff' | 'manager' | 'owner'} min */
export const requireMember = (min) => async (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
  if (!req.tenant) throw new HttpError(404, 'NOT_FOUND');
  if (!req.member) {
    const u = await signedIn(req, res);
    const m = (await reading(platformQuery('select role, name, email from public.memberships where tenant_id = $1 and user_id = $2', [req.tenant.id, u.id]))).rows[0];
    if (!m) throw new HttpError(403, 'NOT_A_MEMBER');
    req.member = { userId: u.id, email: m.email, name: m.name, role: m.role };
    req.db = tenantDb({ tenantId: req.tenant.id, role: m.role, userId: u.id });
  }
  if (!roleAtLeast(req.member.role, min)) throw new HttpError(403, 'INSUFFICIENT_ROLE');
  next();
};

/** A platform administrator, on the console's own address only. */
export const requirePlatformAdmin = async (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
  if (req.hostMatch?.kind !== 'console') throw new HttpError(404, 'NOT_FOUND');
  const u = await signedIn(req, res);
  if (!(await reading(platformQuery('select 1 from platform.platform_admins where user_id = $1', [u.id]))).rows[0]) throw new HttpError(403, 'NOT_PLATFORM_ADMIN');
  req.admin = u;
  next();
};

/** A change must come from a page on this same host, as JSON. SameSite cookies are the first lock; this is the second. */
export function sameOriginWrites(/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const origin = req.get('origin');
  let host = null;
  try { host = origin ? new URL(origin).host : null; } catch { host = ''; }
  if (host !== null && host !== req.get('host')) throw new HttpError(403, 'CROSS_ORIGIN', 'This request did not come from this site.');
  if (!req.is('application/json')) throw new HttpError(415, 'JSON_ONLY', 'Send JSON.');
  next();
}
