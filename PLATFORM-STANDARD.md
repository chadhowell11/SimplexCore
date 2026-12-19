# Platform Standard

Version 2, 15 Nov 2026 (version 1, 13 Nov 2026; version 2 lets a platform price by a plan catalog or by a per-tenant
quote, §5–§6). The recipe for starting a new multi-tenant platform, and the target the existing
platforms (Restful, TatamiWay, MorphSight, OwnHealth) are being brought toward.

- **Master copy:** `chadhowell11/Tatami` (it replaces `PLATFORM-PATTERNS.md` there). Edit the master first, then
  copy the file unchanged into every other repo. *(Default, not yet confirmed.)*
- **How to read it:** each rule is followed by "Copy from", the repo and file that already does it best.
- Lines marked *(default, not yet confirmed)* were filled in from what the platforms already do; the owner has
  not ruled on them.
- Source: the audit at https://claude.ai/artifact/V8i2faC5taAwVQBZbWi7Z7.

## 1. Stack

- Node + Express, vanilla JS modules, no build step. Supabase for Postgres, auth and file storage. Resend for
  email. Render for hosting. GoDaddy for DNS, pointed straight at Render.
- One Supabase project for all tenants. Two schemas: `platform` (tenants, domains, admins, audit, billing) and
  `public` (tenant data).
- Pure logic lives in its own modules and takes `now` and the timezone as inputs. Money is integer cents plus a
  currency. Time is `timestamptz`.
- Copy from: Restful (`package.json`, `lib/logic/`).

## 2. Tenants and isolation

- A tenant and each of its domains are database rows (`platform.tenants`, `platform.tenant_domains`), created
  in the console. Onboarding a tenant never needs a code change or a deploy.
- The host name picks the tenant, in the first middleware. Everything after that reads `req.tenant`.
- The registry is cached in memory, refreshed every 60 seconds, and keeps the last good copy if a refresh
  fails. The app refuses to boot if it cannot be read.
- Isolation has three layers: `tenant_id` on every tenant table (not null, no default), row-level security with
  a restrictive fence, and a database client that adds the tenant to every query. A test counts every use of
  the unscoped client.
- Only one file builds database clients. Privileged writes happen after the server has authorized the request.
- Copy from: TatamiWay (`lib/registry.js`, `lib/supabase.js`, `test/supabase-boundary.test.mjs`); Restful
  (`lib/db.js`, the four policies plus guard and audit triggers).

## 3. Addresses and sign-in

| What | Address |
|---|---|
| Platform console | `console.<domain>`; `/platform` on the main domain redirects to it |
| Tenant's public site | `<slug>.<domain>`, or the tenant's own domain |
| Tenant admin | `/admin` on the tenant's host *(default, not yet confirmed)* |
| Sign-in | `/login` on every host *(default, not yet confirmed)* |

- `console`, `platform`, `www`, `admin` and `api` are reserved slugs.
- A platform admin can change a tenant's slug. The old `<slug>.<domain>` answers a 302 (path and query kept) to the
  tenant's primary address for 90 days and is held from every other tenant until then, unless removed early; tenants
  whose slug is named in code, and showcase tenants, can't change it. *(Restful: D238; TatamiWay's brief.)*
- Platform admins are rows in `platform.platform_admins`, never an env list. A failed read of that table
  answers 503, never "not an admin". The first admin is granted by a committed script.
- Tenant roles are owner, manager, staff, in a memberships table. Platform admin is a separate axis and grants
  nothing inside a tenant. *(Role names are a default, not yet confirmed.)*
- Support access is a one-time, audited sign-in link for a tenant's staff member, issued from the console.
- Copy from: MorphSight (`app/lib/tenancy/resolve.ts`, `app/lib/auth/platformAdmin.ts`); TatamiWay
  (`lib/platform-api.js`, the sign-in link).

## 4. Domains

- **Subdomains use one wildcard.** One base-domain env var, one `*` CNAME at GoDaddy, one `*.<domain>` custom
  domain on Render, one wildcard redirect URL in Supabase. A new tenant on a subdomain needs nothing outside
  the app.
