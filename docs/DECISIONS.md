# Decisions

Append-only and numbered. A decision that turns out wrong is corrected in place with a visible marker.

**D1 (2026-12-19) — Phase 1 is watch-only.** Owner: "No updates to the individual platforms yet, because we have live
production users on all of them." SimplexCore reads public health URLs and, where the owner installs it, a read-only
view schema. It writes nothing to any platform and no platform repository changes.

**D2 (2026-12-19) — A read-only role and views, not an API on each platform.** An API would mean a deploy to every
platform. A `simplexcore` schema of views plus a `simplexcore_reader` role (SELECT only, read-only transactions, 15 s
timeout, 4 connections) is one SQL script the owner runs, changes no table or code, exposes only names, states and
counts, and is removed with two statements.

**D3 (2026-12-19) — OwnHealth is health-only.** It holds health information under HIPAA. SimplexCore polls its health
URL and nothing else: no setup script, no reader, no counts. **[Amended by D21, 2026-12-21:** OwnHealth now also gives
one row of activity counts, and nothing else.**]**

**D4 (2026-12-19) — Its own database.** SimplexCore keeps its data in its own Postgres (schema `core`), so it can be
down without touching a platform and a platform can be down without hiding the others.

**D5 (2026-12-19) — Authenticator codes are required.** The console sees every platform at once, so a password alone is
not enough. There is no "skip"; a lost authenticator is reset with `grant-operator.js --reset`.

**D6 (2026-12-19) — The repository's first commit went to `main`.** The repository was empty, so a README was pushed to
`main` to create it; all later work goes through pull requests.

**D7 (2026-12-19) — The Presence Score becomes a shared service (roadmap).** Owner: the presence scan built into
Restful should be generic, available from SimplexCore for any company in any industry, and able to feed the platforms
so a tenant sees its score once the owner approves, instead of copying it into each platform. Restful is unchanged for
now; see `docs/ROADMAP.md`.

**D8 (2026-12-19) — Operators change their own password in the console.** The printed one-time password is for the
first sign-in. "Change password" (sidebar) needs the current password, counts a wrong one toward the sign-in lockout,
signs out every other device and keeps this one. A forgotten password is still `grant-operator.js --reset`.

**D9 (2026-12-19) — Alerts by email through an outbox (Phase 1b).** Owner: "Proceed." An alert row is written in
the same transaction as the change it reports and sent by Resend with its id as the idempotency key. Down means three
failed checks in a row, so a single blip emails nobody; a data read must fail for an hour first. Not configured is its
own state, never "failed", and the console has a test button.

**D10 (2026-12-19) — Database certificates are checked when `SXC_DATABASE_CA` is set.** The first deploy used
`sslmode=no-verify` (encrypted, unverified). With Supabase's CA certificate in `SXC_DATABASE_CA`, every connection
checks it and an address's `sslmode` can no longer turn that off. Left unset, behaviour is unchanged, so the switch
is the owner's.

**D11 (2026-12-19) — The Presence Score is built in SimplexCore for every industry (Phase 2a).** Owner: "Go" on
building the shared engine from Restful's. It is Restful's rubric with the restaurant-specific parts moved into
industry profiles (data, versioned): restaurant, martial arts school, and a general profile for anything else. The
industry is detected from Google's type, the name and the page, and an operator can override it. Scans are drafts
until an operator approves them; platforms read approved scans through a read-only feed with a key per platform, so
SimplexCore still never writes to a platform. A health-only platform (OwnHealth) can't be linked. Google, PageSpeed
and the model are each called from one file, and the design grade is reserved against its own monthly budget. Restful
is unchanged and keeps its own copy until the owner says to switch it.

**D12 (2026-12-19) — Parity with Restful is proven case by case, not "within a point".** The coordinator's bar was
"within about a point". The restaurant profile was instead held to exact agreement: a seeded corpus of 1,500 pages and
fact sets scored by Restful's own engine (read from a checkout, never changed) and by SimplexCore agrees on every
score, check state, point, word and fix order, and 300 search-word cases agree on the words and the five searches. The
only allowed difference is the wording of the three checks only a platform can answer ("on Restful" reads "on a
SimplexIT platform"). Restful's answers are kept in `test/fixtures/presence-parity.json`, so `npm test` holds parity
without Restful; a change to Restful's rubric is caught by re-running `scripts/presence-parity.mjs`.

**D13 (2026-12-19) — One UI/UX standard for every platform, kept here (`docs/UI-UX-STANDARD.md`).** Owner: document
the design standards set across the platforms (navigation, page icons, no emoji, phones and the iPhone home-screen
app, refresh, word wrapping) as the base default a new environment conforms to out of the box, adjustable per
application. Every rule was read from the four platforms' own decisions and code, with the source named beside it;
nothing was invented. It expands PLATFORM-STANDARD §9 rather than replacing it, because that file is an unchanged copy
of the portfolio master and is not edited here; when the master is next revised, §9 should point to this file.
Rules are split into **must** (an exception needs the owner, recorded in the platform's decisions) and **default** (a
platform may change the value and records why). Where the platforms disagree, the standard picks one and says so:
the phone breakpoint is 900 px (Restful, TatamiWay, SimplexCore; MorphSight uses 768), icons are 24 px at stroke 1.7
(OwnHealth's nav icons are 28 px at 1.6), and the signed-in app defaults to standalone on the home screen, with
Restful's `display: browser` kept as a recorded choice (iOS gives a standalone app its own sign-in). Writing it changed
no platform; §13 lists each platform's gaps, to be closed one change at a time with the owner's go-ahead.

**D14 (2026-12-19) — The social deep-dive is ported, per industry.** Owner: "Yes proceed" on porting Restful's social
post variety reading (its D338, D341). Restful's Social score is kept as it is (the four parts, the eight checks and
their thresholds); what a post is about, the quality questions and the words come from the industry profile, so a
dojo's posts are sorted into class photos, trial invitations and so on. The restaurant profile matches Restful on 600
seeded cases (score, every check, the mix, the best posts). As with scans: a draft until approved, the export never
kept, the AI reserved against its own monthly budget (the same size as the design grade's, kept apart so one can't
use up the other), and "not configured", "switched off" and "budget used up" are their own states. Today is the UTC
date, since SimplexCore doesn't know a company's time zone. Restful's printed strategy page is not ported yet.

**D15 (2026-12-19) — Monthly rescans, with auto-approve as an operator's choice per company.** Owner: same message.
After Restful's D347: a company with a baseline is rescanned once a calendar month, the way its baseline was, and a
failure stays due. Unlike Restful, a rescan reaches a platform only through the approval gate (D11), so each is a draft
unless the operator ticks "approve automatically" for that company; even then a rescan with no score is never
approved, and the approval is audited as automatic. The trend compares only scans scored with the same rubric,
industry and profile version.

**D16 (2026-12-19) — The console meets the UI/UX standard, and opens as its own app from the home screen.** Owner:
"Proceed" on bringing the console up to `docs/UI-UX-STANDARD.md`, leaving both of D13's defaults as they were (the
drawer below 900 px; the signed-in app standalone). Changes: every `vh` height has a `dvh` after it; on phones every
field is 16 px so iOS does not zoom, ticks are 20 px; the top bar clears the status bar and the menu drawer opens beneath
it (sized to the visible screen, its foot clear of the home indicator), with the menu button on the right turning into a
close button, a scrim, and Esc; the theme is set before first paint by `console/js/head.js` (a file, since the CSP forbids
inline scripts); every page names the touch icon, a manifest (`display: standalone`, start `/`) and the app title. The
icons are made from `console/icon.svg` by `scripts/make-icons.mjs` with `sharp` (already a dependency), flattened, no
transparency. Standalone means an operator signs in once inside the home-screen app; sessions are cookies there as in
Safari, so nothing else changes. `test/static/ui-standard.test.js` holds all of it, each guard mutation-checked; a
Playwright probe at 1280, 390 x 844 and 390 x 560 checked the drawer, Sign out on screen, Esc and the scrim, 16 px
fields, the pre-paint theme and the served icon and manifest, with no page errors.

