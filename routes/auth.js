// @ts-check
// Sign-in: email and password, then an authenticator code. The first sign-in always enrolls the authenticator (QR code).
// After that (D19) a code is skipped on a remembered device (30 days from the code that remembered it) and when the
// operator has turned codes off for their account, which needs their password and a current code. "Remember this
// device" also makes the session long: 30 days, signed out after 7 days unused (otherwise 12 hours, 2 hours unused).
//
//   POST /api/auth/login   { email, password, remember } → { next: 'enroll', … } | { next: 'code' } | { next: 'done' }
//   POST /api/auth/code    { code, remember }    → { ok: true } and the signed-in cookie (and the device cookie)
//   POST /api/auth/logout
//   GET  /api/auth/me                             → { operator } | 401
//   POST /api/auth/password { current, next }     → { ok: true }; other sessions and remembered devices are signed out
//   GET  /api/auth/security                       → { codes: 'on'|'off', remembered_devices, this_device_remembered }
//   POST /api/auth/codes   { on, password, code } → turn codes off (password and code) or back on (password)
//   POST /api/auth/devices/forget                 → every remembered device of this operator is forgotten
import { Router } from 'express';
import qrcode from 'qrcode-generator';
import { corePool } from '../lib/db.js';
import { totpKey } from '../lib/env.js';
import { HttpError } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { verifyPassword, hashPassword, MIN_PASSWORD } from '../lib/auth/password.js';
import { newSecret, otpauthUrl, sealSecret, openSecret, matchStep } from '../lib/auth/totp.js';
import { createSession, endSession, currentSession, setCookie, readCookie, tokenHash, rememberDevice, isRememberedDevice, deviceHash, DEVICE_COOKIE } from '../lib/auth/session.js';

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

/** @param {import('express').Request} req */
async function fullSession(req) {
  const s = await currentSession(req);
  if (!s || s.stage !== 'full') throw new HttpError(401, 'NOT_SIGNED_IN', 'Sign in to continue.');
  return s;
}

/** The password typed again for a security change; counts toward the lockout like any other try. */
async function checkPasswordAgain(op, password, ip) {
  if (await tooManyFails(op.email, ip)) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', `Too many tries. Wait ${FAIL_WINDOW_MIN} minutes and try again.`);
  const ok = await verifyPassword(password, op.password_hash);
  await recordAttempt(op.email, ip, ok);
  // 403, not 401: the operator is signed in; the password they typed is what's wrong.
  if (!ok) throw new HttpError(403, 'BAD_PASSWORD', "Your password isn't right. Nothing was changed.");
}

/**
 * Claim an authenticator code for an operator: right, and newer than the last one used (so a code works once, even
 * for two requests at once). Returns true when claimed. @param {any} op @param {string} code @param {Buffer} key
 */