- **Custom domains are self-serve.** The tenant adds the domain in their own settings and is shown the DNS
  records to create. The console can add one too.
- The app adds the domain to Render through Render's API (`RENDER_API_KEY`, `RENDER_SERVICE_ID`), with a manual
  fallback when the key is absent.
- Ownership is proven by a TXT record and an HTTPS probe of the app's own endpoint on the new host.
- States are pending DNS, pending TLS, active, degraded and failed. Pending is never shown as failed. A
  verified domain is not un-verified by one bad check. A scheduled job re-checks pending and active domains.
- Every non-primary host redirects to the tenant's primary host. Platform subdomains are `noindex`.
- Still manual: a Supabase redirect URL per custom domain.
- Copy from: MorphSight (`app/lib/domains/` — `provider.ts`, `state.ts`, `service.ts`, `hostname.ts`).

## 5. Plans and feature switches

- Every capability is an entry in one feature registry: key, label, group, what it requires, its stage (beta or
  generally available), and, under the plan catalog (§6.1), the lowest plan tier that includes it.
- **Under the plan catalog,** a feature is on when the tenant's plan is at or above that tier and its requirements
  are on. **Under the per-tenant quote (§6.2),** billing never touches the switches: one subscription includes
  everything, a platform admin sets each tenant's switches in the console, and the quote records which features were
  quoted. Either way a platform admin can force a feature on or off per tenant.
- Code reads switches only through `featureOn` / `effectiveFeatures`. A test fails on a name that is not in the
  registry.
- An off feature answers 404, and is hidden in the nav, the API and the page route alike. Off hides and never
  deletes.
- Switches change only in the console, and every change is audited with before and after.
- Copy from: MorphSight (`app/lib/billing/entitlements.ts`, tiers); Restful (`lib/enums.js`, `middleware/features.js`,
  rollout and dependency checks).

## 6. Payments

Every platform that charges its tenants picks **one** pricing model and records it in its DECISIONS: a **plan
catalog** (§6.1) or a **per-tenant quote** (§6.2). Both use the same Stripe rules (§6.3). Tenants charging their own
customers is a separate thing (§6.4).

### 6.1 Plan catalog (self-serve tiers)

For a product sold the same way to every tenant, at list prices, with tenants choosing and changing their own plan.

- **The platform holds plans, prices and promos. Stripe is told what to charge.**
- Plans and prices live in platform tables and are edited in the console. Saving a price makes the server create
  the Stripe Price and store its id. Nobody opens the Stripe dashboard to change a price.
- Every price shown to a customer is read from those tables. No page carries its own copy.
- On a price change, current subscribers keep their old price.
- Tenants subscribe through hosted Checkout in subscription mode and manage it in the Customer Portal.
- Promos live in the platform and are mirrored to a Stripe coupon at checkout. Stripe's own promo-code box stays off.
- Features follow the plan's tier (§5).
- Copy from: MorphSight (`app/lib/billing/`, `app/app/api/webhooks/stripe/route.ts`).

### 6.2 Per-tenant quote (sales-led, priced in the console)

For a product sold through a conversation, where each tenant's price, setup work and discount are agreed with them.
No catalog, no tiers, no self-serve checkout.

- **The quote.** A platform admin sets each tenant's price in the console:
  - the recurring amount, monthly or yearly;
  - a one-time setup fee with its note and days to pay;
  - a discount (percent or amount, for N months or forever, never "once");
  - the features quoted and notes.
  - The quote is editable only until the subscription starts. Free is "complimentary" (no Stripe at all, with a
    reason) or a 100% discount, never a $0 price.
- **One row per tenant** (`tenant_billing`) holds:
  - the quote, a scheduled price change and the discount;
  - the terms accepted;
  - the Stripe ids, status, trial and period ends, payment-method summary and past-due date, mirrored from Stripe.
  - Mirrors beside it: the invoices (`tenant_invoices`), the per-mode Stripe setup ids (`billing_settings`), and the
    billing history.
  - Billing history goes in its own table when the audit log is readable by tenant staff: billing is the owner's.
