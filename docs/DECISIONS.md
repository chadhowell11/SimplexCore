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
