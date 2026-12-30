# SimplexCore — architecture

Last updated: 2026-12-19 (Phase 1, watch-only control plane; Phase 1b, alerts; Phase 2a, the shared Presence Score).

## 1. What it is
One service and one console where the owner watches every SimplexIT platform: is it up, which tenants and domains it
has, and how many people sign in. Phase 1 only **reads**; it never changes a platform (see `CLAUDE.md`). The wider plan
(control plane, Core Kit packages, platform template) is https://claude.ai/artifact/WZzEtmwdFDE887VYg8Z84E and
`docs/ROADMAP.md`.

```
              ┌──────────── SimplexCore (Render web service) ────────────┐
 operator ──▶ │ console/ (static)  ──▶  /api/*  ──▶  core.* (own Postgres) │
   (MFA)      │                         ▲                                 │
              │ monitor: health every 60 s, collectors every 15 min       │
              └───────┬──────────────────────────────┬────────────────────┘
                      │ HTTPS GET health URL          │ read-only SQL (simplexcore_reader)
          Restful · TatamiWay · MorphSight · OwnHealth   Restful · TatamiWay · MorphSight · OwnHealth (counts only)
```

## 2. Stack and layout
Node 22, Express 5, ESM, `pg`. No build step; the console is vanilla ES modules.

