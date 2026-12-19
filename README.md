# @simplexit/tenancy

Which tenant a request belongs to (PLATFORM-STANDARD §2–§4). Tenants, domains and old-slug redirects are rows the
platform loads with its own client; this package turns them into a registry and resolves hosts.

```js
import { createRegistry, tenantMiddleware, isSchemaCacheMiss } from '@simplexit/tenancy';
const registry = createRegistry({
  base: 'restful.menu', platformHosts: ['restful.menu', 'www.restful.menu'],
  loadRows: () => loadTenancyRows(),          // the platform's lib/db.js reads platform.tenants, tenant_domains, slug_redirects
  retryable: isSchemaCacheMiss, refreshMs: 60_000,
});
await registry.start();                        // refuses to boot without a first good copy
app.use(tenantMiddleware({ registry, attach: (t) => makeTenantContext(t), unknown: 'next' }));
```

- `resolveHost` answers `tenant` (via `host`, `instant` or `local`), `old_slug`, `console`, `platform` or `unknown`.
- `redirectFor`: an old slug answers 302 (the slug can be reused); an instant address answers 301 to the tenant's own
  verified primary; an alias answers 301 to the canonical host. GET and HEAD only; `/healthz`, `/api` and
  `/.well-known` never move.
- A host claimed by two tenants, a domain for no tenant or a duplicate slug refuses the whole copy; the last good copy
  stays. `RESERVED_SLUGS` is the union of all three platforms' lists.

Drift and what was chosen: see [the kit README](../README.md#where-the-platforms-drift-and-what-the-kit-does).
