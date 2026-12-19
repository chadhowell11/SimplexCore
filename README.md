# @simplexit/stripe

The one way a platform talks to Stripe (PLATFORM-STANDARD §6.3), and the webhook ledger.

```js
// the platform's lib/stripe.js, the only file that names its Stripe keys
import Stripe from 'stripe';
import { createStripe, createWebhook, sqlLedger, fromEnv, idempotencyKey } from '@simplexit/stripe';
export const stripe = createStripe({ Stripe, apiVersion: '2026-10-28.endive', appName: 'Restful',
  production: isProd, config: () => fromEnv(process.env, 'TS_', { unsetMeans: true }) });

await stripe.caller('live').call('checkout.sessions.create', [params], idempotencyKey('checkout', tenantId, planId, attemptId));

export const webhook = createWebhook({ stripe, ledger: sqlLedger(query), findTenant, handlers: {
  'customer.subscription.updated': async (evt, tenant) => { … },
} });
app.post('/webhooks/stripe/:mode', express.raw({ type: 'application/json' }), webhook.expressHandler);
```

- Kill switch and config are read on every call. Off: nothing leaves (`StripeUnavailable`, 503) and webhooks are
  recorded and answered 200. Not configured is 503, never "failed".
- A write without an idempotency key throws before the request leaves. `idempotencyKey` hashes stable parts and
  refuses an empty one; never use the clock.
- Webhooks: verified per mode, livemode checked, each event claimed in `platform.stripe_events` before it's handled,
  the claim released when a handler throws so Stripe retries. Unhandled types and unknown tenants are recorded, 200.
- `stripeCallsIn(source)` lists the SDK calls in a file, for a static test of which calls a platform makes.
- `billingEventOf(evt, tenantId)` is the PII-free event a control plane could read later (MRR in cents).
- `sql/stripe-events.sql` is the ledger table.
