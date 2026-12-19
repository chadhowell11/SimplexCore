// @ts-check
// Sign-in: email and password, then an authenticator code. MFA is required for every operator; there is no way
// around it. The first sign-in enrolls the authenticator (QR code), every later one asks for a code.
//
//   POST /api/auth/login   { email, password }  → { next: 'enroll', secret, otpauth, qr_data_url } | { next: 'code' }
//   POST /api/auth/code    { code }              → { ok: true } and the signed-in cookie
//   POST /api/auth/logout
//   GET  /api/auth/me                             → { operator } | 401
import { Router } from 'express';
import qrcode from 'qrcode-generator';
import { corePool } from '../lib/db.js';
import { totpKey } from '../lib/env.js';
import { HttpError } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { verifyPassword } from '../lib/auth/password.js';
import { newSecret, otpauthUrl, sealSecret, openSecret, matchStep } from '../lib/auth/totp.js';
import { createSession, endSession, currentSession, setCookie, readCookie } from '../lib/auth/session.js';

export const FAIL_WINDOW_MIN = 15;
export const MAX_FAILS_PER_EMAIL = 5;
export const MAX_FAILS_PER_IP = 20;

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function requireTotpKey() {
  const k = totpKey();
  if (!k) throw new HttpError(503, 'MFA_NOT_CONFIGURED', 'Sign-in is switched off: SXC_TOTP_KEY is not set on the server.');
  return k;
}

/** @param {string} email @param {string|null} ip */
async function tooManyFails(email, ip) {
  const r = await corePool().query(
    `select count(*) filter (where email = $1)::int as by_email, count(*) filter (where ip = $2)::int as by_ip
       from core.login_attempts where not ok and at > now() - make_interval(mins => $3)`, [email, ip, FAIL_WINDOW_MIN]);
  return r.rows[0].by_email >= MAX_FAILS_PER_EMAIL || r.rows[0].by_ip >= MAX_FAILS_PER_IP;
}

/** @param {string} email @param {string|null} ip @param {boolean} ok */
async function recordAttempt(email, ip, ok) {
  await corePool().query('insert into core.login_attempts (email, ip, ok) values ($1,$2,$3)', [email, ip, ok]);
}

/** A QR code as a GIF data URL (an <img>, so the console's strict CSP needs no inline styles). @param {string} text */
function qrDataUrl(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createDataURL(5, 12);
}

export function authRoutes() {
  const r = Router();

  r.post('/login', wrap(async (req, res) => {
    const key = requireTotpKey();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) throw new HttpError(400, 'VALIDATION', 'Enter your email and password.');
    const ip = req.ip || null;
    if (await tooManyFails(email, ip)) {
      throw new HttpError(429, 'TOO_MANY_ATTEMPTS', `Too many tries. Wait ${FAIL_WINDOW_MIN} minutes and try again.`);
    }
    const op = (await corePool().query('select * from core.operators where email = $1 and disabled_at is null', [email])).rows[0];
    const ok = !!op && await verifyPassword(password, op.password_hash);
    await recordAttempt(email, ip, ok);
    if (!ok) throw new HttpError(401, 'BAD_CREDENTIALS', "That email and password don't match an operator.");

    const { token, ttl } = await createSession(op.id, 'password', req);
    setCookie(res, token, ttl);
    if (op.totp_enrolled_at) return res.json({ next: 'code' });

    // Not enrolled yet: a fresh secret each time until the first code proves the authenticator has it.
    const secret = newSecret();
    await corePool().query('update core.operators set totp_secret_enc = $2, totp_last_step = null where id = $1', [op.id, sealSecret(secret, key)]);
    const url = otpauthUrl(op.email, secret);
    res.json({ next: 'enroll', secret, otpauth: url, qr_data_url: qrDataUrl(url) });
  }));

  r.post('/code', wrap(async (req, res) => {
    const key = requireTotpKey();
    const s = await currentSession(req);
    if (!s || s.stage !== 'password') throw new HttpError(401, 'NOT_SIGNED_IN', 'Your sign-in timed out. Enter your password again.');
    const op = (await corePool().query('select * from core.operators where id = $1', [s.operator_id])).rows[0];
    if (!op || !op.totp_secret_enc) throw new HttpError(401, 'NOT_SIGNED_IN', 'Enter your password again.');
    const ip = req.ip || null;
    if (await tooManyFails(op.email, ip)) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', `Too many tries. Wait ${FAIL_WINDOW_MIN} minutes and try again.`);

    const step = matchStep(openSecret(op.totp_secret_enc, key), String(req.body?.code || ''), new Date(), op.totp_last_step == null ? null : Number(op.totp_last_step));
    // The step is claimed conditionally, so the same code can't be used twice, even by two requests at once.
    const claimed = step != null && (await corePool().query(
      `update core.operators set totp_last_step = $2, totp_enrolled_at = coalesce(totp_enrolled_at, now()), last_sign_in_at = now()
        where id = $1 and (totp_last_step is null or totp_last_step < $2)`, [op.id, step])).rowCount === 1;
    await recordAttempt(op.email, ip, claimed);
    if (!claimed) throw new HttpError(401, 'BAD_CODE', "That code didn't match. Use the newest code your authenticator shows.");

    await endSession(s.token);
    const { token, ttl } = await createSession(op.id, 'full', req);
    setCookie(res, token, ttl);
    await audit({ operatorId: op.id, action: op.totp_enrolled_at ? 'operator.sign_in' : 'operator.mfa_enrolled', ip });
    res.json({ ok: true });
  }));

  r.post('/logout', wrap(async (req, res) => {
    await endSession(readCookie(req.get('cookie') || ''));
    setCookie(res, null, 0);
    res.json({ ok: true });
  }));

  r.get('/me', wrap(async (req, res) => {
    const s = await currentSession(req);
    if (!s || s.stage !== 'full') throw new HttpError(401, 'NOT_SIGNED_IN', 'Sign in to continue.');
    res.json({ operator: { id: s.operator_id, email: s.email, name: s.name } });
  }));

  return r;
}
