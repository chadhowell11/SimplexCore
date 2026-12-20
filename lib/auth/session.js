// @ts-check
// Console sessions: a random token in an HttpOnly, SameSite=Strict cookie; the database keeps only its sha256.
// A session starts at stage 'password' (password right, authenticator code owed) and is replaced by a new token
// at stage 'full' once the code is right, so a token seen before sign-in never becomes a signed-in one.
// A remembered device (D19) is a second cookie, sxc_device: for 30 days a sign-in there needs the password only, and its
// sessions last 30 days (signed out after 7 days unused) instead of 12 hours (2 hours unused).
import { randomBytes, createHash } from 'node:crypto';
import { corePool } from '../db.js';
import { HttpError } from '../errors.js';
import { isProduction, publicOrigin } from '../env.js';

export const COOKIE = 'sxc_session';
export const PASSWORD_STAGE_MS = 10 * 60_000;
export const FULL_MS = 12 * 3600_000;
export const IDLE_MS = 2 * 3600_000;
export const LONG_MS = 30 * 24 * 3600_000;
export const LONG_IDLE_MS = 7 * 24 * 3600_000;
export const DEVICE_COOKIE = 'sxc_device';
export const DEVICE_MS = 30 * 24 * 3600_000;

const sha = (t) => createHash('sha256').update(t).digest('hex');

export function secureCookies() {
  const o = publicOrigin();
  return isProduction() || (!!o && o.startsWith('https://'));
}

/** @param {string} header */
export function readCookie(header, name = COOKIE) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/** @param {import('express').Response} res @param {string|null} token @param {number} maxAgeMs */
export function setCookie(res, token, maxAgeMs, name = COOKIE) {
  const bits = [`${name}=${token ? encodeURIComponent(token) : ''}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${token ? Math.floor(maxAgeMs / 1000) : 0}`];
  if (secureCookies()) bits.push('Secure');
  res.append('Set-Cookie', bits.join('; '));
}

/**
 * @param {string} operatorId @param {'password'|'full'} stage @param {import('express').Request} req
 * @param {{ long?: boolean }} [opts] long: a remembered device's session (30 days, 7 days idle)
 */
export async function createSession(operatorId, stage, req, { long = false } = {}) {
  const token = randomBytes(32).toString('base64url');
  const isLong = long && stage === 'full';
  const ttl = stage === 'full' ? (isLong ? LONG_MS : FULL_MS) : PASSWORD_STAGE_MS;
  await corePool().query(
    `insert into core.sessions (token_hash, operator_id, stage, expires_at, ip, user_agent, idle_secs) values ($1,$2,$3, now() + make_interval(secs => $4), $5, $6, $7)`,
    [sha(token), operatorId, stage, ttl / 1000, req.ip || null, String(req.get('user-agent') || '').slice(0, 300), isLong ? LONG_IDLE_MS / 1000 : null]);
  return { token, ttl };
}

/** Remember this browser for an operator: password-only sign-ins here for DEVICE_MS. @param {string} operatorId @param {import('express').Request} req */
export async function rememberDevice(operatorId, req) {
  const token = randomBytes(32).toString('base64url');
  await corePool().query(
    `insert into core.trusted_devices (token_hash, operator_id, expires_at, ip, user_agent) values ($1,$2, now() + make_interval(secs => $3), $4, $5)`,
    [sha(token), operatorId, DEVICE_MS / 1000, req.ip || null, String(req.get('user-agent') || '').slice(0, 300)]);
  return { token, ttl: DEVICE_MS };
}

/**
 * Is this request's browser remembered for this operator? Marks it used when it is.
 * @param {import('express').Request} req @param {string} operatorId
 */
export async function isRememberedDevice(req, operatorId) {
  const token = readCookie(req.get('cookie') || '', DEVICE_COOKIE);
  if (!token) return false;
  const r = await corePool().query(
    `update core.trusted_devices set last_used_at = now() where token_hash = $1 and operator_id = $2 and expires_at > now()`,
    [sha(token), operatorId]);
  return r.rowCount === 1;
}

/** The stored form of this request's device cookie, or null. @param {import('express').Request} req */
export function deviceHash(req) {
  const token = readCookie(req.get('cookie') || '', DEVICE_COOKIE);
  return token ? sha(token) : null;
}

/** The stored form of a session token. @param {string} token */
export const tokenHash = (token) => sha(token);

/** @param {string|null} token */
export async function endSession(token) {
  if (token) await corePool().query('delete from core.sessions where token_hash = $1', [sha(token)]);
}

/**
 * The session for this request, or null. Expired, idle or disabled-operator sessions count as none.
 * @param {import('express').Request} req
 */
export async function currentSession(req) {
  const token = readCookie(req.get('cookie') || '');
  if (!token) return null;
  const r = await corePool().query(
    `update core.sessions s set last_seen_at = now()
       from core.operators o
      where s.token_hash = $1 and o.id = s.operator_id and o.disabled_at is null
        and s.expires_at > now() and s.last_seen_at > now() - make_interval(secs => coalesce(s.idle_secs, $2))
     returning s.stage, s.operator_id, o.email, o.name`, [sha(token), IDLE_MS / 1000]);
  return r.rows[0] ? { token, ...r.rows[0] } : null;
}

/** Signed-in operators only. 401 with no session; the page sends the person to sign in. */
/** @type {import('express').RequestHandler} */
export async function requireOperator(req, res, next) {
  try {
    const s = await currentSession(req);
    if (!s || s.stage !== 'full') throw new HttpError(401, 'NOT_SIGNED_IN', 'Sign in to continue.');
    /** @type {any} */ (req).operator = { id: s.operator_id, email: s.email, name: s.name };
    next();
  } catch (e) { next(e); }
}

/**
 * Writes must come from the console itself: a JSON body, and an Origin (when the browser sends one) that is ours.
 * SameSite=Strict already keeps the cookie off other sites' requests; this is the second lock.
 * @type {import('express').RequestHandler}
 */
export function sameOriginWrites(req, _res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const origin = req.get('origin');
  const want = publicOrigin() || `${req.protocol}://${req.get('host')}`;
  if (origin && origin !== want) return next(new HttpError(403, 'CROSS_ORIGIN', 'This request did not come from the console.'));
  if (!req.is('application/json')) return next(new HttpError(415, 'JSON_ONLY', 'Send JSON.'));
  next();
}
