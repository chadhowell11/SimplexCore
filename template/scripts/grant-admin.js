// @ts-check
// Make someone a platform administrator: node scripts/grant-admin.js you@example.com
// It makes their login if there isn't one and queues the email that lets them choose a password (or prints that email
// isn't set up yet). Safe to run twice. Run it in Render's Shell, where the settings already are.
import { closePool, platformQuery } from '../lib/db.js';
import { emailConfigured, outbox, queueEmail } from '../lib/email.js';
import { env, urlOn } from '../lib/env.js';
import { email } from '../lib/logic/validate.js';
import { consoleHost, tenants } from '../lib/registry.js';
import { ensureLogin, passwordLink } from '../lib/supabase-auth.js';

try {
  const address = email(process.argv[2]);
  const id = await ensureLogin(address);
  await platformQuery('insert into platform.platform_admins (user_id, email) values ($1, $2) on conflict (user_id) do update set email = excluded.email', [id, address]);
  console.log(`${address} is a platform administrator.`);
  if (emailConfigured()) {
    await tenants().load();
    await queueEmail({ tenantId: null, to: address, template: 'invite' });
    await outbox.tick();
    console.log(`An email is on its way to ${address}. If it doesn't arrive, run this again.`);
  } else {
    const link = await passwordLink(address);
    if (link) console.log(`Email isn't set up (${env('resendKey') ? 'no sending domain' : 'no Resend key'}). Open this link once to choose a password:\n${urlOn(consoleHost(), `/set-password#${link.token}`)}`);
  }
} catch (e) { console.error(/** @type {Error} */ (e).message); process.exitCode = 1; } finally { await closePool(); }
