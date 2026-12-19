# @simplexit/email

Mail leaves through an outbox, never from a route (PLATFORM-STANDARD §7).

```js
import { createMailer, createOutbox, enqueue } from '@simplexit/email';
const mailer = createMailer({ config: () => ({ apiKey: env.key, from: env.from }), production: isProd,
  isSuppressed: (email) => suppressionReason(email) });
const outbox = createOutbox({ query, send: mailer.send, build: (row) => renderTemplate(row) });
outbox.start();                                // drains every 30 s; stop() on shutdown
await enqueue(query, { tenantId, template: 'order_confirmed', to: guestEmail, data: { orderId }, dedupeKey: `order:${orderId}` });
```

- The outbox row id is the provider's idempotency key. Rows are leased with `FOR UPDATE SKIP LOCKED`, so two drainers
  never send one row twice (tested with two drainers on a real Postgres).
- Retry after 1, 5, 15 and 60 minutes; the fifth failure is final; a row older than 24 hours is given up. Not configured
  or a refused key waits without spending attempts.
- Suppressed addresses are skipped. A marketing row without `List-Unsubscribe` headers and an unsubscribe link in the
  body is refused. `scrubOnFinish` clears named data fields once a row is done; `purge()` removes old finished rows.
- `verifySvix` checks a provider webhook's signature; `suppressionFrom` turns a bounce or complaint into a suppression.
- `sql/outbox.sql`: `platform.email_outbox` and `platform.email_suppressions`.