**D17 (2026-12-19) — The Core Kit: nine small packages, derived from the three platforms, adopted by none yet.** Owner
chose "build the Core Kit packages" (plan Layer 2). `packages/` holds `@simplexit/tenancy`, `features`, `stripe`,
`email`, `domains`, `ops`, `audit`, `guards` and `admin-ui`, each written from how Restful, TatamiWay and MorphSight do the
job today (read only; no platform repository was changed) and from PLATFORM-STANDARD v2 where they disagree. Choices:
(1) plain ES modules checked with JSDoc, no build step and no dependencies, so Restful imports them as they are,
TatamiWay through Node's `require(esm)` (Node 20.19+ / 22.12+) and MorphSight through `allowJs`; (2) a package never
reads the environment, never builds a database client and never imports an SDK: the platform's own boundary file passes
config, `query` and the Stripe class in, so each platform's env and client guards keep holding; (3) SQL ships beside
the code and is copied into the platform's next numbered migration, never run from here; (4) where the platforms drift,
the kit follows the standard and says so (`packages/README.md` has the table): reserved slugs are the union, unknown
stored switches are kept and every problem reported, every Stripe write needs an idempotency key and a pinned API
version, health is `{ok, ts, checks}` with timeouts and a 5 s cache, domains are proven by TXT plus MorphSight's HMAC
proof, audit row ids are text. Where a platform has to choose (an unknown host lands or 404s; an unset Stripe kill
switch means on or off), the package takes it as an option rather than changing a live platform's behaviour. Each
package has its own tests; the SQL is applied twice to a real Postgres and driven there (two drainers never send one
row, the audit trigger's diffs and masking, the ledger); `test/static/core-kit.test.js` holds the kit's own rules, each
with a positive control; the admin shell was driven at 1280 and 390 by `scripts/probe-admin-ui.mjs`. Not decided here:
how the packages are distributed (GitHub Packages or a git tag) and which platform adopts first; both are the owner's,
in `docs/OWNER-STEPS.md` §6. Three findings for the owner, unchanged: Restful's domain check passes for any server that
answers like Restful, MorphSight's Stripe writes mostly carry no idempotency key and its kill switch reads unset as off,
and TatamiWay's Stripe API version follows its SDK.

**D18 (2026-12-19) — The Core Kit is published as git tags, one per package version.** Owner: "Let's go with git tags"
(over GitHub Packages). Each package is released as `<package>-v<version>`, an annotated tag on a commit whose root is
that package's folder (`git subtree split`), because npm can't install a sub-folder of a repository; a platform depends
on `github:chadhowell11/SimplexCore#tenancy-v0.1.0`. No registry and, while this repository is public, no token. The
`Release Core Kit packages` workflow tags every package version that has no tag yet after a merge to main; a tag is
never moved or deleted, so an install never changes under a platform. A change to a package needs a new version in its
`package.json` in the same pull request: CI's last step fails a package whose content differs from its existing tag
(mutation-checked). Installing from a tag was tried with npm 10 on Node 22: `import` and `require()` both work, and only
the package's `files` arrive (no tests). The first adoption is still the owner's call.

**D19 (2026-12-20) — Remember this device, longer sign-ins, and codes an operator can turn off.** Owner: "I like the
added security but I don't want to have to enter this code every time I log into my system. Allow it to be disabled and
to remember my session longer." Amends the Security rule in `CLAUDE.md` ("there is no way to skip it"). Two things,
the first being what most people mean by it:
- **Remember this device** (a box on the sign-in page, ticked by default): after a code is entered there, that browser
  gets a second HttpOnly, SameSite=Strict cookie, `sxc_device` (only its sha256 is stored, `core.trusted_devices`), and
  for 30 days a sign-in there needs the password only. Its session lasts 30 days and ends after 7 days unused, instead of
  12 hours and 2 hours. The 30 days run from the code, not from the last use, so a code is asked for at least once a
  month per device. A device is tied to one operator. The cookie alone is not a session.
- **Codes off** (Sign-in settings in the console): the operator's own choice for their account. Turning them off needs
  the password and a current code, so a stolen session can't do it; turning them back on needs the password and forgets
  every other remembered device. The authenticator stays enrolled. Both are audited `{from, to}`; a sign-in without a
  code is audited with why.
- The password is never skipped, the first sign-in always enrolls an authenticator, a password change forgets the other
  remembered devices, and `grant-operator.js --reset` turns codes back on and forgets them all. "Forget all remembered
  devices" is in the same dialog. Migration 0005; no new env var.

**D20 (2026-12-21) — A tenant is picked from a list, not typed.** Owner, after testing a scan: "we should give a
dropdown list of tenant once the platform is selected instead of having to enter the tenant ID".
- On a scan's Platform tenants panel, choosing a platform reads its tenants (`GET /api/tenants?product=`, what the
  directory collector has read) and offers them by name and address, sorted, leaving out tenants already linked to this
  business. No new route and no new data: the same read the Tenants page uses.
