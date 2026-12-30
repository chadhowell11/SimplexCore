# CLAUDE.md — standing instructions for SimplexCore

SimplexCore is the shared core for the SimplexIT platforms (Restful, TatamiWay, MorphSight, OwnHealth, and the ones
to come). Read `ARCHITECTURE.md` for how it works, `docs/DECISIONS.md` for why, `docs/ROADMAP.md` for what is next,
and `PLATFORM-STANDARD.md` (an unchanged copy of the portfolio master; never edit it here).
Social marketing on any platform follows `docs/SOCIAL-STANDARD.md` (D46).
Anything a person sees follows `docs/UI-UX-STANDARD.md` (the portfolio's UI/UX base, D13); read it before building a
page, and propose changes to it there first.

## The one rule that outranks the rest: SimplexCore watches, it does not touch
Every platform has live production users. Until the owner says otherwise for a named change:
- SimplexCore never writes to a platform's database, never calls a platform's write API, and no PR here changes a
  platform's repository.
- **A platform may also send counts here [Added by D27, 2026-12-22].** The one door is `/collect/v1/*`, with that platform's own
  key: daily counts and a finished day's totals, never an event about one visit or person. SimplexCore still never writes to
  a platform. Only a `directory` platform can send; OwnHealth is refused even with a key set.
- **A platform may also ask for a Presence scan [Added by D38, 2026-12-25]:** `POST /feed/v1/presence/<product>/requests`, with
  its feed key: a business's name, town and website, never a person. The scan is a draft like any other.
- A platform is read in exactly two ways: its public health URL, and the `simplexcore.*` views that the owner
  installs with `setup/<platform>.sql` (role `simplexcore_reader`, SELECT only, read-only transactions, 15 s timeout).
- **[Amended by D42, 2026-12-25]** A tenant's own public home page is opened once a day for its logo (`lib/tenant-logos.js`), as any visitor
  would, on working addresses only **[Amended by D43, 2026-12-25:** or the address its platform gives it, `<slug>.<platform's domain>`; the
  platform's own home page is read too, so its icon is never taken for a tenant's**]**. Only the picture is kept. Never OwnHealth.
- **OwnHealth is counts only** ~~health-only~~ **[Amended by D21, 2026-12-21]**. It is a HIPAA platform: its setup
  script exposes one view of five counts (accounts, active in 1/7/30 days, new in 30 days) and nothing else. Never its
  tenants or teams, never a name, email or any other person's field, never the store (protocols, journals, check-ins),
  never lab orders or results, never a feed key or a Presence link. `products.data_scope = 'activity_only'` and
  `test/static/guards.test.js` (counts-only check on `setup/ownhealth.sql`) hold this.
- Anything in Render, Supabase, DNS, Stripe or a platform's database is the owner's step. Write it in
  `docs/OWNER-STEPS.md`; never do it.

## Invariants (a static test enforces each)
1. Only `lib/env.js` reads `process.env.SXC_*`. Only `lib/db.js` constructs a `pg` client.
2. A reader pool is used only through `readOnly()`; setup scripts grant `select` only.
3. No `alert` / `confirm` / `prompt` (use `console/js/dialog.js`); no `innerHTML` (use `h()` from `console/js/dom.js`);
   no inline script, style or event-handler attributes (the CSP forbids them anyway).
4. No emoji in the product. Icons are line icons in `console/js/icons.js`, `currentColor`, 24 px grid.
5. Every console page has an entry in `console/js/nav.js` and calls `initPage('<key>')`.
6. Migrations are numbered, idempotent and append-only; `migrations/.checksums` fails the build on an edited one.

## The Presence Score (D11, D12)
- Google is called only from `lib/presence.js`; the Anthropic SDK is imported only in `lib/ai.js`, and every call is
  reserved against its monthly budget first (static guards). A business's website is fetched only through
  `lib/site-fetch.js`.
- An industry's differences live in `lib/logic/presence/profiles.js` as data. Changing a profile's checks or weights
  bumps its `version`; changing the engine's rules bumps `RUBRIC_VERSION`. The restaurant profile must keep exact parity
  with Restful (`npm test`; `node scripts/presence-parity.mjs ../rest-platform` after Restful's rubric changes).
- A scan is a draft until an operator approves it. The feed serves only approved scans, only to a linked tenant, only
  with that platform's key; never a health-only platform. Google's details are dropped after 30 days.
- Social readings (D14) are drafts behind the same gate; the export file is never kept, nor a post's words beyond the
  three best posts. The restaurant profile's social words keep exact parity with Restful's `socialScore.js`.
- A baseline brought in from Restful (D37) keeps its own date, score and checks; it is never scored again here, and never
  overwritten.
- A scheduled rescan (D15, D37) is a draft unless the operator chose auto-approve for that company; a rescan without a score is
  never auto-approved. A failed rescan stays due. Keep `docs/OWNER-STEPS.md` the owner's one running checklist: every
  new key, setup step or check lands there in the same PR.

## Telemetry (D27; `docs/TELEMETRY-DESIGN.md`)
- Counts only. No table, log line or error may hold a visitor, an address, a web address or a staff member. A refused value
  is never repeated back. Item views and outcomes never carry a source or device.
- Visits stay beside the Presence Score, never in it: `lib/logic/presence/` knows nothing of telemetry (static guard).
- Admin use is by page, action and role, in the console only; never in a feed.
- Not measured, just started, gone quiet and a true zero are four states with four different words. Only closed days are
  reported, and a period with a missing day is never compared.
- Dishes show views and orders side by side, never a conversion rate.
- Turning it on for a platform changes that platform: it waits for the owner's go, and that platform's privacy page says so
  in the same release.

## Facebook and Instagram (D31; `docs/META-DESIGN.md`)
- Only `lib/meta.js` calls Meta. Tokens are stored sealed and never leave SimplexCore, not to a platform, a page or a log.
- A post's words and pictures are never stored. A post Meta gave no clear answer on is `unknown` and never sent again by itself.
- SimplexCore delivers only what a platform says a person approved. OwnHealth never gets a key.
- What `simplexit.ai/privacy.html` promises about Facebook data is a rule for this code; change both together.

## Google Business Profile (D55; `docs/GOOGLE-DESIGN.md`)
- Only `lib/google-business.js` calls it or Google's sign-in. Permissions are stored sealed and never leave SimplexCore, not to a platform, a page or a log.
- Nothing shows on Google without `approved: true` from the platform: a person at the business approved exactly this. SimplexCore never writes there by itself.
- Reviews, replies, hours and a post's words are never stored; anything else Google tells us goes within 30 days. A post with no clear answer is `unknown` and never sent again by itself.
- No reviews on an unverified profile is `NOT_VERIFIED`, never "none". OwnHealth never gets a key.

## The console's pages (D42)
- Every page has the List / Panels switch (`viewToggle('<key>', ...)`). A tenant's name is drawn with `tenantId()` (`console/js/parts.js`), which
  puts its logo beside it; a side panel is `openDrawer()`. Account controls go in the account menu (D43, `account-menu.js`), never beside it. After a console change run `node scripts/probe-console.mjs`.

## Failure is not absence
- A collector that could not read is `failed`, not "no tenants"; the last good copy stays, marked stale.
- Not configured is its own state, never failed. Unknown health is never "up" or "down".
- A tenant or domain missing from a read is marked `gone_at`, never deleted.
- A datastore failure is 503 and says nothing was saved. Errors are `{code, message, request_id}`.

## Security
- Operators only, invited with `scripts/grant-operator.js`. Password (12+), then an authenticator code; the first sign-in
  always enrolls one. ~~there is no way to skip it~~ **[Amended by D19, 2026-12-20:** a code is skipped on a device the
  operator ticked "Remember this device" on (30 days from the code, `core.trusted_devices`, cookie `sxc_device`) and,
  only if the operator turns codes off for their own account (password and a current code to do it; audited), on every
  device. The password is never skipped.**]** Codes are single use; secrets are sealed with `SXC_TOTP_KEY`.
- Sessions: HttpOnly, SameSite=Strict, stored hashed, 12 h absolute and 2 h idle **[D19:** 30 days and 7 days idle on a
  remembered device**]**. Writes must be same-origin JSON. A password change or turning codes back on forgets the other
  remembered devices.
- Every operator change is in `core.audit_log` with `{from, to}`; an audit failure is logged and never fails the change.

## Tests
- `npm test` (unit + static) and `npm run test:db` (needs Postgres: `npm run db:dev`, or set `TEST_PG_ADMIN_URL`).
- New logic gets a mutation check (break it, watch the test fail, restore). A guard ships with a positive control.
- Anything a person sees is driven in Playwright at 1280 and 390 wide with `pageerror` and `console.error` captured.
- Read the TAP summary (`# fail 0`), not a wrapper's exit code. The harness clears every `SXC_*` variable.

## Shipping
- One change per branch and pull request. Open it as a draft, run the local ladder, mark it ready, and merge it yourself
  once CI is green (portfolio standard). Never push to `main` directly.
- "Shipped" means merged to `main` and deployed (Render shows `/healthz` 200 with `"db":"ok"`). Otherwise say
  "on branch `<name>`, unmerged".
- Update `ARCHITECTURE.md` and add to `docs/DECISIONS.md` (append-only, numbered) in the same PR.