| Path | What |
|---|---|
| `server.js` | Boot: requires `SXC_DATABASE_URL`, runs migrations (exits if they fail), listens, starts the monitor |
| `app.js` | `createApp()`: security headers and CSP, `/healthz`, `/robots.txt`, `/api/auth`, `/api`, static console |
| `lib/env.js` | The only reader of `SXC_*` |
| `lib/db.js` | The only `pg` client factory: `corePool()`, `readerPool(key)`, `readOnly(pool, fn)` |
| `lib/monitor.js` | Health probes, collectors, pruning, the advisory-lock ticks |
| `lib/alerts.js` | The alert outbox: `enqueue` inside the change's transaction, `sendPending` through Resend |
| `lib/logic/` | Pure rules: `health.js` (states), `attention.js` (what needs the owner), `alerts.js` (when to email, and the words), `directory.js` (normalising reads) |
| `lib/auth/` | `password.js` (scrypt), `totp.js` (RFC 6238, sealed secrets), `session.js` (cookies, guards) |
| `lib/audit.js`, `lib/errors.js` | Audit log writer; `HttpError` and the JSON error handler |
| `routes/auth.js`, `routes/api.js` | Sign-in; the operator API |
| `routes/presence.js`, `routes/feed.js` | The Presence Score's operator API; the read-only feed platforms call (§5c) |
| `routes/collect.js`, `routes/traffic.js`, `lib/telemetry-store.js`, `lib/logic/telemetry/` | Telemetry (§5e, D27): where platforms send counts; the operator API; the rows; the pure rules (`rows.js` what is kept, `report.js` what is said, `names.js` each platform's words) |
| `lib/meta.js`, `lib/meta-store.js`, `lib/logic/meta-post.js`, `routes/meta.js`, `routes/meta-admin.js` | Facebook and Instagram (§5f, D31): the only file that calls Meta; connections, posts and forgetting; the pure rules; Meta's and the platforms' addresses; the operator API |
| `lib/google-business.js`, `lib/google-store.js`, `lib/logic/google-post.js`, `routes/google.js`, `routes/google-admin.js` | Google Business Profile (§5i, D55): the only file that calls it or Google's sign-in; connections, posts and forgetting; the pure rules; the platforms' addresses; the operator API |
| `lib/return-address.js` | A tenant's own live address, for coming back from Meta or Google |
| `lib/presence.js` | The only file that calls Google for the Presence Score (Places API New, PageSpeed) and asks for the design grade |
| `lib/presence-store.js` | Companies, scans (draft, approved, withdrawn), baselines, tenant links, Google-detail pruning |
| `lib/ai.js` | The only file that imports the Anthropic SDK; every call reserved against a monthly budget first |
| `lib/site-fetch.js` | Fetches a business's home page: no private addresses, 4 redirects, 2 MB, 8 s |
| `lib/logic/presence/` | Pure: `profiles.js` (the industry profiles), `industry.js` (detection), `site.js` (reading a page), `score.js` (the rubric), `assemble.js` (facts) |
| `console/` | Pages: Overview, Tenants, Domains, Presence, Traffic, Meta, Google, Activity, Platforms, sign-in; `js/` shell, nav, dialogs, icons; `js/head.js` (theme and folded sidebar before first paint); `js/shell.js` `initPage()` builds the frame: brand row with the fold button, the 64 px rail, and the page header band with its icon tile and tabs slot (D23); `manifest.webmanifest`, the black-on-black home-screen PNGs and header tile (D35, D36; the SimplexIT mark, source in `docs/brand/`) made by `scripts/make-icons.mjs` (D16); `favicon.svg` (light and dark in one) with `favicon-light.png` / `favicon-dark.png` behind it, from the same script (D26) |
| `setup/<platform>.sql` | What the owner runs in a platform's database to let SimplexCore read it |
| `scripts/` | `migrate.js`, `grant-operator.js`, `dev-db.sh`, `presence-parity.mjs` (compares with Restful's engine, D12), `probe-admin-ui.mjs` (drives the kit's admin shell, D17), `package-tags.sh` (the kit's release tags, D18) |
| `packages/` | The Core Kit (§5d, D17): `@simplexit/*` packages for the platforms. The console does not import them. |
| `template/`, `scripts/new-platform.mjs`, `scripts/test-template.mjs` | The platform template (§5h, D49): a runnable platform named Exampleco, the script that makes a real one from it, and its test. Nothing here runs it in production. |

## 3. Data (schema `core`, migration 0001)
- `operators` (with `codes_off_at`, D19), `sessions` (sha256 of the token; `idle_secs` for a long one),
  `trusted_devices` (remembered browsers, sha256 of the `sxc_device` token, 30 days), `login_attempts` — the people
  who can open the console.
- `products` — one row per platform: key, name, base and health URLs, `data_scope` (`directory` | `activity_only` | `health_only`; an activity-only product is read for its one row of counts
  and nothing else, a health-only product is never read even if an address is set), enabled.
  Seeded with the four platforms; OwnHealth is `activity_only` since migration 0006 (D21; it was `health_only`, D3).
- `health_checks` (30 days) and `product_status` (state, streak, last ok, last failure).
- `collector_runs` — one row per product and collector: `not_configured` | `ok` | `failed`, when, why.
- `tenants`, `domains` — the last good copy of each platform's directory; `gone_at` marks one that disappeared.
- `activity_daily` — per product per day: accounts, new in 30 days, signed in within 1, 7 and 30 days.
- `audit_log` — every operator action with `{from, to}`.
- Migration 0008 (D31): `meta_connects` (one attempt, hashed state and code), `meta_connections` (sealed tokens, the Page),
  `meta_posts` (an outcome and a fingerprint, never words), `meta_deletions` (a code and how much, never who).
- Migration 0016 (D55): `google_connects`, `google_connections` (a sealed permission, the profile), `google_posts` (an outcome and a fingerprint). No reviews, replies or words.
- `alerts` (migration 0002) — the email outbox: kind (`down`, `recovered`, `read_failing`, `read_recovered`, `test`),
  state (`pending`, `sent`, `failed` after 5 tries, `not_configured`), attempts, last error. `collector_runs` gained
  `failing_since` and `alerted_at`.
- `heartbeat` — written by `/healthz` so the health check proves writes work.
- Migration 0003 (the Presence Score): `companies` (any business; found again by its Google listing or its website's
  host), `presence_scans` (status `draft` | `approved` | `withdrawn`, the rubric, profile and profile versions, how the
  industry was decided, score, facts and result as JSON, `is_baseline`, who approved or withdrew and why,
  `google_pruned_at`), `company_links` (platform + tenant id to a company; never a health-only platform), `ai_usage`
  (each model call's reservation and real cost, per purpose and month).
- Migration 0004 (D14, D15): `presence_social` (one reading of a company's last 90 days of Facebook posts: `kickoff` or
  `recheck`, the same draft/approved/withdrawn gate as a scan, rubric and profile versions, followers, score, parts,
  checks, the mix, the three best posts, a slim list of posts without their words, the export's columns and the AI's
  state; the export itself is never kept; `through_day`, the last day read, migration 0011, null for the day it was made) and `companies.auto_approve_monthly` (the operator's choice, per company).
- Migration 0007 (D27): `telemetry_daily` (counts per tenant, day, event and dimensions; `surface` site or admin, `role`
  only on admin), `telemetry_batches` (ids already applied, kept 48 hours), `telemetry_days` (a finished day per tenant and
  the platform's own totals), `telemetry_items` (item names, and the last day one couldn't be ordered online).

## 4. API (all JSON; everything under `/api` except `/api/auth/*` needs a full session)
| Route | What |
|---|---|
| `POST /api/auth/login` | Email + password (+ `remember`). Answers `next: 'enroll'` (with QR), `next: 'code'`, or `next: 'done'` on a remembered device or with codes off (D19) |
| `POST /api/auth/code` | The authenticator code (+ `remember`: a 30-day session and the device cookie); upgrades the session to full |
| `POST /api/auth/logout`, `GET /api/auth/me` | |
| `POST /api/auth/password` | Change your own password: current one, new one (12+). Other devices are signed out and forgotten; audited |
| `GET /api/auth/security`, `POST /api/auth/codes`, `POST /api/auth/devices/forget` | Sign-in settings (D19): codes on/off (off needs the password and a code, on the password; audited `{from, to}`), remembered devices |
| `GET /api/overview` | Products with status, 24 h pass rate, counts, collector state, attention items |
| `GET /api/products/:key/checks` | Recent health checks |
| `PATCH /api/products/:key` | Health URL, base URL, watched on/off (audited) |
| `GET /api/tenants`, `/api/domains`, `/api/activity`, `/api/audit` | Directory, domains, sign-in counts, change log |
| `GET /api/alerts` | Whether alerts are set up, who they go to (never the key), the last 50 |
| `POST /api/alerts/test` | Sends a test alert now; 409 when not set up, 502 with Resend's reason when refused (audited) |
| `GET /api/presence/status` | What's connected (Google, design grade), this month's design spend, the industries |
| `GET /api/presence/find?q=` | Google's matches for a typed name, each with the industry it looks like |
| `POST /api/presence/scans` | Scan `{placeId | website, industry?}` (industry omitted or `detect`: detected). Saved as a draft. One at a time (409) |
| `GET /api/presence/scans`, `/scans/:id` | The list; one scan with its rubric, its tenant links and the comparison with the baseline |
| `POST /api/presence/scans/:id/approve`, `/withdraw` `{reason}`, `/baseline`, `/unbaseline` | Conditional on the current status (409), audited |
| `GET /api/presence/scans/:id/report?brand=`, `/companies/:id/kickoff?brand=` | The printed one-pager and kickoff report (D24), in a seller's brand (§5c); read-only |
| `PUT`, `DELETE /api/presence/links/:product/:tenant` `{companyId}` | Which company a platform tenant is (audited; 409 for a health-only platform). The console picks the tenant from `GET /api/tenants` (D20, `console/js/tenant-choices.js`), or takes a typed id when the list can't be read |
| `GET /api/presence/imports`, `POST /api/presence/imports/:tenant` `{replace?}` | Restful's own baselines (D37): the list with its read state (`read`, `not_configured`, `needs_setup`, `failed`), and bringing one in (409 `BASELINE_EXISTS` until `replace`, `ALREADY_IMPORTED`, `IMPORT_REFUSED`) |
| `PUT /api/presence/companies/:id/schedule` `{every}` | How often it is scanned again: `off`, `weekly`, `monthly`, `quarterly` (D37) |
| `GET /feed/v1/presence/:product/:tenant` | For platforms, not operators: `Authorization: Bearer <SXC_FEED_KEY_<PRODUCT>>` (§5c) |
| `POST /feed/v1/presence/:product/requests` `{ref, kind, name, city?, website?, tenant_id?}` | A platform asks for a scan (D38), same key, checked before the body is read: 202 kept, 200 already had that `ref`, 429 past 60 a day |
| `GET /api/presence/requests`, `POST /api/presence/requests/:id/retry` | Requests still waiting or failed, and putting a failed one back in line (audited) |
| `GET /feed/v1/traffic/:product/:tenant?days=` | For platforms, with `SXC_TRAFFIC_KEY_<PRODUCT>`: one tenant's website report, never admin use (§5e) |
| `POST /collect/v1/counts/:product`, `PUT /collect/v1/days/:product/:day` | For platforms, same key, checked before the body is read: a batch of counts (202, or 200 for a repeat); a finished day's totals (§5e) |
| `GET /api/traffic?days=&product=`, `/api/traffic/tenant/:product/:tenant`, `/api/traffic/admin/:product`, `/api/traffic/results/:company` | Every counted website; one in full; admin use; Results beside a company's Presence Score |
| `/meta/v1/:product/:tenant/*` | For platforms, with `SXC_META_KEY_<PRODUCT>`: connect (back to one of the tenant's live domains, or `<slug>.<platform's domain>`, D44), choose a Page, post, change, disconnect (§5f; the calls are listed in `docs/META-DESIGN.md` §4) |
| `GET /meta/callback`, `POST /meta/deauthorize`, `POST /meta/data-deletion`, `GET /meta/deletion/:code` | Browsers back from Meta (a one-time state), and Meta's own signed calls |
| `GET /api/meta`, `POST /api/meta/disconnect` `{product, tenant}` | Setup by name, connections, posts of 30 days that need a look; Disconnect is audited |
| `/gbp/v1/:product/:tenant/*` | For platforms, with `SXC_GBP_KEY_<PRODUCT>`: connect, choose a profile, reviews and replies, hours, posts and photos (§5i; the calls are in `docs/GOOGLE-DESIGN.md` §4) |
| `GET /gbp/callback` | Browsers back from Google (a one-time state) |
| `GET /api/google`, `POST /api/google/disconnect` `{product, tenant}` | Setup by name, connections, posts that need a look; Disconnect is audited |
| `GET /healthz` | 200 only when the database reads and writes |

## 5. How a platform is read
- **Health:** `GET` the platform's health URL every 60 s, 10 s timeout. Up under 3 s, slow over it; one or two failures
  in a row is degraded, three is down.
- **Directory and activity:** every 15 min, for a product with `data_scope = 'directory'` and `SXC_READER_<KEY>` set, open a
  read-only transaction with a 15 s timeout and read `simplexcore.tenants`, `.domains`, `.activity`. All three land
  in one transaction on our side or none do. A failed read keeps the last good copy and says why, with any connection
  string redacted.
- **Activity only (OwnHealth, D21):** a product with `data_scope = 'activity_only'` is read the same way for
  `simplexcore.activity` alone; its tenants and domains are never asked for, and no `directory` run is recorded.
  `setup/ownhealth.sql` makes that view the only thing the role can read: one row of five counts over `public.users`
  (active = the later of the last sign-in and the `lastActiveAt` visit stamp), nothing from the store or lab data. A
  static guard (`guards.test.js`) holds the script to counts only, with controls.
- Each tick takes a Postgres advisory lock, so two instances never double-poll.

## 5b. Alerts
A platform reaching **down** (3 failed checks in a row) or recovering from it, and a data read failing for an hour or
working again after that, each write one row to `core.alerts` in the same transaction as the change. After each tick
`sendPending` posts it to Resend with `simplexcore-alert-<id>` as the idempotency key, so a retry never sends twice.
Degraded alone (one or two failed checks) emails nobody. Without the three alert variables, rows are kept as
`not_configured` and nothing is called.

## 5c. The Presence Score (D11, D12)
A business's online presence out of 100 on four pillars (Found, Trusted, Chosen, Active), ported from Restful's
Presence Score (its D330, D335, D343) and made to work for any industry.

- **Industry profiles** (`lib/logic/presence/profiles.js`) are data: the words a customer searches with and the five
  local searches, what counts as the "offer" (a menu, a class schedule, a services page) and the "key action" (order,
  book a trial, book or ask for a quote), the vocabulary read on the page, the pillar and check weights, and the eight
  design-grade questions. Three today: `restaurant` (Restful's rules exactly), `martial_arts`, and `general` (any other
  business; its search word is Google's own name for the business type). A check worth 0 in a profile is left out.
  Every scan stores the rubric version and the profile and its version; scans are compared only like for like.
- **Industry detection** (`industry.js`): Google's primary type (high confidence), then the business's name, Google's
  other types and the page's schema.org types (medium), then the page's title and heading (low), else `general`. The
  operator can pick the industry before a scan or scan again as another.
- **A scan** (`collectPresence`): Google's listing, the home page (guarded fetch), PageSpeed on phone and desktop, the
  five local searches (from a website alone: the listing that links to it, else the same searches near the page's own
  address, looking for the website, `search.by = 'website'`, D45), and the design grade from the screenshots by the model (`claude-opus-5-5`, structured JSON,
  server-side refusal fallback), reserved against `SXC_PRESENCE_AI_CENTS` a month. Each source that fails is a state
  with why (`not_configured`, `off`, `unreachable`, `budget`…); its checks are "not checked", never a fail, and a scan
  with under 40 checkable points has no score.
- **Approval gate.** Every scan is a draft. Only an operator's approval lets a platform see it; a withdrawal (with a
  reason) takes it back out. Every step is audited.
- **The feed.** A platform reads `GET /feed/v1/presence/<product>/<tenant>` with its own key. No key set: 404, the
  feed is off. It returns the linked company's latest approved scan (score, pillars, checks, top five fixes) and its
  approved baseline with the comparison; never drafts or withdrawn scans, and of the facts only the site read, the
  address and the local searches (who is ahead by name, never an id). It also says when the next scan is (D38).
  SimplexCore never calls a platform.
- **Scans a platform asks for** (D38, `lib/presence-requests.js`, `lib/logic/presence/request.js`, migration 0010). A demo
  request or a sign-up is kept in `core.presence_requests` and answered at once; the monitor scans what is waiting every
  minute, one at a time under its own lock. The result is a draft (`source 'request'`). A sign-up is scanned by its website alone,
  linked to its tenant, and made the baseline unless the business has one. A failure is tried again after 5 minutes and an
  hour, then shows under **Asked for by the platforms** with why and **Try again**.
- **Google's terms.** After 30 days a scan keeps only Google's ids; its Google checks keep their result with the words
  replaced (`pruneGoogleDetails`, hourly with the monitor's pruning).
- **Social posts** (D14, `lib/presence-social.js`, `lib/logic/presence/social.js`). An operator uploads a company's
  Meta Business Suite export (CSV, last 90 days, at most 120,000 characters; the upload route alone takes a 256 kB
  body) with the Page's follower count. The model sorts every post into one of the profile's categories ("shows the
  business" or "invites people in") and rates the newest 20 on four quality items (`readPosts`, purpose
  `presence_social`, its own monthly budget). Restful's Social score then scores four parts (consistency 20,
  engagement 25, content mix 35, quality 20) with the profile's words. A missing follower count, comments column or
  readable AI answer leaves its checks out, never a miss; under 40 checkable points there is no score. Kept beside the
  Presence Score, never in it. The company's first reading with a score is its kickoff (D41: an unscored or withdrawn one gives up its place) and later ones are compared with it (like
  with like only). **Last day to read** (D40) scores the 90 days up to an earlier day as if it were that day, so a kickoff
  can stop before the marketing began; a file with no posts in those days is refused. Draft until approved; the feed carries the latest approved one.
- **Baselines from Restful** (D37, `lib/presence-import.js`, `lib/logic/presence/import.js`, migration 0009). Read from
  `simplexcore.presence_baselines` (`setup/restful.sql`) and copied on an operator's press with the scan's own date, score and
  checks (`source 'import'`, `imported_product`, `imported_id`); refused when the rules differ or the points don't add up.
- **Scheduled rescans** (D15, D37, `lib/presence-rescans.js`, `lib/logic/presence/trend.js`). A company with a baseline is
  rescanned on its schedule (`companies.rescan_every`: weekly from Monday, monthly by default, quarterly or off; UTC), the way its baseline was (its listing, the baseline's industry, and its website: the linked tenant's verified primary address once it is live, D38),
  by the monitor at 09:00 UTC under its own lock. A failed rescan stays due for the next day. Each rescan is a draft,
  unless the operator ticked auto-approve for that company and it has a score. The report's **Over time** panel draws
  every scan scored the same way from the baseline on; the feed's `trend` is approved scans only.
- **Printed reports** (D24, `lib/presence-report.js`, `console/js/pages/presence-print.js`). A scan's one-pager
  (`/presence?report=<scan>`) and a business's kickoff report (`/presence?kickoff=<company>`, the Presence Score beside
  the latest Social score), each laid out to print or save as a PDF, after Restful's. They wear the brand of the
  platform selling (`lib/logic/presence/sellers.js`: Restful for restaurants, TatamiWay for martial arts schools,
  SimplexIT otherwise or when picked), with that platform's **How {platform} can help** / **starts** points that answer
  this business's biggest misses; a seller with none leaves the section out. Picked on the page; unpicked, the linked
  platform, else the industry's. Assembled from what is kept: nothing fetched or written; withdrawn records never used.
- **Parity with Restful** (D12). `scripts/presence-parity.mjs <rest-platform>` scores a seeded corpus of 1,500 pages
  and fact sets with Restful's own engine and with the restaurant profile; every score, check, point, word and fix order
  matches, and 300 search-word cases match; 600 Social cases match Restful's `socialScore.js` (D14), and on all 2,100 the Restful seller's points match Restful's
  `presenceStrategy.js` and `socialStrategy.js` (D24). `test/fixtures/presence-parity.json` and
  `presence-strategy-parity.json` keep Restful's answers so `npm test` checks parity without Restful.

## 5d. The Core Kit (D17)
Ten packages in `packages/`, for the platforms to import instead of copying each other's code. SimplexCore's own server
does not import them. `packages/README.md` is the index: which platform uses what, the per-platform drift table and how
each stack imports them. Each server package ships an `index.d.ts` generated by `scripts/package-types.mjs` (D48).

| Package | Exports (main) | SQL |
|---|---|---|
| `tenancy` | `createRegistry`, `tenantMiddleware`, `resolveHost`, `redirectFor`, `buildRegistry`, `normalizeHost`, `checkSlug`, `RESERVED_SLUGS` | none (the platform owns its tenant tables) |
| `features` | `createFeatures` → `featureOn`, `effectiveFeatures`, `changeFeatures`, `planSwitches`, `requireFeature`; `unknownFeatureNames` | none |
| `stripe` | `createStripe`, `createWebhook`, `sqlLedger`, `idempotencyKey`, `fromEnv`, `stripeCallsIn`, `billingEventOf` | `platform.stripe_events` |
| `email` | `createMailer`, `createOutbox`, `enqueue`, `verifySvix`, `suppressionFrom`, `senderFor` | `platform.email_outbox`, `platform.email_suppressions` |
| `domains` | `dnsInstructions`, `checkTxt`, `proofBody`, `checkProof`, `checkDomain`, `nextStatus`, `renderProvider`, `manualProvider` | none (the platform keeps its own domain table) |
| `ops` | `createHealth`, `errorHandler`, `HttpError`, `fromStoreError`, `securityHeaders` | `platform.health_checks` |
| `audit` | `createAudit`, `sqlInsert`, `changeDiff` | `platform.audit_log`, `platform.audit()` trigger, `platform.attach_audit()` |
| `guards` | `walk`, `runRule`, `RULES`, `envBoundary`, `importBoundary`, `constructorBoundary`, `unknownNames` | none |
| `telemetry` | `createTelemetry` → `handler`, `accept`, `outcome`, `itemsOrdered`, `adminPage`, `adminAction`, `closeDay`, `report`; `browser.js` for public pages | none |
| `admin-ui` | browser modules: `createShell` (folding sidebar, header band), `onReturn`, `createApi`, `tabs`, `withBtn`, dialogs, `h`, `icon`, `checkNav`; `css/kit.css` | none |

Rules (held by `test/static/core-kit.test.js`): no dependencies; only `node:` built-ins and the package's own files;
never `process.env`; never a database client; the admin shell keeps the rules it hands out (no native dialogs, no
`innerHTML`, no emoji, no inline script or style); every package has a README and ships its SQL.

Releases (D18): each package is a git tag `<package>-v<version>` whose root is the package folder (`git subtree split`),
made by `.github/workflows/release-packages.yml` after a merge to main; platforms install
`github:chadhowell11/SimplexCore#<package>-v<version>`. CI's last step (`scripts/package-tags.sh --check`) fails a
package that changed since its tag without a new version. Tags are never moved.

## 5e. Telemetry (D27; the design is `docs/TELEMETRY-DESIGN.md`)
A platform's server adds up its own events and sends counts. A batch's id and its counts are saved in one transaction under
a lock per platform, so a retry never counts twice. Reports cover closed days only: closed with no rows is zero, not closed
is "couldn't tell". States: `not_started`, `too_little` (under 28 full days), `ok`, `stale` (nothing closed for 48 hours).
Follow-through needs 200 visits; up or down needs 30 outcomes in each period and a difference beyond chance. Limits: 2,000
rows and 256 kB a batch, counts from three days back to tomorrow, 2,000 kinds of row per tenant per day, 25 months kept.

## 5f. Facebook and Instagram (D31; the design is `docs/META-DESIGN.md`)
A platform's server asks for a connect link, confirms who came back, and sends posts a person approved. Tokens are sealed with
`SXC_META_SEAL_KEY` and never leave. A post is claimed under the platform's own id before anything is sent. Everything up to the call
that makes it public is safe to repeat; a silent answer to that call is `unknown` and never repeated by itself. Every minute
`metaTick` finishes Instagram media being prepared and confirms scheduled posts; hourly `pruneMeta` forgets unconfirmed connects,
tenants gone 30 days and history 85 days after leaving, and checks each connection weekly.

## 5g. Tenants' logos and the console's pages (D42)
`logoTick()` (30 s after boot, then every 15 minutes) looks at up to 20 tenants whose logo was never looked for,
is a day old, failed an hour ago (D51), or whose address changed: at the tenant's own working domain, then (D43) at the address its platform gives every tenant,
`<slug>.<host of core.products.base_url>`, which needs no row in the platform's domain list. The platform's home page is read once a round for its
own pictures (`platformMarks`); a tenant's picture with the same bytes is the platform's and is never kept, unless its address has the tenant's id as a folder: the tenant uploaded it (D53). `lib/logic/logo.js` (pure) picks the candidates from the home page; `lib/site-fetch.js` fetches (a picture up to 8 MB, a page 2 MB; D51) with its
usual guards; `lib/tenant-logos.js` makes a 192 px opaque PNG (white, or dark behind a light logo) and keeps it in `core.tenant_logos`
(migration 0013) with a state: `ok`, `none` or `failed` (which keeps the last good picture). Operators read them at `GET /api/logos` (versions)
and `GET /api/logos/:product/:tenant?v=`. `GET /api/tenants/:product/:tenant` is everything known about one tenant, for the drawer.

Shared pieces in `console/js/`: `logos.js`, `initials.js`, `view-toggle.js`, `parts.js` (table, tenant cell, tiles), `drawer.js`, `domain-groups.js`,
`audit-words.js`, `account-menu.js` (D43, the account area; the Core Kit has the same file). The platforms' own marks are in `console/brand/platforms/`.

## 5h. The platform template (D49)
`template/` is a whole small platform on the Core Kit; its own `ARCHITECTURE.md` explains it. `scripts/new-platform.mjs` copies it to a new folder, swaps in the key, name, domain and settings
prefix, pins each package to its released tag, copies the standards in, and writes the migration ledger. It creates nothing outside that folder. SimplexCore's own static guards skip `template/`, which
carries its own. How to use it: `docs/NEW-PLATFORM.md`.

## 5i. Google Business Profile (D55; the design is `docs/GOOGLE-DESIGN.md`)
One Google Cloud project for every platform. A platform's server asks for a connect link, confirms who came back, lets them choose a profile, then reads reviews and sends what a person approved
(`approved: true`, or it is refused). Permissions are sealed with `SXC_GBP_SEAL_KEY` and never leave; access tokens live in memory for an hour. Reviews, replies and hours pass through and are never kept. A
post is claimed under the platform's own id before it is sent, and a silent answer is `unknown`, never repeated by itself. Every minute `googleTick` asks after posts Google is still
checking; hourly `pruneGoogle` forgets unconfirmed connects, tenants gone 30 days, and what Google told us after 28 days, and checks each connection weekly.

## 6. Environment
| Variable | What |
|---|---|
| `SXC_DATABASE_URL` | SimplexCore's own Postgres (required) |
| `SXC_TOTP_KEY` | 64 hex characters; seals authenticator secrets. Without it nobody can sign in (503) |
| `SXC_PUBLIC_ORIGIN` | The console's https address; writes from any other origin are refused |
| `SXC_MONITOR` | `off` stops all polling (kill switch) |
| `SXC_READER_RESTFUL`, `SXC_READER_TATAMIWAY`, `SXC_READER_MORPHSIGHT` | Read-only database addresses (optional) |
| `SXC_RESEND_KEY`, `SXC_ALERT_FROM`, `SXC_ALERT_TO` | Alert email through Resend; `SXC_ALERT_TO` takes several addresses, comma-separated. All three or alerts are off |
| `SXC_DATABASE_CA` | Supabase's CA certificate (PEM). When set, every database connection checks the server's certificate and any `sslmode` in an address is ignored |
| `SXC_GOOGLE_KEY` | Google Cloud key with Places API (New) and PageSpeed Insights API on. Without it: no Google listing, searches or finding by name; websites can still be scanned |
| `SXC_AI_KEY` | Anthropic API key for the design grade and reading social posts. Without it both are "not connected" and their checks aren't counted |
| `SXC_PRESENCE_AI_CENTS` | Monthly AI budget in cents (default 2500, $25), separately for the design grade and for social posts |
| `SXC_PRESENCE`, `SXC_AI` | `off` switches scans, social readings and rescans, or the model, off |
| `SXC_FEED_KEY_<PRODUCT>` | A platform's key to read its feed and ask for scans (32+ characters). Unset: that platform's feed is off |
| `SXC_TRAFFIC_KEY_<PRODUCT>` | A platform's key to send counts and read its traffic (32+ characters). Unset: telemetry is off for it. Refused for OwnHealth |
| `SXC_TELEMETRY` | `off` makes the collector answer 503 and store nothing |
| `SXC_META_APP_ID_<PRODUCT>`, `SXC_META_APP_SECRET_<PRODUCT>`, `SXC_META_CONFIG_ID_<PRODUCT>` | A platform's own Meta app and its login configuration. Without `_<PRODUCT>`: the app shared by platforms with none of their own |
| `SXC_META_SEAL_KEY` | 64 hex characters; seals Meta's tokens. Changing it means every tenant connects again |
| `SXC_META_KEY_<PRODUCT>` | A platform's key to connect tenants and post for them (32+ characters). Unset: off for it. Refused for OwnHealth |
| `SXC_META` | `off` sends nothing to Meta; disconnecting still works |
| `SXC_META_GRAPH_VERSION` | Overrides the Graph API version (default in `lib/env.js`) |
| `SXC_GBP_CLIENT_ID`, `SXC_GBP_CLIENT_SECRET` | The one OAuth client in SimplexIT's Google Cloud project |
| `SXC_GBP_SEAL_KEY` | 64 hex characters; seals Google's permissions. Changing it means every tenant connects again |
| `SXC_GBP_KEY_<PRODUCT>` | A platform's key to use Google for its tenants (32+ characters). Unset: off for it. Refused for OwnHealth |
| `SXC_GBP` | `off` sends nothing to Google Business Profile; disconnecting still works |
| `NODE_ENV=production` | Secure cookies, HSTS |

## 7. Security
Strict CSP (no inline script or style), `X-Frame-Options: DENY`, `noindex`, HSTS in production. Sign-in rate limits:
5 failures per email and 20 per IP in 15 minutes (a password or code typed in Sign-in settings counts too). Remembered
devices and codes off (D19): see `CLAUDE.md` Security. See `CLAUDE.md`.

## 8. Tests
`npm test`: unit (health, attention, directory, auth including RFC 6238 vectors, the Presence Score's parity with Restful, profiles, detection, searches, feed key) and static guards (one file for the Anthropic SDK, one for Google). `npm run test:db`:
migrations, the three setup scripts against fixture platform databases (the reader can read the views and nothing
else), the monitor, sign-in, CSRF, audit and lockout, and a Presence scan end to end against local fakes of Google,
PageSpeed, a website and the model (draft, approve, feed, withdraw, budget, pruning), a social reading through the API
(kickoff, recheck, approval, the feed, bad files, budget and off), monthly rescans (due, failure stays due,
auto-approve and its audit, the monitor's hour), and the printed reports (brands, read-only). `node
scripts/probe-presence-print.mjs` drives the printed reports in Chromium at 1280 and 390 (needs the dev Postgres). `npm test` also runs each Core Kit package's tests and
the kit's static rules; `npm run test:db` applies the kit's SQL twice and drives it (`test/db/core-kit.test.js`).
Telemetry has `test/db/telemetry.test.js` (a stand-in platform end to end) and `node scripts/probe-traffic.mjs` (Chromium).
Meta has `test/db/meta.test.js` against a stand-in (`test/helpers/fake-meta.js`) and `node scripts/probe-meta.mjs` (Chromium).
Google Business Profile has `test/unit/google-post.test.js`, `test/db/google.test.js` against a stand-in (`test/helpers/fake-google.js`) and `node scripts/probe-google.mjs` (Chromium).
The console's pages have `test/db/logos.test.js` and `node scripts/probe-console.mjs` (Chromium: every page as a list and as panels, both themes, 1280 and 390).
The template has `test/static/template.test.js` and `npm run test:template` (makes a sample platform, installs it and runs its unit, static and database tests; in CI).

## 9. Known gaps
- The four health URLs are the expected ones and are not yet confirmed against production.
- "Signed in" counts come from Supabase's `last_sign_in_at`, which only moves on a fresh sign-in, so people who stay
  signed in are undercounted.
- Alerts are email only; SMS is not built.
- Presence: the three "on the platform" checks (review replies, recent posts, fresh content) are "not checked" until a
  platform sends them. The printed reports co-brand by the business's name only (no logo: SimplexCore doesn't read a
  platform's records). MorphSight has no profile or brand yet. Restful still runs its own copy.
