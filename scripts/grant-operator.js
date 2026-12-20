// @ts-check
// Make (or re-enable) a console operator. The first operator is made this way, from Render's Shell:
//   node scripts/grant-operator.js you@example.com "Your Name"
// It prints a password to sign in with, shown once; the first sign-in then enrolls an authenticator app.
//   node scripts/grant-operator.js you@example.com --reset    new password, authenticator re-enrolled, codes back on,
//                                                              remembered devices forgotten
//   node scripts/grant-operator.js you@example.com --disable  turn the operator off (sessions end)
import { randomBytes } from 'node:crypto';
import { corePool, closePools } from '../lib/db.js';
import { hashPassword } from '../lib/auth/password.js';

const [email, arg] = process.argv.slice(2);
try {
  if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) throw new Error('usage: node scripts/grant-operator.js <email> ["Name" | --reset | --disable]');
  const e = email.toLowerCase();
  const db = corePool();
  if (arg === '--disable') {
    const r = await db.query('update core.operators set disabled_at = now() where email = $1 returning id', [e]);
    if (!r.rowCount) throw new Error(`no operator ${e}`);
    await db.query('delete from core.sessions where operator_id = $1', [r.rows[0].id]);
    await db.query(`insert into core.audit_log (operator_id, action, target) values ($1, 'operator.disabled', $2)`, [r.rows[0].id, e]);
    console.log(`${e} is disabled.`);
  } else {
    const password = randomBytes(18).toString('base64url');
    const hash = await hashPassword(password);
    const name = arg && arg !== '--reset' ? arg : '';
    const r = await db.query(
      `insert into core.operators (email, name, password_hash) values ($1, $2, $3)
       on conflict (email) do update set password_hash = excluded.password_hash, disabled_at = null,
         name = case when excluded.name <> '' then excluded.name else core.operators.name end,
         totp_secret_enc = null, totp_enrolled_at = null, totp_last_step = null, codes_off_at = null
       returning id, (xmax = 0) as created`, [e, name, hash]);
    await db.query('delete from core.sessions where operator_id = $1', [r.rows[0].id]);
    await db.query('delete from core.trusted_devices where operator_id = $1', [r.rows[0].id]);
    await db.query(`insert into core.audit_log (operator_id, action, target) values ($1, $2, $3)`,
      [r.rows[0].id, r.rows[0].created ? 'operator.created' : 'operator.reset', e]);
    console.log(`${r.rows[0].created ? 'Created' : 'Reset'} ${e}.`);
    console.log(`Password (shown once; keep it in your password manager): ${password}`);
    console.log('Sign in at the console, then scan the QR code with an authenticator app (1Password, Google Authenticator, Authy).');
  }
} catch (err) {
  console.error(/** @type {Error} */ (err).message);
  process.exitCode = 1;
} finally {
  await closePools();
}
