# SimplexCore — architecture

Last updated: 2026-12-19 (Phase 1, watch-only control plane; Phase 1b, alerts).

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
          Restful · TatamiWay · MorphSight · OwnHealth   Restful · TatamiWay · MorphSight  (never OwnHealth)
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
| `console/` | Pages: Overview, Tenants, Domains, Activity, Platforms, sign-in; `js/` shell, nav, dialogs, icons |
| `setup/<platform>.sql` | What the owner runs in a platform's database to let SimplexCore read it |
| `scripts/` | `migrate.js`, `grant-operator.js`, `dev-db.sh` |

## 3. Data (schema `core`, migration 0001)
- `operators`, `sessions` (sha256 of the token), `login_attempts` — the people who can open the console.
- `products` — one row per platform: key, name, base and health URLs, `data_scope` (`directory` | `health_only`; a health-only product is never read even if an address is set), enabled.
  Seeded with the four platforms; OwnHealth is `health_only`.
- `health_checks` (30 days) and `product_status` (state, streak, last ok, last failure).
- `collector_runs` — one row per product and collector: `not_configured` | `ok` | `failed`, when, why.
- `tenants`, `domains` — the last good copy of each platform's directory; `gone_at` marks one that disappeared.
- `activity_daily` — per product per day: accounts, new in 30 days, signed in within 1, 7 and 30 days.
- `audit_log` — every operator action with `{from, to}`.
- `alerts` (migration 0002) — the email outbox: kind (`down`, `recovered`, `read_failing`, `read_recovered`, `test`),
  state (`pending`, `sent`, `failed` after 5 tries, `not_configured`), attempts, last error. `collector_runs` gained
  `failing_since` and `alerted_at`.
- `heartbeat` — written by `/healthz` so the health check proves writes work.

## 4. API (all JSON; everything under `/api` except `/api/auth/*` needs a full session)
| Route | What |
|---|---|
| `POST /api/auth/login` | Email + password. Answers `next: 'enroll'` (with QR) or `next: 'code'` |
| `POST /api/auth/code` | The authenticator code; upgrades the session to full |
| `POST /api/auth/logout`, `GET /api/auth/me` | |
| `POST /api/auth/password` | Change your own password: current one, new one (12+). Other devices are signed out; audited |
| `GET /api/overview` | Products with status, 24 h pass rate, counts, collector state, attention items |
| `GET /api/products/:key/checks` | Recent health checks |
| `PATCH /api/products/:key` | Health URL, base URL, watched on/off (audited) |
| `GET /api/tenants`, `/api/domains`, `/api/activity`, `/api/audit` | Directory, domains, sign-in counts, change log |
| `GET /api/alerts` | Whether alerts are set up, who they go to (never the key), the last 50 |
| `POST /api/alerts/test` | Sends a test alert now; 409 when not set up, 502 with Resend's reason when refused (audited) |
| `GET /healthz` | 200 only when the database reads and writes |

## 5. How a platform is read
- **Health:** `GET` the platform's health URL every 60 s, 10 s timeout. Up under 3 s, slow over it; one or two failures
  in a row is degraded, three is down.
- **Directory and activity:** every 15 min, for a product with `data_scope = 'directory'` and `SXC_READER_<KEY>` set, open a
  read-only transaction with a 15 s timeout and read `simplexcore.tenants`, `.domains`, `.activity`. All three land
  in one transaction on our side or none do. A failed read keeps the last good copy and says why, with any connection
  string redacted.
- Each tick takes a Postgres advisory lock, so two instances never double-poll.

## 5b. Alerts
A platform reaching **down** (3 failed checks in a row) or recovering from it, and a data read failing for an hour or
working again after that, each write one row to `core.alerts` in the same transaction as the change. After each tick
`sendPending` posts it to Resend with `simplexcore-alert-<id>` as the idempotency key, so a retry never sends twice.
Degraded alone (one or two failed checks) emails nobody. Without the three alert variables, rows are kept as
`not_configured` and nothing is called.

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
| `NODE_ENV=production` | Secure cookies, HSTS |

## 7. Security
Strict CSP (no inline script or style), `X-Frame-Options: DENY`, `noindex`, HSTS in production. Sign-in rate limits:
5 failures per email and 20 per IP in 15 minutes. See `CLAUDE.md`.

## 8. Tests
`npm test`: unit (health, attention, directory, auth including RFC 6238 vectors) and static guards. `npm run test:db`:
migrations, the three setup scripts against fixture platform databases (the reader can read the views and nothing
else), the monitor, sign-in, CSRF, audit and lockout.

## 9. Known gaps
- The four health URLs are the expected ones and are not yet confirmed against production.
- "Signed in" counts come from Supabase's `last_sign_in_at`, which only moves on a fresh sign-in, so people who stay
  signed in are undercounted.
- Alerts are email only; SMS is not built.