- Failure is not absence. A read that failed, a platform whose data isn't connected yet, and a platform that has no
  tenants each get their own note, and the tenant id can still be typed in each case, so linking never waits on the
  collector. A list kept from before a failed read is shown and marked possibly out of date. "Other: type the id" at the
  end of the list covers a tenant created since the last read.
- The choices are worked out by `console/js/tenant-choices.js` (pure, unit-tested and mutation-checked); the server's
  link check is unchanged.

**D21 (2026-12-21) — OwnHealth gives activity counts, and nothing else.** Owner: "I think it would be fine to connect
OwnHealth as well to maintain a centralized view of health and activity in that platform. For HIPAA, as long as we are
not accessing lab results we are fine."
- A third data scope, `activity_only` (migration 0006): the collector reads `simplexcore.activity` only, never tenants or
  domains, and no Presence link or feed key is possible (`directory` only). OwnHealth moves to it; `health_only` stays
  for any platform that should be watched for health alone.
- What is read is narrower than the owner's line, on purpose: one row of five whole numbers (accounts, active within 1,
  7 and 30 days, created within 30 days). No names, emails, roles, coaches or teams; nothing from the KV `store`
  (protocols, journals, check-ins, nutrition, orders) and nothing from labs. Counts of accounts over a whole platform
  identify no one, and they are all the Overview and Activity pages need. The role can read only the view; the view's
  owner does the counting.
- "Active" on OwnHealth is the later of `users.last_login_at` and `metadata.lastActiveAt` (stamped on any signed-in
  request, at most every 5 minutes), so it counts people who stay signed in, unlike the other platforms' fresh-sign-in
  count. A stamp that isn't an ISO time is ignored rather than failing the read. Every account counts (members,
  coaches, staff).
- No directory: OwnHealth's teams are named after their coaches, who are people. If a team count is wanted later it is
  another count in the same view, never a list.
- The guard is a static check that `setup/ownhealth.sql` creates and grants only `simplexcore.activity`, reads only
  `public.users` (three columns and one metadata key), and outputs only counts, with controls that a directory script, a
  non-count column and another metadata key each fail it. The OwnHealth repository and database are not changed by this
  PR; the owner runs the script (OWNER-STEPS §5).

**D22 (2026-12-21) — The console wears the SimplexIT mark.** Owner: "Use my SimplexIT logo for the SimplexCore system."
- The logo (`docs/brand/simplexit-logo.png`, as supplied) is traced once into a vector mark
  (`docs/brand/simplexit-mark.svg`), so it stays sharp at any size. That one path is used everywhere: the sidebar, the
  phone top bar and the sign-in card (`brandMark()` in `console/js/icons.js`, replacing the "S" letter tile), and the
  favicon `console/icon.svg`, from which `scripts/make-icons.mjs` makes the home-screen PNGs.
- In the console the mark is filled with the text colour (`currentColor`), so it reads light on the dark theme and dark
  on the light one, as the black-on-white original cannot. The icons are the logo as supplied: the black mark on white,
  full-bleed (no transparency, which iOS shows as black), the mark in the middle so a round crop keeps it whole.
- The product name beside the mark stays "SimplexCore". `test/static/brand.test.js` keeps the three copies of the path
  equal and the letter tile gone, with positive controls.

**D23 (2026-12-21) — The console's frame matches Restful's admin, and the standard says exactly how.** Owner, pointing
at Restful's admin: "the main navigation should have a collapsible option that reduces the nav bar down to just the
icons. Also, the header of each page should have the same icon that shows in the navigation to the left of the title
at the top, and there should be a bottom border separating the header from the main page area, which is where page
tabs would appear if needed." Also: the header's spacing, background and border, and the logo and name top left with
the fold button beside them; "add these details to the standard UI UX documentation in core to be leveraged as a
default standard moving forward."
- `docs/UI-UX-STANDARD.md` §2.3, §2.4 and §2.6 now spell the frame out: the brand row (mark, name, a muted line saying
  whose area it is, the fold button at its right, a border under it); the 64 px rail (mark alone, fold button under
  it, icons with their names as titles, account actions kept as icons), remembered per browser and applied before
  first paint; and the header band (panel surface, 1 px bottom border, the nav icon in a tinted 44 px tile left of the
  title, the description under it, actions on the right, tabs as the band's bottom row on its border). §2.6 is raised
  from default to must. §13 and §15 carry the new rows.
- The console implements it: `initPage()` builds the brand row, the fold (`sxc-side` in `localStorage`, class
  `side-folded`, set early by `console/js/head.js`) and the header band, and returns `setTabs()`; Tenants and Domains
  put their platform tabs there. Phones keep the top bar and drawer (§2.7) and never fold.
- `withBtn()` now restores a button's icon and label, not just its text, so an icon button survives a busy state.
- `test/static/ui-standard.test.js` holds the header's icon to the nav entry's, the band's border and background, the
  tabs slot, the brand row and both fold labels, and the head script's key and class to the shell's, each with a
  control.

**D24 (2026-12-21) — The printed one-pager and the kickoff report, in the brand of the platform selling.** Owner, on the
roadmap's next step (port Restful's printed one-pager, branded per selling platform, and its social strategy page): "yes
- proceed with 1". Only the part that needs no platform change; switching Restful to the feed waits for the owner's go.
- **Two reports, read-only.** A scan's **one-pager** (`/presence?report=<scan>`) after Restful's `presence-report`
  (D330, D335, D342, D343): the score and its place on the scale, the four areas with what's strong and what to
  improve, where the business shows in the five local searches and who is listed ahead (by name only), the biggest
  opportunities, the design grade's first impression, **How {platform} can help**, and how we score. A business's
  **kickoff report** (`/presence?kickoff=<company>`) after Restful's `presence-kickoff` (D338, D341): the Presence
  Score (the baseline, else the latest scan) beside the latest Social score, the parts, the content mix, the posts that
  did best, the biggest opportunities on social, **How {platform} starts**, and how we score. Both are assembled from
  what is already kept (`lib/presence-report.js`); nothing is fetched, written or audited. Withdrawn scans and readings
  are never used; a draft prints the same, and the console says it's a draft (never on paper).
