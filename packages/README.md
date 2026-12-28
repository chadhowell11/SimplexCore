# Core Kit: `@simplexit/*` packages

The shared pieces the platforms copy from each other today, written once (plan Layer 2, decision D17). Each package was
derived from how Restful, TatamiWay and MorphSight do the job now, following `PLATFORM-STANDARD.md` and
`docs/UI-UX-STANDARD.md`. Where the three disagree, the package picks one behaviour and the table below says which.

Adopting one is a change to a platform with live users, so it waits for the owner's go-ahead, one platform and one
package at a time (`docs/OWNER-STEPS.md` §6). OwnHealth is out of scope.

## Who uses what (28 Dec 2026)

| Package | Restful | TatamiWay | MorphSight |
|---|---|---|---|
| `telemetry` | in use (its D380) | in use (since 26 Dec) | in use (since 28 Dec) |
| `ops` (the health check only) | in use (since 28 Dec, its D412) | in use (since 28 Dec) | in use (since 28 Dec) |
| `stripe` | keep its own | keep its own | **built, waiting on a sandbox run** (28 Dec, a draft): one boundary file, a key on every write |
| `domains` | in use (since 28 Dec, its D414): the signed proof only; its own Render provider stays | keep its own (it already checks which dojo answered) | keep its own (the package was made from it) |
| `tenancy`, `features`, `email`, `audit`, `guards`, `admin-ui` | keep its own | keep its own | keep its own |

"Keep its own" is a recommendation (D48): that code works, has its own tests, and swapping it puts live users at risk for
no change they would notice. Take the package when that code needs a real change anyway. A new platform starts on all of them.

| Package | What it does | Replaces today |
|---|---|---|
| [`tenancy`](tenancy/README.md) | host and slug to tenant, reserved slugs, redirects, the registry with its last good copy, middleware | Restful `lib/tenants.js` + `middleware/tenant.js`; TatamiWay `lib/registry.js` + `middleware/tenant.js`; MorphSight `lib/tenancy/*` |
| [`features`](features/README.md) | switches with requirements and kinds; per-tenant quote or plan tier | Restful `lib/logic/features.js`; TatamiWay `lib/features.js`; MorphSight `lib/billing/entitlements.ts` |
| [`stripe`](stripe/README.md) | the one Stripe wrapper (kill switch, pinned version, idempotency keys) and the webhook ledger | Restful `lib/stripe.js` + `lib/billing-webhooks.js`; TatamiWay `lib/stripe.js`; MorphSight `api/webhooks/stripe` |
| [`email`](email/README.md) | transport, outbox drainer (lease, retry, give up), suppression list, webhook signature | Restful `lib/email.js` + `lib/outbox.js`; TatamiWay `lib/outbox.js`; MorphSight `lib/email/outbox.ts` |
| [`domains`](domains/README.md) | a tenant's own domain: DNS steps, TXT ownership, HTTPS proof, states, Render provider | MorphSight `lib/domains/*` (the model), Restful `lib/hosting.js`; TatamiWay's domain checks |
| [`ops`](ops/README.md) | `/healthz` with timeouts and a short cache, honest errors with request ids, security headers | Restful `routes/public.js` + `lib/errors.js`; TatamiWay `lib/health.js`; MorphSight `lib/health.ts` |
| [`audit`](audit/README.md) | `{from, to}` diffs, the row trigger, a writer that never fails the change it records | Restful `platform.audit()`; TatamiWay `platform-store.audit`; MorphSight console audit |
| [`guards`](guards/README.md) | the static rules (dialogs, innerHTML, emoji, env and import boundaries) as data with positive controls | each repo's own `test/static/*` copies |
| [`telemetry`](telemetry/README.md) | counting visits, item views, orders and admin use on the platform's server, and sending only the counts (D27) | nothing: no platform counts visits today |
| [`admin-ui`](admin-ui/README.md) | the admin shell: nav registry, page header, tabs, dialogs, busy buttons, icons, phone drawer, tokens | Restful `admin/js/*`; TatamiWay `shared/assets/js/*`; MorphSight console components |

## How every package is built

- **Plain ES modules, no build step, no dependencies.** Checked with `// @ts-check` and JSDoc types, so MorphSight's
  TypeScript needs no build. Each server package ships an `index.d.ts` generated from that JSDoc (`node scripts/package-types.mjs`,
  D48), and `npm test` fails when one is out of date. Node built-ins only (`node:crypto`, `node:dns/promises`).