async function claimCode(op, code, key, extraSet = '') {
  const step = matchStep(openSecret(op.totp_secret_enc, key), code, new Date(), op.totp_last_step == null ? null : Number(op.totp_last_step));
  return step != null && (await corePool().query(
    `update core.operators set totp_last_step = $2${extraSet}
      where id = $1 and (totp_last_step is null or totp_last_step < $2)`, [op.id, step])).rowCount === 1;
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
    const remember = req.body?.remember === true;
    if (!email || !password) throw new HttpError(400, 'VALIDATION', 'Enter your email and password.');
    const ip = req.ip || null;
    if (await tooManyFails(email, ip)) {
      throw new HttpError(429, 'TOO_MANY_ATTEMPTS', `Too many tries. Wait ${FAIL_WINDOW_MIN} minutes and try again.`);
    }
    const op = (await corePool().query('select * from core.operators where email = $1 and disabled_at is null', [email])).rows[0];
    const ok = !!op && await verifyPassword(password, op.password_hash);
    await recordAttempt(email, ip, ok);
    if (!ok) throw new HttpError(401, 'BAD_CREDENTIALS', "That email and password don't match an operator.");

    // Enrolled, and this browser is remembered or the operator turned codes off: the password is enough.
    if (op.totp_enrolled_at) {
      const via = await isRememberedDevice(req, op.id) ? 'remembered_device' : op.codes_off_at ? 'codes_off' : null;
      if (via) {
        const long = via === 'remembered_device' || remember;
        const { token, ttl } = await createSession(op.id, 'full', req, { long });
        setCookie(res, token, ttl);
        await corePool().query('update core.operators set last_sign_in_at = now() where id = $1', [op.id]);
        await audit({ operatorId: op.id, action: 'operator.sign_in', detail: { without_code: via, long }, ip });
        return res.json({ next: 'done' });
      }
    }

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

    const remember = req.body?.remember === true;
    const claimed = await claimCode(op, String(req.body?.code || ''), key, ', totp_enrolled_at = coalesce(totp_enrolled_at, now()), last_sign_in_at = now()');
    await recordAttempt(op.email, ip, claimed);
    if (!claimed) throw new HttpError(401, 'BAD_CODE', "That code didn't match. Use the newest code your authenticator shows.");

    await endSession(s.token);
    const { token, ttl } = await createSession(op.id, 'full', req, { long: remember });
    setCookie(res, token, ttl);
    if (remember) {
      const d = await rememberDevice(op.id, req);
      setCookie(res, d.token, d.ttl, DEVICE_COOKIE);
    }
    await audit({ operatorId: op.id, action: op.totp_enrolled_at ? 'operator.sign_in' : 'operator.mfa_enrolled', detail: remember ? { remembered_device: true } : {}, ip });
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

  r.post('/password', wrap(async (req, res) => {
    const s = await fullSession(req);
    const current = String(req.body?.current || '');
    const next = String(req.body?.next || '');
    if (next.length < MIN_PASSWORD) throw new HttpError(400, 'VALIDATION', `The new password needs at least ${MIN_PASSWORD} characters.`);
    if (next === current) throw new HttpError(400, 'VALIDATION', 'The new password is the same as the current one.');
    const op = (await corePool().query('select id, email, password_hash from core.operators where id = $1 and disabled_at is null', [s.operator_id])).rows[0];
    if (!op) throw new HttpError(401, 'NOT_SIGNED_IN', 'Sign in to continue.');
    const ip = req.ip || null;
    await checkPasswordAgain(op, current, ip);

    const hash = await hashPassword(next);
    const client = await corePool().connect();
    try {
      await client.query('begin');
      await client.query('update core.operators set password_hash = $2 where id = $1', [op.id, hash]);
      // Every other session of this operator ends; this one stays signed in.
      await client.query('delete from core.sessions where operator_id = $1 and token_hash <> $2', [op.id, tokenHash(s.token)]);
      await client.query('delete from core.trusted_devices where operator_id = $1 and token_hash is distinct from $2', [op.id, deviceHash(req)]);
      await client.query('commit');
    } catch {
      await client.query('rollback').catch(() => {});
      throw new HttpError(503, 'STORE_UNAVAILABLE', "Couldn't save the new password. Nothing was changed; try again.");
    } finally { client.release(); }
    await audit({ operatorId: op.id, action: 'operator.password_changed', target: op.email, ip });
    res.json({ ok: true });
  }));

  r.get('/security', wrap(async (req, res) => {
    const s = await fullSession(req);
    const row = (await corePool().query(
      `select o.codes_off_at, (select count(*)::int from core.trusted_devices d where d.operator_id = o.id and d.expires_at > now()) as remembered
         from core.operators o where o.id = $1`, [s.operator_id])).rows[0];
    const mine = deviceHash(req);
    const here = !!mine && (await corePool().query(
      'select 1 from core.trusted_devices where token_hash = $1 and operator_id = $2 and expires_at > now()', [mine, s.operator_id])).rowCount === 1;
    res.json({ codes: row.codes_off_at ? 'off' : 'on', codes_off_at: row.codes_off_at, remembered_devices: row.remembered, this_device_remembered: here });
  }));

  // Codes off needs the password and a current code (proof the person still holds the authenticator); back on needs
  // the password. Turning them back on also forgets every other remembered device.
  r.post('/codes', wrap(async (req, res) => {
    const key = requireTotpKey();
    const s = await fullSession(req);
    if (typeof req.body?.on !== 'boolean') throw new HttpError(400, 'VALIDATION', 'Say whether codes should be on or off.');
    const on = req.body.on;
    const op = (await corePool().query('select * from core.operators where id = $1 and disabled_at is null', [s.operator_id])).rows[0];
    if (!op) throw new HttpError(401, 'NOT_SIGNED_IN', 'Sign in to continue.');
    const ip = req.ip || null;
    await checkPasswordAgain(op, String(req.body?.password || ''), ip);
    const was = op.codes_off_at ? 'off' : 'on';
    if (!on) {
      if (!op.totp_secret_enc || !op.totp_enrolled_at) throw new HttpError(409, 'NOT_ENROLLED', 'Set up your authenticator first.');
      const claimed = await claimCode(op, String(req.body?.code || ''), key);
      await recordAttempt(op.email, ip, claimed);
      if (!claimed) throw new HttpError(403, 'BAD_CODE', "That code didn't match. Nothing was changed.");
    }
    try {
      await corePool().query('update core.operators set codes_off_at = $2 where id = $1', [op.id, on ? null : new Date()]);
      if (on) await corePool().query('delete from core.trusted_devices where operator_id = $1 and token_hash is distinct from $2', [op.id, deviceHash(req)]);
    } catch {
      throw new HttpError(503, 'STORE_UNAVAILABLE', "Couldn't save that. Nothing was changed; try again.");
    }
    const now = on ? 'on' : 'off';
    if (was !== now) await audit({ operatorId: op.id, action: 'operator.codes_changed', target: op.email, detail: { from: was, to: now }, ip });
    res.json({ ok: true, codes: now });
  }));

  r.post('/devices/forget', wrap(async (req, res) => {
    const s = await fullSession(req);
    let n;
    try {
      n = (await corePool().query('delete from core.trusted_devices where operator_id = $1', [s.operator_id])).rowCount;
    } catch {
      throw new HttpError(503, 'STORE_UNAVAILABLE', "Couldn't forget the devices. Nothing was changed; try again.");
    }
    setCookie(res, null, 0, DEVICE_COOKIE);
    await audit({ operatorId: s.operator_id, action: 'operator.devices_forgotten', detail: { count: n }, ip: req.ip || null });
    res.json({ ok: true, forgotten: n });
  }));

  return r;
}
