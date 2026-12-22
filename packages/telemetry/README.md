# @simplexit/telemetry

Counts website visits, item interest, orders and admin use on the platform's own server, and sends SimplexCore only the
counts (`docs/TELEMETRY-DESIGN.md`, D27). No cookies, no visitor ids; no address leaves the platform. **No platform uses
it yet:** adopting it changes that platform, so it waits for the owner's go.

```js
import { createTelemetry } from '@simplexit/telemetry';
export const telemetry = createTelemetry({
  url, key, product: 'restful',                       // SimplexCore's address and SXC_TRAFFIC_KEY_RESTFUL's value; neither = off
  names: { pages: ['home', 'menu', 'dish'], taps: ['call_tap'], outcomes: ['order_placed', 'request_sent'],
    adminPages: NAV_PAGES.map((p) => p.page), adminActions: ['menu_saved'], roles: ['staff', 'manager', 'owner'] },
  itemAllowed: (tenantId, id) => publishedDish(tenantId, id),   // from memory or a cache: it runs on every item view
});
app.post('/e', telemetry.handler({ tenantOf: (req) => liveTenant(req), isStaff: (req) => !!req.staff }));

const t = { id: tenant.id, timeZone: tenant.timezone, hosts: tenant.hosts };
if (created) { telemetry.outcome(t, 'order_placed', { headers: req.headers }); telemetry.itemsOrdered(t, lines); }
telemetry.adminPage(t, session.role, page);           // on a signed-in route; the role is the session's
await telemetry.closeDay('2026-12-21', [{ tenant: tenant.id, totals: { order_placed: 14 }, items: [{ id, name, orderable: true }] }]);
const report = await telemetry.report(tenant.id, 28); // throws when it can't be read: say so, never show 0
process.on('SIGTERM', () => telemetry.stop());        // send what is left
```

On each public page, served from the platform's own domain (`browser.js`):

```html
<script src="/js/telemetry.js" type="module" data-page="menu"></script>
```

- `closeDay` runs nightly, after midnight where the tenant is, from the platform's own database, naming **every** tracked
  tenant, quiet ones too. It is how a quiet day is told from a broken tracker. Safe to repeat.
- Nothing here throws into a page or an order. If SimplexCore is down, counts wait 15 minutes, then are dropped and logged.
- A batch keeps its id until SimplexCore takes it, so a retry never counts twice.
- MorphSight (Next.js): call `telemetry.accept({ body, headers, address, tenant })` from a route handler and answer 204.
- The page must send its referrer within its own site (the browser's default does). With `Referrer-Policy: no-referrer`
  on public pages, every page opened would look like a new visit.
- `hosts` must list every domain of the tenant, or moving between two of them counts as a visit from another site.
- One rate limit per address per minute (120), in memory. The address is used for nothing else.
