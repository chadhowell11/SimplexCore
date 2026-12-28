// @ts-check
// The only file that talks to Supabase's sign-in service. The browser never does: it posts to our own routes and holds
// two HttpOnly cookies, so no key or token is ever in a page's reach.
// A service that doesn't answer is 503 AUTH_UNAVAILABLE, never "wrong password" and never "signed out".
import { createHash } from 'node:crypto';
import { env } from './env.js';
import { HttpError } from './errors.js';

/** @typedef {{ id: string, email: string, last_sign_in_at?: string | null }} AuthUser */
/** @typedef {{ access_token: string, refresh_token: string, user: AuthUser }} AuthSession */

const unavailable = () => new HttpError(503, 'AUTH_UNAVAILABLE');

/** @param {string} method @param {string} path @param {{ body?: unknown, bearer?: string, admin?: boolean }} [o] @returns {Promise<{ status: number, body: any }>} */
async function call(method, path, { body, bearer, admin = false } = {}) {
  const key = String(env(admin ? 'supabaseSecretKey' : 'supabasePublicKey'));
  // Supabase's sb_publishable_ / sb_secret_ keys go in `apikey` only; its older keys are JWTs and go in both.
  const auth = bearer || (key.startsWith('eyJ') ? key : null);
  let res;
  try {
    res = await fetch(`${env('supabaseUrl')}/auth/v1${path}`, { method, signal: AbortSignal.timeout(10_000),
      headers: { apikey: key, ...(auth ? { authorization: `Bearer ${auth}` } : {}), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw unavailable(); }
  const out = await res.json().catch(() => ({}));
  if (res.status === 429) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Too many tries. Wait a few minutes and try again.');
  // Our own key refused is our problem, never the person's.
  if (res.status >= 500 || (admin && (res.status === 401 || res.status === 403))) { console.error(`sign-in service: ${method} ${path.split('?')[0]} answered ${res.status}`); throw unavailable(); }
  return { status: res.status, body: out };
}

/** @param {string} email @param {string} password @returns {Promise<AuthSession | null>} null: they don't match */
export async function passwordSignIn(email, password) {
  const r = await call('POST', '/token?grant_type=password', { body: { email, password } });
  if (r.status === 200) return r.body;
  if (r.status === 400 && (r.body.error_code || 'invalid_credentials') === 'invalid_credentials') return null;
  console.error(`sign-in service: password sign-in answered ${r.status} ${r.body.error_code || ''}`);
  throw unavailable();
}

/** @type {Map<string, { at: number, p: Promise<AuthSession | null> }>} */ const refreshing = new Map();
/** Two requests that arrive together share one refresh: a refresh token works once. @param {string} token */
export function refreshSession(token) {
  const now = Date.now();
  for (const [k, v] of refreshing) if (now - v.at > 10_000) refreshing.delete(k);
  const k = createHash('sha256').update(token).digest('hex');
  const have = refreshing.get(k);
  if (have) return have.p;
  const p = call('POST', '/token?grant_type=refresh_token', { body: { refresh_token: token } }).then((r) => (r.status === 200 ? r.body : null));
  refreshing.set(k, { at: now, p });
  p.catch(() => refreshing.delete(k));
  return p;
}

/** @type {Map<string, { at: number, user: AuthUser }>} */ const known = new Map();
const KNOWN_MS = 30_000;
const keyOf = (/** @type {string} */ t) => createHash('sha256').update(t).digest('hex');
/** Who an access token belongs to, asked of Supabase and remembered for 30 seconds. @param {string} token @returns {Promise<AuthUser | null>} */
export async function userOf(token) {
  const now = Date.now(), k = keyOf(token), have = known.get(k);
  if (have && now - have.at < KNOWN_MS) return have.user;
  const r = await call('GET', '/user', { bearer: token });
  if (r.status !== 200 || !r.body.id) { known.delete(k); return null; }
  if (known.size > 5000) known.clear();
  const user = { id: r.body.id, email: String(r.body.email || '').toLowerCase() };
  known.set(k, { at: now, user });
  return user;
}

/** @param {string} token */
export async function signOut(token) { known.delete(keyOf(token)); await call('POST', '/logout?scope=local', { bearer: token }).catch(() => {}); }

/** A one-time token for setting a password. We email it ourselves (lib/email.js). null: no such login. @param {string} email */
export async function passwordLink(email) {
  const r = await call('POST', '/admin/generate_link', { admin: true, body: { type: 'recovery', email } });
  if (r.status === 200 && r.body.hashed_token) return { token: String(r.body.hashed_token), user: /** @type {AuthUser} */ ({ id: r.body.id, email, last_sign_in_at: r.body.last_sign_in_at || null }) };
  if (r.status === 404 || r.body.error_code === 'user_not_found') return null;
  console.error(`sign-in service: generate_link answered ${r.status} ${r.body.error_code || ''}`);
  throw unavailable();
}

/** The login for an address, made if there isn't one. It has no password until its owner sets one from the emailed link. @param {string} email @returns {Promise<string>} the user's id */
export async function ensureLogin(email) {
  const have = await passwordLink(email);
  if (have) return have.user.id;
  const r = await call('POST', '/admin/users', { admin: true, body: { email, email_confirm: true } });
  if (r.status < 300 && r.body.id) return r.body.id;
  const again = await passwordLink(email); // made by another request a moment ago
  if (again) return again.user.id;
  throw unavailable();
}

/** @param {string} token @param {string} password @returns {Promise<AuthSession>} */
export async function setPassword(token, password) {
  const v = await call('POST', '/verify', { body: { type: 'recovery', token_hash: token } });
  if (v.status !== 200 || !v.body.access_token) throw new HttpError(400, 'LINK_USED', 'This link has been used or has expired. Ask for a new one with "Forgot your password?" on the sign-in page.');
  const r = await call('PUT', '/user', { bearer: v.body.access_token, body: { password } });
  if (r.status === 200 || r.body.error_code === 'same_password') return v.body;
  throw new HttpError(400, 'PASSWORD_REFUSED', `That password was refused: ${String(r.body.msg || r.body.message || 'choose a stronger one')}. Nothing was changed. Ask for a new link on the sign-in page and choose another.`);
}