- **The seller is data** (`lib/logic/presence/sellers.js`): each platform's name, domain, colours and mark, the
  industries it sells to, and its points for each (`presence`, `social`). Three today: **Restful** (restaurants), its
  points word for word from `presenceStrategy.js` and `socialStrategy.js` (its `menu`, `direct_order` and
  `shows_restaurant` checks are this engine's `offer`, `key_action` and `shows_business`); **TatamiWay** (martial arts
  schools), its points read from Tatami's `FEATURE_REGISTRY` (the website editor and timetable, trial forms into one
  inquiry inbox, the gallery, drafted Facebook posts), with nothing about schema.org, speed or Google hours, which a
  TatamiWay site doesn't claim, and no social step for the mix or engagement, which nothing it builds answers yet; and
  **SimplexIT**, neutral, with no points. MorphSight gets a brand with its breeder profile (the owner's go).
- **Which brand.** The operator picks it on the page (`?brand=`). Unpicked: the platform the business is linked to (the
  one selling to its industry first), else the platform that sells to its industry, else SimplexIT. A seller with no
  points for the industry, or none that answer this business's misses, leaves the section out, and the console says
  why; it is never filled with something else. OwnHealth is not a seller.
- **Who the customers are.** Each profile gains a `people` word (guests, families, customers) for the reports'
  sentences. It changes no check or weight, so no profile version moves.
- **Co-brand by name.** Restful shows the restaurant's own logo from its own records; SimplexCore reads no platform's
  records beyond its views, so "Prepared for" is the business's name, as on a Restful report for a prospect.
- **The brand's marks** are the platforms' published ones, copied into `console/brand/` (Restful's white horizontal
  lockup; TatamiWay's mark on its ivory tile, the variant its brand guide gives a dark ground). The page sets the
  seller's colours on the sheet through the CSSOM, which the console's CSP allows; the sheet stays paper-white in either
  theme, and printing leaves out the console's frame and the toolbar.
- **Parity.** `scripts/presence-parity.mjs` now also compares Restful's `strategyFor` and `socialStrategyFor` with the
  Restful seller's points on the 1,500 presence and 600 social cases: 2,100 identical (which points, their order, words
  and points lost). `test/fixtures/presence-strategy-parity.json` keeps Restful's answers for `npm test`.
- Tests: `test/unit/presence-sellers.test.js` (parity, with controls that one changed word and Restful's own check name
  each break it; every point names a check its industry has; the order; the default brand), the report and kickoff
  routes in `test/db/presence.test.js` (default and picked brands, Restful with nothing for a school, 400, 404, signed
  out, and that reading a report writes nothing; two mutations checked by hand), and `scripts/probe-presence-print.mjs`
  (1280 and 390, the scan page as the control, both reports, the brand switch, print media and a printed PDF).

**D25 (2026-12-22) — Telemetry is designed as a SimplexCore service; nothing is built or approved yet.** Owner, on
tracking public website and admin activity across the platforms (menu items viewed against ordered, for one), with the
approach outlined to them: "yes - proceed", asking also how it might contribute to the Presence Score. The design is
`docs/TELEMETRY-DESIGN.md`. What it proposes: each platform counts on its own server and sends only batched daily counts,
never an event about one visit; outcomes are recorded on the server on success and checked nightly against the
platform's own totals; admin use by page, action and role, never a person; visits and follow-through shown beside the
Presence Score as Results, not in its 100 points; OwnHealth left out. It would amend the "read in exactly two ways" rule
in `CLAUDE.md`, so that rule stands until the owner decides (the design's §12). No platform was changed.

**D26 (2026-12-22) — The tab icon follows the browser's light or dark mode.** Owner's favicon handoff, the approach
already on simplexit.ai: a dark mark in light mode, a white one in dark mode, so it never disappears into the tab bar.
- `console/favicon.svg` is the traced mark (D22) on no background, with a `prefers-color-scheme` rule inside the file
  that turns it white; page CSS can't reach a favicon. The mark is a vector, so it is one path rather than two embedded
  PNGs. It replaces the white tile (`icon.svg`) in the tab; that tile stays the source of the home-screen icons, which
  already are what the handoff asks for (the dark mark on white).
- `favicon-light.png` and `favicon-dark.png` are for browsers that don't show SVG favicons. The CSP forbids the
  handoff's inline script, so `console/js/head.js`, already first on every page, picks between them and listens for a
  change. Both follow the browser's mode, not the console's own theme button, because the tab bar does.
- The light mark is the logo's own near-black (`#1d1d1b`). `scripts/make-icons.mjs` makes all of these; the tests hold
  the path equal to the brand file, the two inks apart and the links on every page.

**D27 (2026-12-22) — Telemetry approved; SimplexCore's side is built. No platform sends anything yet.** Owner, on the five
questions in `docs/TELEMETRY-DESIGN.md` §12: "go with your reccs". So: (1) platforms may send counts to SimplexCore, one
key per platform, which amends `CLAUDE.md`'s "read in exactly two ways"; (2) visits sit beside the Presence Score as
Results, not in it, to be looked at again with about six months of data; (3) admin use is counted by role, in the console
only; (4) it is included for every tenant; (5) step 1 is built here. The pilot on Restful's own site needs its own go.
- Built: migration 0007, the collector (`routes/collect.js`), a tenant's report in the feed, the operator API, the
  **Traffic** page (Websites, Admin use), Results on a Presence scan, the "stopped sending" attention item, pruning, and
  `@simplexit/telemetry` (the server part and `browser.js`), the kit's tenth package.
- Where the build settled something the design left open: one bad row is refused and named and the rest of its batch
  kept; "up" or "down" also needs a difference bigger than chance (95%); an item switched off during the period is
  marked, from the nightly item list, and never called "rarely ordered"; a day can be closed up to 35 days late, so an
  outage leaves no permanent gap; past 2,000 kinds of row a day only browser-made rows fold into "(other)", never orders.
- Results suggests where to start only with 28 full days: under 200 visits, Found; under 1 outcome per 100 visits, Chosen.
  Both numbers are judgment calls to check in the pilot. It never changes the score, its points or the order of fixes.
- Not built, and waiting: Results on the printed kickoff report and in the Presence feed, visits on the Over time panel
  (the design's step 6), and leaving a demo tenant out of view (step 3).
- Checked by `test/unit/telemetry.test.js`, `test/db/telemetry.test.js` (a stand-in platform end to end: down, retry, close),
  the package's tests (a planted token reaches no count or log), two static guards, twelve hand mutations each caught, and
  `scripts/probe-traffic.mjs` (the real browser script, then the console at 1280 and 390).

**D28 (2026-12-22) — The pilot on Restful's own site is approved; `@simplexit/telemetry` 0.1.1.** Owner, asked "Start the
visit tracking pilot on restful.menu?": "Start the pilot". The change to Restful is a pull request there. Here:
- The names SimplexCore had for restful.menu's pages were guesses (features, pricing); they are now its real pages.
- `browser.js` reads `utm_campaign=powered_by`: a "Powered by" link carries the restaurant's short name in `utm_source`, so
  it would have counted as "another website" and sent that name to the platform's server.
- Restful closes each day from its web service, not its nightly job, so the key is set in one place. It closes only a day
  it knows it was counting; any other is left open ("couldn't tell"), never reported as a day with no visits.

**D29 (2026-12-22) — Restaurants' own sites can be counted; the names match what Restful sends.** Owner: "Yes - expand to
cover tenant restaurant websites". The change to Restful is a pull request there: a switch per restaurant, off for all, same key
and collector. Here:
- The page names for a restaurant's site were partly guesses (Order, Request a table); they are now the pages it sends.
- `list_joined` is out of the list until Restful counts it. A listed name is reported even at zero, so it would have read
  as "nobody joined" when the truth is "not measured".
- The step order changes: Restful's showroom (design §10, step 3) is not counted, because its nightly reset and demo use would
  prove little; dish views and orders are first checked on one real restaurant instead.

**D30 (2026-12-24) — One SimplexIT Meta app for every platform; designed, not built.** Owner: "I want to start the process of
applying for a meta app under SimplexIT so I can move away from Zapier... I'd like to build this into SimplexCore so that it can
service all of our systems." Design in `docs/META-DESIGN.md`, owner's steps in `docs/OWNER-STEPS.md` §8.
- This replaces Restful's D336 plan of one app per product. The cost, said plainly: Meta's consent screen shows SimplexIT, and
  a restriction on the app stops every platform.
- SimplexCore holds the tokens and delivers; a platform keeps its drafts and approvals. OwnHealth is out of scope.
- The first review asks only for posting to Facebook and Instagram. Results, comments and the inbox come in later reviews.
- Zapier stays for Google Business Profile, which Meta's app cannot replace.

**D31 (2026-12-24) — SimplexCore's Meta service is built; a platform may have a Meta app of its own.** Owner: "Proceed with the
needed changes to best support the meta app approval process with full support," and asked whether Restful and TatamiWay could be
isolated on separate connections. Amends D30, which had one app only.
- Apps are per platform when `SXC_META_APP_ID_<PRODUCT>` is set, else shared. Half an app is "not configured", never the shared one
  by accident. Moving a platform to another app means its tenants connect again.
- A connection counts only when the platform confirms the one-time code its own signed-in person came back with. Restful's D336
  trusted the signed state alone, which let a link made in one account be finished by someone else's Facebook.
- Meta's permission is one per person and app, so Disconnect takes it back only when no other tenant relies on that person.
- *Couldn't tell* is a state of its own: when Meta doesn't answer the call that makes a post public, it is never sent again by itself.
- Nothing of a post is kept but its outcome and a fingerprint. History goes 85 days after a tenant leaves, inside the 90 days the
  privacy policy promises, and at once on a deletion request.
- The watch-only rule holds: SimplexCore writes to Meta for a tenant who connected; it writes nothing to a platform.

**D32 (2026-12-24) — Each platform gets its own Meta app; Restful first.** The owner chose "Separate apps, Restful first" over one
SimplexIT app. Settles the choice D31 left open and replaces D30's single app. Clients see the platform's own name on Meta's consent
screen, and a restriction on one app doesn't stop the others. The cost is an App Review and a recording for each app. Business
verification is done once, for SimplexIT. The shared-app fallback stays in the code, unused.

**D33 (2026-12-24) — Restful's showroom is the first to use the Meta service.** The owner chose "Yes, showroom only". The change is in
Restful (its D404), which names the showroom in code, so no real restaurant can reach it. It is off until `SXC_META_KEY_RESTFUL` is set on
both sides. The App Review answers and recording steps now match Restful's real screens, and `docs/OWNER-STEPS.md` §8 runs from the first
step to submitting.

**D34 (2026-12-24) — Instagram stays on the Facebook login setup, not Unified login.** Meta's dashboard now calls "API setup with
Facebook login" legacy and gives new Instagram features only to Unified login. We post to a Page and its linked Instagram account with
one connection, which is what the Facebook login setup is for; Unified login's token belongs to a business portfolio, which a small
business may not have (`docs/META-DESIGN.md` §4). Meta's migration page gives no retirement date, and its permissions page says Advanced Access already granted
for the same permissions carries over. Look again if Meta sets a date, or if a platform needs Instagram without a Facebook Page.

**D35 (2026-12-25) — The SimplexCore icon is black on black.** Owner: "my SimplexIT company logo is the white or black logo on the
opposite background. I actually like the black on black as the SimplexCore icon. Let's make that a standard and give the outline of the
logo a little more of a glare so you can see the logo just enough." Amends D22 and D26, whose home-screen icon was the black mark on white.
- What the owner saw was iOS's own dark-mode version of that white tile, so in light mode the same icon was white. The black tile is now
  the committed picture. `scripts/simplexcore-icon.mjs` lights the mark's edges from the upper left, brighter than iOS did; its `LOOK`
  numbers are the whole look. The master is `docs/brand/simplexcore-icon-1024.png`; the white tile is kept in `docs/brand/previous/`.
- It replaces `apple-touch-icon.png`, `icon-192.png` and `icon-512.png`. `console/icon.svg`, only ever their source, is gone. The
  manifest's launch background goes from white to the console's dark, so the black tile doesn't open on a white screen.
- The browser tab keeps the plain mark (D26): at 16 px the black tile is a blank square and vanishes into a dark tab bar. The mark in the
  sidebar and sign-in still takes the text colour (D22). The rule for every platform to read is `docs/UI-UX-STANDARD.md` §3.3.

**D36 (2026-12-24) — The black icon is inside the console too.** Owner, with a screenshot of the phone header: "Add the new logo in the
core.simplexit.ai system as well." The phone top bar, the sidebar (open and folded) and the sign-in card show the black tile (D35)
instead of the plain mark in the text colour, which amends D22 and D35's last point. It is the same tile in both themes.
- `console/brand/simplexcore-tile.png` is drawn for that size (`SMALL` in `scripts/simplexcore-icon.mjs`); `brandTile()` shows it.
- `brandMark()` stays for what SimplexIT itself signs, the printed reports. The browser tab keeps the plain mark (D26).

**D37 (2026-12-24) — Restful's baselines are brought into SimplexCore, and each business has a rescan schedule.** Owner: "import the
existing baseline presence score... to make sure we preserve the baseline readout that we took before moving the restaurant website
onto Restful", and "the ability to schedule the presence scan to record a trend over time."
- **Read, never written.** A fourth view in `setup/restful.sql`, `simplexcore.presence_baselines`, for the reader that already exists. The
  owner runs it. The showroom's baseline is invented and is left out of the view.
- **A copy, not a new score.** The date, the score and every check are Restful's. Its rubric 3 and the restaurant profile give the same
  answers (D12; `scripts/presence-parity.mjs` now checks 1,500 imports whole), so the trend can continue from it. A row scored by other
  rules, or whose points don't add up, is refused with why.
- It arrives as a draft (the approval gate is unchanged), as the baseline, linked to its tenant. An existing baseline is replaced only on a
  yes, and that scan is kept. Clearing or replacing any baseline now asks first.
- Google's details in it go 30 days after the scan was made, as in Restful. The score and each check's result stay.
- **Schedule:** every week (Mondays), month (the 1st, still the default), quarter, or never, at 09:00 UTC. The stored source stays
  `monthly` for any scheduled rescan, and the auto-approve choice covers them all.

**D38 (2026-12-25) — A platform can ask for a scan, and the feed carries what a tenant's page shows.** The owner chose to move Restful's
Presence Score here and retire its scanner. Two scans happen only in Restful today (a demo request, a new sign-up), and its
restaurants' page shows things the feed didn't carry.
- **One new door**, `POST /feed/v1/presence/<product>/requests`, with the feed key the platform already needs, so the owner sets one
  key, not two. It takes a business's name, town and website and refuses any other field, so a requester's name or email can't arrive.
  This amends "the one door is `/collect/v1/*`" (D27). OwnHealth is refused even with a key.
- **Kept, then scanned.** The platform is answered at once; the monitor scans each in turn and tries a failure again after 5 minutes and an
  hour. The platform's own `ref` makes asking twice one request. At most 60 a day per platform, because each spends Google and AI budget.
- **Still a draft.** Nothing a platform asks for is shown to anyone until an operator approves it. A sign-up's scan is its baseline, linked to
  its tenant; an existing baseline is never replaced.
- **The feed** adds the site read, the address, the local searches (names, never Google's ids), why each check matters, the design items,
  and when the next scan is.
- **Rescans follow the business onto its new site**, as Restful's did: the linked tenant's verified primary address once it is live. A rescan
  also stays with its company when the address changed; before this, a business with no Google listing would have become a second company.

**D39 (2026-12-25) — The browser tab wears the black icon too.** Owner, with a screenshot of the tab: "update the favicon with the new
black on black logo." Ends the exception in D35 and D36 and amends D26: the tab icon is now the black tile in both modes, not the plain mark.
- D35 kept the plain mark because the tile shrunk to 16 px is a blank square. So the tab has its own drawing: a larger mark with a wide,
  bright edge. In dark mode the tile gets a thin grey border, because a black tile vanishes into a dark tab bar.
- D26's way of switching stays: `favicon.svg` switches itself, `head.js` picks between the two PNGs. The links carry `?v=2`, because
  browsers hold on to an old tab icon; raise it with the next change.

**D40 (2026-12-25) — A kickoff can stop before the marketing began.** The owner, about to read a business two weeks after its marketing started:
the kickoff is meant to score the time before it, so should the export end earlier? Ending only the export wasn't enough. The score always
ran to the day of the upload, so the days since were scored as a silence and as fewer posts a week, and the "before" came out too low.
The first reading is also the kickoff for good.
- **Last day to read** on the upload. The 90 days up to it are scored as if it were that day. Empty means today, as before.
- Posts after it are left out even when the file has them, and counted. The form says which days to export.
- A file with no posts in those days is refused and nothing is saved, so the wrong export can't become the kickoff.
- The reading, the printed kickoff report, the comparison and the feed (`through_day`, `kickoff_through`) say the period. The rules and points are
  unchanged, so parity with Restful holds. Followers stay today's count, since the posts export doesn't carry an earlier one.

**D41 (2026-12-25) — A kickoff that couldn't be scored gives up its place.** The first real reading came back with 25 of 100 points checked: the
AI's part was left out, no post showed its words, and the follower count wasn't given. It was still the kickoff for good (D14).
- A kickoff with no score is withdrawn, with why, when the next reading is made, and that reading becomes the kickoff. A scored one keeps its
  place until an operator withdraws it. Nothing is compared with a withdrawn kickoff. Migration 0012 changes only the index.
- **"Set too low" is its own state** (`budget_small`), apart from "used up": a budget smaller than the most one call can cost never pays for one,
  so waiting for next month doesn't help. The page shows the operator the setting and that it is in cents.
- **A post's words** come from the first of the export's word columns that has any, post by post. Before, one column was picked for the whole
  file, and a post whose words were in the other read as having none.

**D42 (2026-12-25) — The console is easier to read: logos, two views, domains under their tenant.** Owner: "make a UI/UX pass throughout all
the pages ... a bit more user-friendly and engaging", with list and panel views, tenants' logos, and domains grouped by tenant.
- **Logos come from the tenant's own website.** Once a day SimplexCore opens each tenant's home page, as any visitor would, and keeps the icon
  or logo it names as one small PNG (`lib/tenant-logos.js`). Reading them from the platforms' databases was the other way; it needed every
  setup script changed and run again, and only some platforms keep a logo. This amends "a platform is read in exactly two ways": the page is
  the tenant's public one, nothing is sent, and nothing else on it is kept. OwnHealth has no tenants here, so it is never visited.
- An address is never guessed (`/favicon.ico` on a shared server can be the platform's own), a page that redirects to another site is not
  the tenant's, and a picture under the platform's name is not the tenant's. No logo shows the name's initials. A failed look keeps the last one.
- **List and Panels** on every page, remembered per page on the device. Panels first where the eye wants a picture; a list first for Domains,
  Traffic and Meta, which are read down a column.
- **Domains** sit under their tenant in both views. One the platform hasn't tied to a tenant is under "No tenant", never dropped.
- **A tenant opens in a drawer** (`/tenants?open=<platform>/<id>`) from its name on most pages: its addresses, visits, score and Facebook in one place.
  The drawer is one shared helper with a Back button on a phone, and Platforms uses it.
- The Overview starts with four numbers; a total names the platforms it couldn't count. Each thing that needs attention links to its page. The
  sidebar is grouped (Customers, Marketing, System), and the change log is in words.

**D43 (2026-12-25) — Logos at a tenant's platform address, and one account menu.** Owner: "several tenants that should have logos ... aren't
showing up", and the account controls at the bottom left should be "an account area that has a pop up kind of list", as a standard.
- **Why logos were missing.** D42 only looked at tenants with a working row in their platform's domain list. TatamiWay and MorphSight answer for
  every tenant at `<slug>.<platform's domain>` without a row there, so a tenant living at that address was never looked at. Now it is, and it is
  also the second try when a tenant's own domain gives no logo. The address comes from the slug and the platform's `base_url`: no setup script changes.
- **The platform's icon is never a tenant's.** On its platform's address, a page without an icon of its own can answer with the platform's, under
  any file name. The platform's own pictures are read first and compared byte for byte; if they can't be read, that address isn't looked at.
  TatamiWay's starter icon is refused by its path.
- A picture inside the header's link home counts as a logo even when nothing on it says "logo".
- **The account area** is one button with who is signed in, opening a list: Theme, Change password, Sign-in settings, Sign out. It follows
  TatamiWay and MorphSight, is a must in `docs/UI-UX-STANDARD.md` §2.12, and is in the Core Kit (`admin-ui` 0.2.0) for new systems. Restful's
  sidebar doesn't do this yet; changing it waits for the owner's go.

**D44 (2026-12-25) — TatamiWay uses all of SimplexCore.** Owner: "bring TatamiWay fully online and work on getting all areas of SimplexCore connected
included all web traffic/activity and presence and social connections", with its own Meta app (D32). That is the go for changing TatamiWay in all three.
- **TatamiWay's side** is three changes there: a dojo sees its approved Presence Score; tatamiway.com, dojo websites and admin use are counted, with a
  Visits page for the dojo and the privacy page updated in the same release; and an admin connects the dojo's own Facebook Page and Instagram. Each has a
  switch that is off for every dojo and in no paid package, and does nothing until its key is set.
- **A return address may be `<slug>.<platform's domain>`.** Connecting Facebook accepted only addresses in the platform's domain list, and TatamiWay
  serves many dojos at their platform address without a row there (D43), so those dojos couldn't have connected. The address is built from that tenant's own
  slug and the platform's `base_url`, https only, never the platform's bare domain or another tenant's.
- **Its names** (pages, taps, requests, admin pages) are in `names.js`, taken from TatamiWay's code. Demo sign-in requests are reported but aren't an
  outcome. TatamiWay sends no list of items: a program is a page of its own.
- The demo dojo can't connect Facebook, because its sign-in is public. The pilot and Meta's reviewer use a separate dojo of the owner's.
- **Next:** the owner's steps, `docs/OWNER-STEPS.md` section 9.

**D45 (2026-12-26) — A scan from a website alone still looks on Google.** Owner, on a TatamiWay school's first scan (39): "why did the scan not run any
google searches". Searches ran only for a business picked from Google's list, so a school with no listing was never searched for, and a listing it did have
was never looked for either.
- **The listing is looked for by the website.** Google is asked for the business's name and town as its page gives them, and a listing is used only when it
  links to that website. A name alone is never enough: it could be another business.
- **Without a listing, the same five searches run** near the address in the page's schema.org data, looking for any listing that links to the website. Not
  being there is a miss (0 of 12), as it is for a listed business: families really don't see it. The page and the one-pager say why. No town on the page is its
  own state (`no_town`), not checked. The other listing checks (rating, reviews, hours) stay "not checked", as before.
- These searches read **Google's local list**, not the website links below it. Google closed its search API to new customers and ends it on 1 January 2027,
  so a website's place among those links would need a paid outside service: the owner's choice, not built.
- **"Book a free week"** counts as a way to book a trial, which the martial arts profile missed. Its version is 2, so scans before and after aren't
  compared point for point. The restaurant profile is unchanged.
- A business found by its website alone is named by its schema.org name when it has one, not by the page's title.

**D46 (2026-12-27) — One social marketing standard for every platform (`docs/SOCIAL-STANDARD.md`).** Owner: bring TatamiWay's social marketing level
with Restful's, in features and in how its pages are laid out, "and keep this as a standard in SimplexCore records to define for future platforms".
- Restful's is the reference. The rules that hold everywhere, the Marketing group, the tabs, the three kinds of source, who gets a day, campaigns, the mix
  and pictures are written once here. Each platform fills in its own records, what needs a sharing tick and what it must never say.
- **On TatamiWay, posts come from events, not offers:** those coming up and those that happened, whose photos make a recap. This replaces its earlier rule that
  events were only looked back on. The calendar is for members, so an event on it is shared only when an admin ticks it.
- It is a document, not a package: the two platforms are built differently. Pure rules (dates, leads, the plan) are copied with their tests, and a later
  Core Kit package is the place to join them.

**D47 (2026-12-27) — A tenant can always ask the platform, and a box that publishes says so (`docs/UI-UX-STANDARD.md` §2.13 and §8.5).** Owner, on Restful's
Ask button and clearer Post ideas: "do all three and add this as a standard for other platforms as well". A manager had typed a request for the
platform into the ideas box for social posts, and it was drafted as a post.
- Restful is the reference (its D409). **TatamiWay is next**, once the social marketing work under way there is finished (owner). MorphSight and OwnHealth
  wait for the owner's go.
- Each platform keeps its own requests in its own database and console. SimplexCore doesn't collect them: a request can name people, and SimplexCore
  watches counts and health.

**D48 (2026-12-28) — The Core Kit ships type files, and is adopted where it fixes something.** Owner: move forward with the shared packages.
- **Type files.** MorphSight's type check refuses a package without them: the JSDoc of a package in `node_modules` isn't read, though `packages/README.md` said
  it was. `scripts/package-types.mjs` writes each server package's `index.d.ts` from its JSDoc with TypeScript (a development dependency, never installed in
  production), and a test fails when one is out of date. `admin-ui` has none: it is browser modules. Every server package goes up one patch version.
- **`stripe`: `createPreview` is a read.** TatamiWay's own wrapper already treats it as one; the package would have refused the call for want of an idempotency key.
- **The order**, each one on the owner's go: the `ops` health check on all three platforms (small, and it proves the way a package reaches each stack); then
  `stripe` on MorphSight; then `domains` on Restful. These two close gaps D17 found.
- **The rest stays as it is on the three platforms.** Swapping code that works and is tested puts live users at risk for nothing they'd notice. A package is taken
  when that code changes anyway. New platforms start on the whole kit.

**D49 (2026-12-28) — The platform template lives here, in `template/`, and a script makes a platform from it.** Owner: move forward with the template for launching the next platform.
- **A folder and a generator, not a second repository.** Here it is tested against the kit's current packages on every pull request, so it can't fall behind unnoticed. A platform
  made from it is its own repository with pinned package tags. How to: `docs/NEW-PLATFORM.md`.
- **Tenants are kept apart by the database, not by remembering to filter.** Each statement runs as a role that can't skip row-level security, with the tenant set for that one
  transaction. The kit's packages leave this to the platform; the existing platforms' versions are tied to their own stacks.
- **The browser never holds a token.** Sign-in goes through the platform's own server into HttpOnly cookies, so no Supabase redirect address is needed per tenant domain. This differs from
  `PLATFORM-STANDARD.md` §3 and §4, which assume one.
- **Left out on purpose,** and listed in every new platform: billing pages (the pricing model is each platform's decision), an authenticator code for its console, a support sign-in
  link, a privacy page and social marketing.
- No existing platform changes, and nothing is created on GitHub, Render or Supabase until the owner names the next platform.

**D50 (2026-12-28) — MorphSight's names for visits and admin activity.** Owner: move forward with visit tracking for MorphSight.
- Stores send inquiries and purchase requests as outcomes, animals as items; morphsight.net sends store-build requests and messages. `order_placed` reads **Purchase requests** for
  MorphSight, because that is what the button there sends: nothing is paid online.
- Most of MorphSight's pages open without a new document, so its own small counter sends each page change and marks only the first as an arrival, in the package's wire format.
  `browser.js` still fits platforms whose pages load one at a time.
- Its switches are per store in its own console, off for every store and in no plan. Nothing here changes how counts are kept, and OwnHealth stays refused.

**D51 (2026-12-28) — A logo may be bigger than a page.** Owner: a MorphSight store's logo "is not loading" on Traffic; its initials showed instead.
- Its page names its logo properly, but pictures shared a web page's 2 MB limit, while MorphSight accepts logos of up to 5 MB. **[Corrected by D53, the same day: size was not the cause.]** That is the likely cause, not a proven one: the
  file couldn't be measured from where this was built. Pictures now have their own 8 MB limit; the kept copy is still a 192 px tile, and pages stay at 2 MB.
- A failed look is tried again after an hour instead of a day, so a fixed logo shows up the same morning. The last good picture still stays meanwhile.
- When a logo is missing, the tenant's panel says why. Anything over a limit used to be reported as a dropped connection; now it says it is too large.

**D52 (2026-12-28) — OwnHealth keeps Talk to us, and its Ask button is removed.** Owner, on seeing both: "would this be redundant?", then chose to remove it.
- OwnHealth already had a two-way conversation with its team, answered in the app. The Ask button added a second form, answered by email, for the same people.
- So `docs/UI-UX-STANDARD.md` §2.13 is met by an existing conversation where there is one. The other three platforms had none and keep Ask.

**D53 (2026-12-28) — A logo in the tenant's own folder is the tenant's, even when it is the platform's file.** Owner: the MorphSight store still showed initials after D51.
- The console said why: "the home page shows only the platform's own icon". The store had uploaded the same mark MorphSight itself uses, and D43 refuses any
  picture with the same bytes as the platform's.
- A platform files a tenant's uploads under the tenant's id. A picture whose address has that id as a folder is what the tenant chose, so it is kept. The platform's
  own icon at any other address is still refused. Only a UUID counts, because a short id could be part of any address.
- D51 stays: logos over 2 MB would have failed for another tenant.

**D54 (2026-12-29) — The kit's frame meets the UI/UX standard, and a new platform's list covers Meta and Google.** Owner, on the template: "I just want to make sure that that is in place", and
"are those things that we should have prepared ahead of time?"
- It was not all in place. `admin-ui` came before the frame rules of D23, so it had no folding menu (§2.6) and no header band with the page's icon (§2.3, §2.4). Now it has both, as the
  console does, in 0.3.0. No existing platform uses the package, so nothing live changes.
- Also added: `onReturn`, which reads a page again after a minute away unless the person is in the middle of something (§7.1); a return address named `redirect` (§2.11); and, in the template, each
  tenant's own home-screen icon and name (§6.7).
- A test reads the kit's frame the way one reads the console's, and the browser checks drive it, so a rule can't be missed quietly again.
- Meta's company check is done once and Google's key is shared, so neither holds up a launch. A platform's own Meta app and review come after it can really post. The template carries the steps, not the
  screens: those are copied from TatamiWay when a platform wants them.
- Still not in the template: pull to refresh (§7.2), only for an app that opens without the browser, which its staff area doesn't.

**D55 (2026-12-30) — Google Business Profile runs through SimplexCore, on one Google Cloud project.** Owner: "a centralized Google API under the SimplexIT company that allows all of my platforms and
subsequent tenants to connect through to manage their own google profile", then, once Google had approved it, to proceed. The design is `docs/GOOGLE-DESIGN.md`.
- Built like Meta's connection (D31): the platform's server asks, the person agrees on Google's screen, the platform confirms who came back, and the permission is sealed here and never leaves.
- One project and one sign-in for every platform, unlike Meta's app each, because Google approves a project once and its approval is for the company.
- Nothing shows on Google without `approved: true` from the platform. That is what the application to Google said, and what Google's policy asks.
- Reviews and hours pass through and are never kept; the little Google tells us that is kept goes at 28 days.
- Reviews use the established v4 API, because the newer Reviews API is v1alpha.
- Disconnecting takes Google's permission back only when no other tenant relies on the same Google account, because Google's permission is one per person for the whole project.
- No scheduling here: a platform holds an approved post until its time.
- No platform changes with this. It is off until the owner sets its keys, and has only been tried against a stand-in for Google.
- **[Added 2026-12-30:** `GET /reviews/<id>` reads one review again, so a platform can look once more before a reply goes. Restful and TatamiWay are being connected, for every tenant (owner, 29 December).**]**
