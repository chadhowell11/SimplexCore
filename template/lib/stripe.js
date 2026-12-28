// @ts-check
// The only file that imports the Stripe SDK (@simplexit/stripe holds the rules: a kill switch, a pinned version, an
// idempotency key on every write, a ledger so an event is handled once). What is wired: the connection, the webhook, and
// a mirror of each tenant's subscription status. Which pricing model this platform uses (a plan catalog or a quote per
// tenant, PLATFORM-STANDARD §6) is a decision for docs/DECISIONS.md; its pages are built after that.
import Stripe from 'stripe';
import { createStripe, createWebhook, fromEnv, sqlLedger } from '@simplexit/stripe';
import { isProduction, stripeEnv, STRIPE_PREFIX } from './env.js';
import { platformQuery } from './db.js';
import { PLATFORM } from './platform.js';
import { report } from './observe.js';

export const stripe = createStripe({ Stripe, apiVersion: '2026-12-16.endive', appName: PLATFORM.name, production: isProduction(), config: () => fromEnv(stripeEnv(), STRIPE_PREFIX) });

/** Every Stripe call this platform makes. test/static/guards.test.js fails on one that isn't listed. */
export const STRIPE_CALLS = Object.freeze(['subscriptions.retrieve']);

const idOf = (/** @type {any} */ v) => (typeof v === 'string' ? v : v && v.id) || null;
/** The tenant named on the object, else the one with that customer. @param {string} mode @param {any} evt */
async function findTenant(mode, evt) {
  const o = evt.data.object, named = o.metadata && o.metadata.tenant_id;
  const r = /^[0-9a-f-]{36}$/i.test(String(named || ''))
    ? await platformQuery('select id from platform.tenants where id = $1', [named])
    : await platformQuery('select tenant_id as id from platform.tenant_billing where stripe_customer_id = $1 and mode = $2', [idOf(o.customer), mode]);
  return r.rows[0] ? { tenantId: r.rows[0].id } : null;
}
/** Events can arrive out of order, so the subscription is read again rather than believed from the event. @param {any} ctx */
async function mirrorSubscription({ tenant, mode, object }) {
  const s = await stripe.caller(mode).call('subscriptions.retrieve', [object.id]);
  await platformQuery(`insert into platform.tenant_billing (tenant_id, mode, stripe_customer_id, subscription_id, status) values ($1, $2, $3, $4, $5)
    on conflict (tenant_id) do update set mode = excluded.mode, stripe_customer_id = excluded.stripe_customer_id, subscription_id = excluded.subscription_id, status = excluded.status, updated_at = now()`,
  [tenant.tenantId, mode, idOf(s.customer), s.id, s.status]);
}
export const stripeWebhook = createWebhook({ stripe, ledger: sqlLedger(platformQuery), findTenant, report: (e, tags) => report(e, { area: 'stripe', ...tags }),
  handlers: { 'customer.subscription.created': mirrorSubscription, 'customer.subscription.updated': mirrorSubscription, 'customer.subscription.deleted': mirrorSubscription } });