- **Stripe objects, all made by code:**
  - one Product and one Customer Portal configuration per mode;
  - per tenant: one Customer per mode, its own recurring Price (a new one on any change, the old one archived), its
    own Coupon per discount, and one Subscription with one item.
- **Start** (console):
  - the Customer, the Price, then the Subscription;
  - a trial (default 30 days, no card needed) that **pauses** if it ends with no payment method;
  - `payment_behavior: allow_incomplete`;
  - card and US bank account;
  - the setup fee as its own invoice at once (once per tenant per mode);
  - the tenant's owners emailed "your plan is ready".
  - The confirm says the amount, the trial, the setup invoice, and test or live ("real money").
- **Mode is per tenant,** test or live, chosen at Start. Moving to the other mode never reuses that mode's customer,
  price, coupon, subscription or setup invoice.
- **Scheduled price change.** A price change is scheduled from a date (the next renewal by default; an increase with
  less notice than the terms promise needs a confirm). The daily job applies it on the tenant's local date: a new
  Price, the item moved with no proration, the old Price archived. Current subscribers keep their price until then.
- **The discount** goes on at Start with no trial, or when the trial converts (`trial_will_end`, the daily job as a
  backstop), so its months are paid months. Each change is a new coupon.
- **One-off charges** are their own invoice (created excluding pending items, the item added to it, then sent or
  charged now).
- **The console** has:
  - a Subscription tab per tenant: quote, Start, price change, discount, one-off charge, cancel (period end or now)
    and undo, invoice retry, mark paid outside Stripe, refund, and history in words;
  - a Billing page: MRR from live mode only, counts, and an attention list (disputes, past due, consider pausing,
    paused, trials ending with no payment method, unpaid one-offs, cancelled but live, price changes soon).
