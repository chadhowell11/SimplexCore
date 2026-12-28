# CLAUDE.md: standing instructions for Exampleco

Read `ARCHITECTURE.md` for how it works, `docs/DECISIONS.md` for why, `PLATFORM-STANDARD.md` and `docs/standards/` for the rules every SimplexIT platform shares (copies:
propose changes to the standards in the SimplexCore repository, never edit them here). Anything a person sees follows `docs/standards/UI-UX-STANDARD.md`.

## Rules (a test enforces each)
1. Tenant data goes through `req.db` or `tenantDb()`. `platformQuery` is for the files listed in `test/static/guards.test.js`; a feature never joins that list.
2. Every table in `public` has `tenant_id` and ends its migration with `select platform.protect(...)`.
3. Only `lib/env.js` reads `EXC_*`; only `lib/db.js` builds a database client; only `lib/stripe.js` imports Stripe.
4. Migrations are numbered and append-only. After adding one: `node scripts/migrate.js --checksums`.
5. A feature switch is read with `featureOn` or `requireFeature` and is listed in `lib/features.js`. Off is 404, hides, and never deletes.
6. No `alert`, `confirm`, `prompt`, `innerHTML` or emoji. Colours are tokens.
7. A menu entry has a page, its own icon, one line of description and a guide article.
8. A new setting goes in `lib/env.js`, `render.yaml` and `docs/OWNER-STEPS.md` together.

## Failure is not absence
Couldn't read, nothing yet and not set up are three different states with different words. A failed save is 503 and says nothing was saved; no access is 403; not
signed in is 401. The page shows the server's own message.

## Money and time
Money is integer cents. `lib/logic/` never asks the clock: `now` is an input. How this platform charges is open (D2); don't invent a price.

## Working here
- `npm run dev` runs everything locally with two tenants. `npm test` needs nothing; `npm run test:db` needs `bash scripts/dev-db.sh`. `npm run e2e` drives a browser and is on demand.
- One change per pull request, merged once CI is green. "Shipped" means merged and deployed.
- Break a new check on purpose, watch it fail, then restore it. Look at anything a person sees at 1280 and 390 wide.
- Accounts, keys, DNS, money and production data are the owner's steps: write them in `docs/OWNER-STEPS.md`, exactly, and never do them.
