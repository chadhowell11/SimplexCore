# Launching a new platform

`template/` is a small working platform: tenants kept apart in the database, sign-in and invites, a tenant admin, a console, email, tenants' own domains, a Stripe
connection, health, audit, error tracking and visit counts, on the Core Kit and the portfolio's standards. A new platform adds only its product.

## What the owner decides first
1. **Name**, and one lowercase word for its key (`petcare`). The key can't change later without real work.
2. **Domain**, bought and in an account you control.
3. **Its first real feature**, in a sentence or two.
4. **Whether it holds health information.** If so it isn't started from this template as it is: SimplexCore reads counts only, and its hosting and agreements come first.
5. *Can wait:* how it charges, a plan catalog or a quote per tenant (`PLATFORM-STANDARD.md` §6).

## What Claude does
```
node scripts/new-platform.mjs --key petcare --name "PetCare" --domain petcare.app --out ../petcare
```
It writes a folder and nothing else. Then `npm install`, `npm test`, `npm run test:db`, `npm run e2e`, and a push to the new private repository.

## What the owner does
`docs/OWNER-STEPS.md` in the new repository: GitHub, Supabase, Render, DNS, the first administrator, email, and SimplexCore. About two hours, plus waiting for DNS.

## Not in the template
Billing pages (they need decision 5), an authenticator code for the console, a support sign-in link, a privacy page, and social marketing (`docs/SOCIAL-STANDARD.md` is the plan
for it). Each is listed in the new platform's `ARCHITECTURE.md` §6.

## Keeping it sound
`template/` uses `Exampleco`, `exampleco` and `EXC_` wherever a platform's own name goes; the generator swaps them. `npm test` checks the generator and that the first migration
still equals the packages' SQL. `npm run test:template`, in CI too, makes a sample platform and runs its own tests. A platform already made doesn't change when the template does:
it moves to a new package version by its own pull request.
