// @ts-check
// The signed-in person on a request. Two cookies on this host only: a short access token and the refresh token that
// renews it. HttpOnly, SameSite=Lax, Secure in production.
import { isProduction } from './env.js';
import { refreshSession, userOf } from './supabase-auth.js';

const ACCESS = 'exampleco_access', REFRESH = 'exampleco_refresh';
const DAYS_30 = 30 * 24 * 3600;

/** @param {any} req @param {string} name */
export function cookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) { try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; } }
  }
  return null;
}
/** @param {any} res @param {string} name @param {string | null} value */
function put(res, name, value) {
  res.append('Set-Cookie', `${name}=${value ? encodeURIComponent(value) : ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? DAYS_30 : 0}${isProduction() ? '; Secure' : ''}`);
}
/** @param {any} res @param {{ access_token: string, refresh_token: string }} s */
export function startSession(res, s) { put(res, ACCESS, s.access_token); put(res, REFRESH, s.refresh_token); }
/** @param {any} res */
export function clearSession(res) { put(res, ACCESS, null); put(res, REFRESH, null); }
/** @param {any} req */
export const accessToken = (req) => cookie(req, ACCESS);

/** Has a token's time passed (or nearly)? Only a hint for when to renew; Supabase decides what is valid. @param {string} jwt */
export function nearlyExpired(jwt, now = Date.now()) {
  try { return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8')).exp * 1000 - now < 60_000; } catch { return true; }
}

/** The person signed in on this request, renewing the session when it is due. null: nobody. @param {any} req @param {any} res */
export async function currentUser(req, res) {
  const access = cookie(req, ACCESS), refresh = cookie(req, REFRESH);
  if (access && !nearlyExpired(access)) { const u = await userOf(access); if (u) return u; }
  if (!refresh) return null;
  const s = await refreshSession(refresh);
  if (!s) { clearSession(res); return null; }
  startSession(res, s);
  return { id: s.user.id, email: String(s.user.email || '').toLowerCase() };
}
