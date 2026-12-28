// @ts-check
// All mail leaves through the outbox (@simplexit/email). A route queues a message; it never calls the provider. A link that
// signs someone in is made as the email goes out, so it is never stored.
import { createMailer, createOutbox, enqueue, senderFor, suppressionFrom, verifySvix } from '@simplexit/email';
import { STATUS_WORDS } from '@simplexit/domains';
import { env, isProduction, urlOn } from './env.js';
import { platformQuery } from './db.js';
import { PLATFORM } from './platform.js';
import { TEMPLATES } from './email-templates.js';
import { consoleHost, hostOf, tenants } from './registry.js';
import { passwordLink } from './supabase-auth.js';

const isSuppressed = async (/** @type {string} */ email) => (await platformQuery('select reason from platform.email_suppressions where email = $1', [email])).rows[0]?.reason || null;
const send = createMailer({ config: () => ({ apiKey: env('resendKey') }), production: isProduction(), isSuppressed });

/** Only failures to set up are "not configured": a state of its own, never "failed". */
export const emailConfigured = () => !!(env('resendKey') && env('sendingDomain'));

/** One outbox row to a message, or why it shouldn't go. @param {any} row */
export async function build(row) {
  const d = row.data || {};
  const tenant = row.tenant_id ? tenants().byId(row.tenant_id) : null;
  if (row.tenant_id && !tenant) return { skip: 'the tenant is gone' };
  const host = tenant ? hostOf(tenant) : consoleHost();
  const place = tenant ? tenant.name : `the ${PLATFORM.name} console`;
  let data = { ...d, place };
  if (row.template === 'invite' || row.template === 'password_reset') {
    const link = await passwordLink(row.to_address);
    if (!link) return { skip: 'there is no login for this address' };
    const hasPassword = row.template === 'invite' && !!link.user.last_sign_in_at;
    data = { ...data, hasPassword, url: urlOn(host, hasPassword ? '/login' : `/set-password#${link.token}`) };
  } else if (row.template === 'domain_status') data = { ...data, words: STATUS_WORDS[/** @type {'active'} */ (d.status)], active: d.status === 'active', url: urlOn(host, '/admin/domains') };
  else if (row.template === 'support_request') data = { ...data, tenant: tenant ? tenant.name : '', url: urlOn(consoleHost(), '/requests') };
  // A support request is mail to us, about a tenant: from the platform, answered to the person who asked.
  const sender = senderFor({ platformName: PLATFORM.name, sendingDomain: env('sendingDomain'),
    tenant: tenant && row.template !== 'support_request' ? { name: String(tenant.name), replyTo: /** @type {any} */ (tenant).reply_to } : null });
  return { to: row.to_address, content: TEMPLATES[row.template](data), from: sender ? sender.from : null,
    replyTo: row.template === 'support_request' ? d.replyTo : sender && sender.replyTo, about: { template: row.template, tenant: row.tenant_id } };
}

export const outbox = createOutbox({ query: platformQuery, send, build });

/**
 * Queue one message and start a pass now rather than at the next tick.
 * @param {{ tenantId: string | null, to: string, template: keyof typeof TEMPLATES, data?: Record<string, unknown>, dedupeKey?: string }} m
 */
export async function queueEmail(m) {
  const id = await enqueue(platformQuery, { ...m, template: String(m.template) });
  setImmediate(() => outbox.tick());
  return id;
}

/** Resend's bounce and complaint webhook. @param {string} raw @param {any} headers @returns {Promise<number>} the status to answer */
export async function providerWebhook(raw, headers) {
  const secret = env('resendWebhook');
  if (!secret) return 503;
  if (!(await verifySvix({ secret, headers, body: raw }))) return 400;
  const s = suppressionFrom(JSON.parse(raw));
  if (s) await platformQuery('insert into platform.email_suppressions (email, reason) values ($1, $2) on conflict (email) do nothing', [s.email, s.reason]);
  return 200;
}