- **Never reads the environment.** The platform's own boundary file (`lib/db.js`, `lib/stripe.js`, `lib/email.js`…)
  reads its `TS_*` / `TATAMI_*` / MorphSight variables and passes config in, so each platform's own env guard still holds.
- **Never builds a database client.** A package takes `query(sql, params)` or a loader from the platform. SDKs are
  passed in too (the Stripe class), so the platform pins its own SDK version.
- **Failure is not absence.** A read that fails says so; "not configured" is its own state; a datastore failure is 503.
- **SQL ships beside the code** (`sql/*.sql`), idempotent. A platform copies it into its next numbered migration; it is
  never run from here.
- `test/static/core-kit.test.js` enforces all of the above, each with a positive control.

## Using one from each stack

| Platform | Stack | How it imports |
|---|---|---|
| Restful | Node 22, Express 5, ESM | `import { createRegistry } from '@simplexit/tenancy'` directly. |
| TatamiWay | Node 20+, Express 4, CommonJS | `require('@simplexit/tenancy')` works on Node 20.19+ / 22.12+ (`require(esm)`, no flag). Check Render's Node version first (owner step). |
| MorphSight | Next.js 16, TypeScript | Import directly, from a version with type files: 0.1.1 or later (`telemetry` 0.1.2, D48). Earlier ones fail its type check (TS7016). |

## Getting a package (git tags, D18)

Each package is released as its own git tag, `<package>-v<version>`, whose root is that package's folder. A platform
pins the exact version in its `package.json`:

```json
"dependencies": {
  "@simplexit/tenancy": "github:chadhowell11/SimplexCore#tenancy-v0.1.0",
  "@simplexit/ops": "github:chadhowell11/SimplexCore#ops-v0.1.0"
}
```

Upgrading is changing the tag. Releasing: raise `version` in the package's `package.json` in the same pull request as
the change (CI fails a changed package whose version already has a tag), and after the merge the **Release Core Kit
packages** workflow tags it (`scripts/package-tags.sh`). A tag is never moved or deleted, so a platform's install never
changes under it. No token is needed while this repository is public.

## Where the platforms drift, and what the kit does

| Area | Restful | TatamiWay | MorphSight | Kit |
|---|---|---|---|---|
| Platform standard | v2 (15 Nov) | v1 (named master) | v1 | follows v2 |
| Reserved slugs | 8 | 19 | 52 | the union (53), one list |
| Host normalising | strips IPv6 brackets | keeps a trailing dot | first comma value, keeps brackets | first comma value, no port, no trailing dot, no brackets |
| Unknown host | landing page | 404 | 404 | the platform chooses (`unknown: 'next' \| 'not_found'`) |
| Domains that route | verified only | also unverified | active and degraded | verified only; degraded keeps routing |
| Unknown stored switch | dropped | kept | n/a | kept (off hides, never deletes) |
| Switch problems | all reported | first one only | n/a | all reported |
| Switch model | per-tenant quote | quote plus kinds | plan tier + on/off override | both, one engine |
| Stripe kill switch unset | on | on | **off** (`STRIPE_ENABLED === 'true'`) | the platform says which (`unsetMeans`) |
| Stripe idempotency keys | every write | every write | about two call sites | every write, refused without one |
| Stripe API version | pinned | SDK default with a fallback | SDK default | must be pinned |
| Health body | `{ok, db, write, registry}`, no timeout | `{ok, checks}`, timeout, 5 s cache | `{ok, ts, db}`, write probe only | `{ok, ts, checks}`, timeout, 5 s cache |
| Domain proof | `/healthz` has the right keys (any Restful deploy passes, a staging copy included) | tenant-config slug matches | TXT + HMAC proof | TXT + HMAC proof |
| Audit row id | uuid, insert/update/delete | text | named actions | text, both kinds |
| Outbox body | rendered at send time | stored, scrubbed, 30-day purge | stored | the platform's `build()`; scrub and purge built in |
| Busy button | `withBtn(btn, fn, label)` | `withBtn(btn, fn)` spinner | own | `withBtn(btn, label, fn)`, label kept, double click ignored |

Findings worth the owner's attention, none changed here: Restful's domain check accepts any server that answers like
Restful (MorphSight's proof would close that); MorphSight's Stripe writes mostly lack idempotency keys and its kill
switch reads "unset" as off; TatamiWay's Stripe API version follows the installed SDK.

## Checking it

`npm test` runs every package's tests and the kit's static rules; `npm run test:db` applies each `sql/` file twice to a
real Postgres and drives the ledger, outbox, audit trigger and health table. `node scripts/probe-admin-ui.mjs` drives
the admin shell demo in Chromium at 1280 and 390 wide.
