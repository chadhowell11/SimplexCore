# Roadmap

The full plan and its reasoning: https://claude.ai/artifact/WZzEtmwdFDE887VYg8Z84E. Every phase below is read-only
toward the platforms until the owner approves a change to a named platform (D1).

## Phase 1 — watch (built, this repository)
Health and uptime for all four platforms; tenants, domains and sign-in counts for the three that allow it; one console
with authenticator sign-in. See `ARCHITECTURE.md`.

## Phase 1b — tell me when something breaks (built, D9)
Email to the owner when a platform goes down or recovers, or a data read has failed for an hour or recovers. SMS later.

## Phase 2 — shared services the platforms call
Services that live in SimplexCore once and that each platform calls instead of keeping its own copy. Each is adopted by
one platform at a time, behind that platform's own switch, only with the owner's go-ahead for that platform.

### 2a. Presence Score as a service (owner request, 2026-12-19, D7; engine built, D11, D12)
**Built (D11):** the engine, three industry profiles, detection, the console page, the approval gate and the feed, with
exact parity with Restful's restaurant scores (D12); the social deep-dive per industry (D14) and monthly rescans with
an optional auto-approve (D15); the printed one-pager and the kickoff report with its social strategy, in the brand of
the platform selling (Restful, TatamiWay or SimplexIT, D24); baselines brought in from Restful and a rescan schedule per
business (D37); platforms can ask for a scan (D38). **In progress, approved 24 Dec:** Restful reads the feed, asks here for its demo
and sign-up scans, and then its own scanner is removed. TatamiWay's page for dojos is built (D44), off until its key is set. **Next:** MorphSight's profile and page.

**Today:** Restful has it (`lib/presence.js`, `lib/logic/presenceScore.js`, `presenceSite.js`, `presenceStrategy.js`,
`presence-social.js`; console pages Presence scan and kickoff; D330, D335, D341). It scores a restaurant out of 100 on
four pillars (Found, Trusted, Chosen, Active), 30 checks, from Google Places, PageSpeed, the website itself, an AI
design grade from PageSpeed's screenshots, and its social posts. Its rules are good and worth keeping as they are:
couldn't-check is never a fail, no dollar figure, a versioned rubric, competitors by a stated rule, Google details not
kept past 30 days, AI spend reserved against a budget.

**What is restaurant-specific** and becomes an *industry profile* instead:
- the searches a nearby customer would make ("best {cuisine} in {area}" becomes "{service} near {area}" with the
  industry's own words),
- the "storefront" checks (menu as a page, order or book directly) become the industry's key action (book a class,
  request a quote, view the catalogue, book an appointment),
- the schema.org types Google should see (Restaurant becomes SportsActivityLocation, PetStore, MedicalBusiness…),
- the eight design-grade questions and the pillar weights.

**Shape:**
- **Industry detection.** From Google's place types and the site's own schema.org data, mapped to a profile; the
  operator confirms or picks one before the score is final. An unknown industry uses a general profile and says so.
- **Profiles as data, not code.** A profile is a versioned record (terms, key actions, schema types, design questions,
  weights). The rubric version and the profile version are both kept on every scan, so a trend never jumps because the
  rules changed.
- **One engine in SimplexCore.** Scan any company from the console (sales prospecting for any industry), keep
  baselines and a monthly trend, print the one-pager branded for whichever platform is selling.
- **Feeding the platforms.** A platform tenant is linked to a company in SimplexCore. A scan is a draft until the owner
  approves it; only an approved scan is published to the platform, which shows it to that tenant. The platform reads it
  through a signed, read-only call (or receives it), never by SimplexCore writing to the platform's database.
- **Keys and budget** (Google, PageSpeed, the model) live once in SimplexCore, with one monthly budget per use.

**Migration:** build it in SimplexCore with Restful's restaurant rules as the first profile and check that it scores
the same restaurants within a point of Restful's own engine. Only then, with the owner's go-ahead, switch Restful's
console to call it and retire Restful's copy. TatamiWay (dojos) and MorphSight (breeders) get profiles next.

### 2c. Telemetry: website visits, item interest and admin use (SimplexCore's side built, D27)
`docs/TELEMETRY-DESIGN.md`: the collector, daily counts, reports, the Traffic page, Results beside the Presence Score and
the `@simplexit/telemetry` package. Restful and TatamiWay (D44) are built to send; each starts when its key is set. **Next:** the owner's keys
(`docs/OWNER-STEPS.md` §7 and §9), one restaurant and one dojo first, then MorphSight.

### 2d. Facebook and Instagram through SimplexCore (built, D31; Restful's showroom and TatamiWay's dojos can use it)
`docs/META-DESIGN.md`: one connection service for every platform, through a shared Meta app or one each, in place of each tenant's Zapier account,
with what it adds and what each option needs from Meta. **Next:** the owner's Meta steps (`docs/OWNER-STEPS.md` §8), then the
pilot on Restful's showroom (its D404) and App Review (`docs/META-APP-REVIEW.md`). TatamiWay repeats it with its own app (§9, D44).

### 2g. Google Business Profile through SimplexCore (built, D55; off until its keys are set)
`docs/GOOGLE-DESIGN.md`: reviews and replies, posts, photos and hours for every platform's tenants, through one Google Cloud project. **Next:** the owner's steps
(`docs/OWNER-STEPS.md` §13), a first connection on one of the owner's own profiles, one try from an outside Google account, then Restful and TatamiWay, each when the owner says so.

### 2e. Social marketing on every platform (standard written, D46)
`docs/SOCIAL-STANDARD.md`. Restful has it; TatamiWay is being brought level, in the TatamiWay repository. MorphSight waits for the owner's go.

### 2f. Ask <platform> in every tenant's admin (standard written, D47)
`docs/UI-UX-STANDARD.md` §2.13 and §8.5. Built on Restful (its D409) and TatamiWay (its PR 240).
MorphSight has it (its PR 161). OwnHealth uses its own **Talk to us** instead (D52).

### 2b. Others in the plan
Domains and TLS status, transactional email, billing events, AI budget and keys — in the order the plan
doc sets out.

## Standards — UI/UX (written, D13)
`docs/UI-UX-STANDARD.md`: navigation, icons, no emoji, layout, wrapping, phones and the home-screen app, refresh,
feedback, theme and testing, each rule with its source. SimplexCore's own console meets it (D16). **Next:** close each platform's gaps in §13 one at a time with the owner's go-ahead,
and ship the shared front-end pieces it names as part of the Core Kit's admin UI.

## Phase 3 — Core Kit and the platform template
Shared packages (tenancy, feature switches, Stripe, email, domains, health, admin UI) and a starter repository, so a new
client platform starts with all of it working and is watched by SimplexCore from its first deploy.

### 3a. Core Kit packages (built, D17)
`packages/`: tenancy, features, stripe, email, domains, ops, audit, guards, admin-ui, with tests, SQL and a drift table
per platform (`packages/README.md`). Published as git tags (D18), with type files for MorphSight (D48). Restful, TatamiWay and
MorphSight use `telemetry`. **In order, on the owner's call** (§6 of `docs/OWNER-STEPS.md`), in this order (D48): the `ops` health check on all three platforms
(live 28 Dec), `domains` on Restful and `stripe` on MorphSight (both live 28 Dec). The rest is for new platforms, or for when that code changes anyway.

### 3b. The platform template (built, D49)
`template/` and `scripts/new-platform.mjs`; how to use them is `docs/NEW-PLATFORM.md`. **Next, the owner's call:** the first platform to make from it.
Later, once a platform needs them: billing pages for the model it picks, and an authenticator code for its console.

