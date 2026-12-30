# Launching a new platform

`template/` is a small working platform: tenants kept apart in the database, sign-in and invites, a tenant admin, a console, email, tenants' own domains, a Stripe
connection, health, audit, error tracking and visit counts, on the Core Kit and the portfolio's standards. A new platform adds only its product.

## What the owner decides first
1. **Name**, and one lowercase word for its key (`petcare`). The key can't change later without real work.
2. **Domain**, bought and in an account you control.
3. **Its first real feature**, in a sentence or two.
4. **Whether it holds health information.** If so it isn't started from this template as it is: SimplexCore reads counts only, and its hosting and agreements come first.
5. *Can wait:* how it charges, a plan catalog or a quote per tenant (`PLATFORM-STANDARD.md` §6).

## What to prepare ahead of time
| | Ready already | Per platform, and when |
|---|---|---|
| **Meta** (Facebook, Instagram) | The company, SIMPLEXIT, LLC, is verified (28 Dec 2026), once for all platforms. SimplexCore does the connecting. | Its own Meta app, and its own review by Meta. The review needs a recording of a real post, so it comes after the posting screens work. Allow about a week for Meta's answer. |
| **Google, Presence Score** | SimplexCore's one Google key serves every platform. | Nothing at Google. One shared key, and the page here. |
| **Google reviews and posts** | SimplexCore's one Google Cloud project, approved 29 Dec 2026 (D55, `docs/GOOGLE-DESIGN.md`). | Nothing at Google. One shared key, `SXC_GBP_KEY_<PRODUCT>`, and the page here. |

So nothing at Meta or Google holds up a launch. The steps are sections 11 and 12 of the new platform's `docs/OWNER-STEPS.md`.

## What Claude does
```
node scripts/new-platform.mjs --key petcare --name "PetCare" --domain petcare.app --out ../petcare
```
It writes a folder and nothing else. Then `npm install`, `npm test`, `npm run test:db`, `npm run e2e`, and a push to the new private repository.

## What the owner does
`docs/OWNER-STEPS.md` in the new repository: GitHub, Supabase, Render, DNS, the first administrator, email, and SimplexCore. About two hours, plus waiting for DNS.

## Not in the template
Billing pages (they need decision 5), an authenticator code for the console, a support sign-in link, a privacy page, the Presence Score page, and
social posts (`docs/SOCIAL-STANDARD.md` is the plan for them). Each is listed in the new platform's `ARCHITECTURE.md` §6.

## Keeping it sound
`template/` uses `Exampleco`, `exampleco` and `EXC_` wherever a platform's own name goes; the generator swaps them. `npm test` checks the generator and that the first migration
still equals the packages' SQL. `npm run test:template`, in CI too, makes a sample platform and runs its own tests. A platform already made doesn't change when the template does:
it moves to a new package version by its own pull request.
