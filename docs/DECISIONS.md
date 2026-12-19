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
URL and nothing else: no setup script, no reader, no counts.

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
