// @ts-check
// Sign-in, on every host. /api/auth/login, /logout, /forgot, /set-password.
import { Router } from 'express';
import { platformQuery } from '../lib/db.js';
import { queueEmail } from '../lib/email.js';
import { HttpError, invalid, notFound, reading, writing } from '../lib/errors.js';
import { limiter } from '../lib/limits.js';
import { email, text } from '../lib/logic/validate.js';
import { accessToken, clearSession, startSession } from '../lib/session.js';
import { passwordSignIn, setPassword, signOut } from '../lib/supabase-auth.js';

export const MIN_PASSWORD = 12;

/** Is this address someone who may sign in on this host? @param {any} req @param {string} address */
async function belongsHere(req, address) {
  if (req.hostMatch?.kind === 'console') return !!(await reading(platformQuery('select 1 from platform.platform_admins where email = $1', [address]))).rows[0];
  return !!(await reading(platformQuery('select 1 from public.memberships where tenant_id = $1 and email = $2', [req.tenant.id, address]))).rows[0];
}

export function authRoutes() {
  const r = Router();
  const tries = limiter({ max: 10, minutes: 15 }), resets = limiter({ max: 5, minutes: 15 });
  r.use((req, _res, next) => { const q = /** @type {any} */ (req); if (!q.tenant && q.hostMatch?.kind !== 'console') throw notFound(); next(); });

  r.post('/login', async (req, res) => {
    const address = email(req.body?.email), password = String(req.body?.password || '');
    if (!password) throw invalid('Enter your password.', 'password');
    tries.hit([`e:${address}`, `i:${req.ip}`]);
    const s = await passwordSignIn(address, password);
    if (!s) throw new HttpError(401, 'BAD_CREDENTIALS', "That email and password don't match.");
    startSession(res, s);
    res.json({ ok: true });
  });
  r.post('/logout', async (req, res) => {
    const t = accessToken(req);
    if (t) await signOut(t);
    clearSession(res);
    res.json({ ok: true });
  });
  // The answer is the same whether or not the address is known, so it can't be used to find out who works here.
  r.post('/forgot', async (req, res) => {
    const address = email(req.body?.email);
    resets.hit([`e:${address}`, `i:${req.ip}`]);
    if (await belongsHere(req, address)) await writing(queueEmail({ tenantId: /** @type {any} */ (req).tenant?.id || null, to: address, template: 'password_reset' }));
    res.json({ ok: true });
  });
  r.post('/set-password', async (req, res) => {
    const token = text(req.body?.token, 'token', 'The link', { max: 500 }), password = String(req.body?.password || '');
    if (password.length < MIN_PASSWORD) throw invalid(`Choose a password of at least ${MIN_PASSWORD} characters.`, 'password');
    tries.hit([`i:${req.ip}`]);
    startSession(res, await setPassword(token, password));
    res.json({ ok: true });
  });
  return r;
}