- **The tenant's page** ("Your plan", owners only, 404 to anyone else):
  - price, discount, next charge, payment method, setup fee with **Pay invoice**, and invoices;
  - versioned terms to accept before adding a payment method;
  - **Add payment method** opens hosted Checkout in setup mode (card or bank; the Portal can't add a bank account);
  - **Manage billing** opens the Customer Portal (invoices and payment method; no cancel, no plan change);
  - "To change your plan or cancel, contact us".
  - An owners-only banner when past due a week, paused, or a trial ends within 3 days with no payment method.
- **Archiving a tenant cancels its subscription at Stripe first.** Invoice rows are kept.
- Copy from: Restful (`lib/billing.js`, `lib/billing-store.js`, `lib/billing-webhooks.js`, `lib/logic/billing.js`,
  migration 0057, `docs/billing/BRIEF-restful-billing.md`, DEPLOY §19); TatamiWay (`lib/platform-billing.js`, the
  first version of this pattern).

### 6.3 Both models: the Stripe rules

- **Only one file talks to Stripe** and reads its keys; a guard fails on an import or a key name anywhere else. Test
  (sandbox) and live keys are separate, one set per mode, each mode with its own webhook endpoint and signing secret.
  The API version is pinned.
- **The safety pieces, always:**
  1. A database webhook ledger that claims each event id before handling it, skips repeats, and releases its claim
     when a handler fails, so Stripe retries.
  2. An idempotency key on every Stripe write, refused by the wrapper without one. Keys **never come from the clock**:
     a person's action carries the form's per-submission key, a webhook's carries the event id, a scheduled job's
     carries the date and the row's values. Stripe replays a key's stored answer, errors included, so a retry of a
     declined payment needs a fresh key and the current default payment method.
  3. A `STRIPE_ENABLED` kill switch checked on every call. While off, no call leaves, the pages say billing is
     switched off, scheduled jobs skip, and the webhook records events and answers 200 (no retry storm).
  4. A test that lists every Stripe write, money-moving ones apart, and fails on a new or unreadable one.
- **Webhooks:**
  - They route by metadata (the tenant id on every object), else by customer id.
  - A missing signing secret answers 5xx so Stripe retries until it's set; a bad signature is 400.
  - An event for no known tenant is recorded and answered 200.
  - The handlers are safe to run twice.
  - A daily re-read of every subscription catches a missed webhook. Scheduled billing tasks run once per tenant per
    day through a ledger, not an in-memory marker.
- **Stripe does the collecting:** Smart Retries (ending with the subscription left past due), receipts, invoice emails,
  failed-payment, trial-ending and expiring-card emails. The platform sends only its own notices through its outbox.
- **Never automatic:** suspending a tenant's public site, or pausing or cancelling it, for not paying. That is a
  person's decision.
- Answer **503, not 502,** when Stripe refuses or is down (Render's edge can replace a 502). Money is integer cents.
- Copy from: Restful (`lib/stripe.js`, `test/static/stripe-calls.test.js`, `test/helpers/fake-stripe.js`);
  TatamiWay (`lib/stripe.js`); OwnHealth (`tests/stripe-rail-scope.test.js`, the lab rail in ARCHITECTURE.md §147).

### 6.4 Tenants charging their own customers

When tenants bill their own members or guests (memberships, class packs), that is separate from the platform's
billing:
- Use Stripe Connect with direct charges. Each tenant has its own connected account and is the merchant of record.
- It gets its own webhook endpoint on connected-account events, its own ledger rows, and its own money-call list.
- Copy from: TatamiWay (`lib/stripe.js` `connected()`, `lib/billing.js`, `lib/billing-webhooks.js`, payments spec).

## 7. Email

- All mail leaves through an outbox table, drained on a timer, with retry and backoff. The outbox row id is the
  provider's idempotency key. No route calls the provider.
- One platform sending domain (`send.<domain>`) by default. Tenant mail carries the tenant's name and reply-to.
  A tenant's own sending domain is optional.
- A suppression list is fed by the provider's bounce and complaint webhook. "Not configured" is its own state,
  never "failed".
- Templates are code, one per event, and a test requires one for every event.
- Copy from: Restful (`lib/outbox.js`, `lib/email.js`, `lib/email-templates/`).

## 8. Operations

- **Migrations** are numbered SQL files that run at boot under a lock, one transaction each. An applied file is
  never edited; a checksum test enforces it. A failed migration stops the boot so the old deploy stays live.
- **Health check** `/healthz` does a database read and a write and checks the registry is loaded. Render's
  health check points at it.
- **Errors:** a failed save answers 503 and says nothing was saved. No membership is 403. An off feature is
  404. A failed read never looks like "nothing there". Server errors carry a request id.
- **Audit log:** database triggers on tenant tables plus explicit entries for console actions. An audit failure
  never fails the action it records.
- **Error tracking** is on from day one. *(Provider is a default, not yet confirmed: TatamiWay's
  `lib/observe.js` with Sentry.)*
- **Security headers:** HSTS, nosniff, frame denial and an enforcing CSP.
- **Secrets** are read in one boundary file per service, set in Render, and never in the repo. Env vars share
  one short prefix named after the platform. *(Prefix rule is a default, not yet confirmed.)*
- **Backups:** Supabase backups are confirmed and one restore drill is written down, with its date.
- `render.yaml` is kept and matches production.
- Copy from: Restful (`scripts/migrate.js`, `routes/public.js` health check, `lib/errors.js`); OwnHealth
  (`HIPAA_CONTINGENCY_DR_PLAN.md` for the backup record).

## 9. Admin design

- **Navigation:** one registry lists every admin page (group, label, icon, one-line description, feature and
  role). The sidebar, the page header and the help link are all built from it. A page calls one init function
  and never builds its own heading. The console has its own registry.
- **Page header:** title, one-line description and the page's actions, from that registry.
- **Tabs:** one shared tabs helper, two levels at most (page tabs, then sub-tabs). The open tab is in the URL.
- **Dialogs:** one shared dialog helper. Native `alert`, `confirm` and `prompt` are banned by a test.
- **Buttons:** any button that does work shows the click landed before the work starts, with a label that says
  what is happening, and is released in `finally`. One shared helper.
- **Requests:** one fetch wrapper that refreshes the sign-in token and throws the server's own message. It
  never returns null on failure.
- **Icons:** line icons on a 24 px grid, stroke 1.7, in `currentColor`, from one icons file. No emoji.
- **Theme:** dark by default, light optional, the choice remembered. Every colour is a token.
- **Tenant brand:** shared pages contain no tenant names or colours. Brand comes from `window.__BRAND__` and a
  per-tenant tokens file, checked by a test.
- **Responsive:** the sidebar becomes a drawer below 900 px. Every page is checked at 1280 and 390 wide. Touch
  targets are at least 44 px. *(Numbers are a default, not yet confirmed.)*
- **User guide:** every admin page has a guide article, opened from the page header, and a test fails a page
  without one. Articles are tenant-neutral markdown. A "what's new" page gets a line with each release.
- Copy from: Restful (`admin/js/nav.js`, `shell.js`, `tabs.js`, `dialog.js`, `withBtn.js`, `apiFetch.js`,
  `icons.js`, `help.js`, `docs/guide/`); TatamiWay (`DESIGN-SYSTEM.md`, `shared/assets/js/ui-busy.js`).

## 10. Process

- **Shipping:** every change is a pull request. It merges without asking once CI is green, and Render deploys
  only after checks pass. "Shipped" means merged to main and deployed.
- **CI:** unit and static tests on every push, database tests when code changed. Browser tests run on demand.
- **Decisions** go in a numbered, append-only `DECISIONS.md`; corrections are marked in place.
  `ARCHITECTURE.md` describes the current state and is kept current.
- **Rules are tests.** A convention that matters has a test that fails the build, with a check that the test
  can fail.
- **Browser testing:** `e2e/USER-TESTING.md` plus the shared `user-testing` skill, a journey per role.
- **Repo files:** `CLAUDE.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `PLATFORM-STANDARD.md`, `render.yaml`.
- Copy from: Restful (`CLAUDE.md`, `docs/DECISIONS.md`, `.github/workflows/ci.yml`, `test/static/`).

## 11. Kickoff checklist for a new platform

- [ ] Create the repo with the files in section 10 and copy this file in.
- [ ] Supabase project, `platform` and `public` schemas, boot-time migration runner.
- [ ] Host resolver, tenant registry, scoped database client, isolation tests.
- [ ] Wildcard: base-domain env var, GoDaddy `*` CNAME, Render `*.<domain>`, Supabase wildcard redirect.
- [ ] Console at `console.<domain>`, `platform_admins` table, grant script, create-tenant form.
- [ ] Tenant admin shell: nav registry, page header, tabs, dialogs, button helper, fetch wrapper, theme.
- [ ] Feature registry (with plan tiers under the catalog model).
- [ ] Email outbox and the platform sending domain.
- [ ] Health check, error format, audit log, error tracking, security headers.
- [ ] Custom domains with the Render API keys set.
- [ ] Billing: choose the plan catalog (§6.1) or the per-tenant quote (§6.2); hosted Checkout and Portal; the Stripe
  rules and safety pieces (§6.3).
- [ ] Guide article per page; `e2e/USER-TESTING.md`.
- [ ] CI workflow, Render deploy on checks pass, backups confirmed and one restore drill recorded.

## 12. Exceptions for the existing platforms

- **OwnHealth** is single-domain: sections 3 (console) and 4 do not apply. Its existing Stripe products stay.
- **MorphSight** stays on Next.js and TypeScript.
- Existing env var prefixes (`TS_*`, `SYR_*`) are not renamed.
- The large `server.js` files in OwnHealth and TatamiWay are not broken up.
- TatamiWay's Stripe Connect design for dojo member billing stays (§6.4).
- **Restful and TatamiWay price by the per-tenant quote (§6.2);** neither has a plan catalog or tier-based features.
