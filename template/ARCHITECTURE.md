# Exampleco: how it works

One Node 22 server (Express 5, ES modules, no build step), one Postgres on Supabase, Supabase for sign-in, Resend for email, Render for hosting. What is
shared with the other SimplexIT platforms comes from the `@simplexit/*` Core Kit packages.

## 1. Which tenant
`lib/registry.js` holds every tenant and domain in memory and refreshes after a change. The host decides (`@simplexit/tenancy`):

| Host | What it is |
|---|---|
| `exampleco.example` | The platform's own page |
| `console.exampleco.example` | The console, for platform administrators |
| `<short name>.exampleco.example` | A tenant's site; its admin is at `/admin` |
| A tenant's own domain | The same site. Other addresses lead to the main one. |

## 2. How tenants are kept apart
Tenant tables live in `public`, the platform's own in `platform`. A signed-in request gets `req.db` (`tenantDb` in `lib/db.js`). Each statement runs in a
transaction as the database role `exampleco_app`, with the tenant and the member's role set for that transaction only. `platform.protect()` puts these on a table:

- a restrictive rule that a row's tenant must be the current one, whatever any other rule says;
- who may add, change and delete, by role, and which rows a visitor may read;
- the audit trigger.

So SQL that forgets the tenant returns only this tenant's rows. `platformQuery` skips all of this, and a test lists the files that may use it.

## 3. Sign-in
The browser posts to `/api/auth/*`; only `lib/supabase-auth.js` talks to Supabase. The session is two HttpOnly cookies on that one host. Links for choosing a password
work once, are made as the email goes out, are never stored, and carry the token after the `#`, where servers and logs don't see it.

Roles in a tenant are staff, manager and owner (`public.memberships`); there is always an owner. Platform administrators are rows in
`platform.platform_admins` and have no access inside a tenant.

## 4. Pages
Signed-in pages are an empty frame plus one script each, named by the menu lists in `web/assets/js/nav.js` and `console-nav.js`. Public pages are drawn on the server
in `routes/pages.js`. The look is the kit's `admin-ui`; a tenant's colour comes from `/brand.css`.
Its home-screen icon is the first letter of its name on that colour (`lib/home-icon.js`); the platform's own colour is in `lib/platform.js`.

## 5. Everything else
| What | Where |
|---|---|
| Settings | `lib/env.js`, the only reader; the list is also `render.yaml` |
| Feature switches | `lib/features.js`; off hides and never deletes |
| Email | `lib/email.js`: queued in `platform.email_outbox`, sent by a timer; templates in `lib/email-templates.js` |
| Tenants' own domains | `lib/domains.js`: waiting for DNS, waiting for a certificate, connected, having trouble, failed |
| Stripe | `lib/stripe.js`: the connection, a signed webhook handled once, and each tenant's subscription status |
| Audit | `platform.audit_log`: a trigger on every tenant table, and `lib/audit.js` for console changes |
| Errors | `lib/observe.js` to Sentry: no request body, name or address |
| Visit counts | `lib/telemetry.js` to SimplexCore, off until its key is set |
| Timers | `lib/jobs.js` |
| Migrations | `scripts/migrate.js`, at every start; a failed one keeps the previous version live |

## 6. Not built yet
- Billing pages (D2).
- An authenticator code for the console. Its password is the only lock, so use a long one.
- A one-time link for support staff to enter a tenant's admin.
- A privacy page and terms.
- Social posts to Facebook and Instagram, and the Presence Score page (`docs/SIMPLEXCORE.md`).
- The sign-in limit is kept in memory, so it is per server. Running more than one server needs it in the database.
