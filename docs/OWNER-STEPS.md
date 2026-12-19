# Owner steps

Things only the owner can do (accounts, money, production data, DNS). In order; each says what it unlocks.

## To bring SimplexCore up
1. **Create a Supabase project for SimplexCore** (its own, not a platform's). Copy the *Session pooler* connection
   string (Project Settings > Database). This becomes `SXC_DATABASE_URL`.
2. **Create the Render web service** from this repository (`render.yaml` is the blueprint: Node, `npm ci`,
   `npm start`, health check `/healthz`). Set:
   - `SXC_DATABASE_URL` — from step 1.
   - `SXC_TOTP_KEY` — 64 hex characters. Make one with `openssl rand -hex 32` and keep a copy in your password manager:
     losing it means every operator re-enrolls their authenticator.
   - `SXC_PUBLIC_ORIGIN` — the console's address, e.g. `https://console.simplexit.com`.
   - `NODE_ENV=production`.
3. **Point the console's domain at Render** (a CNAME to the service, then add it under the service's Custom Domains).
4. **Make your operator account.** In the Render service's Shell:
   `node scripts/grant-operator.js you@yourdomain.com "Your Name"`. It prints a password once. Sign in, scan the QR
   with your authenticator app, enter the code. Then use **Change password** in the sidebar to pick one you can remember.
5. **Check the four health URLs** on the Platforms page (Edit to correct one). Expected: `restful.menu/healthz`,
   `tatamiway.com/healthz`, `morphsight.net/api/health`, `ownhealth.fit/healthz`.

At this point you have health and uptime for all four platforms. Nothing has touched them.

## Alerts by email
1. In Resend, verify a sending domain (or use one already verified for another platform) and create an API key with
   "Sending access" only.
2. On SimplexCore's Render service set `SXC_RESEND_KEY` (the key), `SXC_ALERT_FROM` (for example
   `SimplexCore <alerts@yourdomain.com>`, on the verified domain) and `SXC_ALERT_TO` (one or more addresses,
   comma-separated).
3. After the deploy, open **Platforms** and press **Send a test alert**. If Resend refuses it, the page says why.

## Checking the database certificate
1. In Supabase: **Project Settings > Database > SSL Configuration > Download certificate**.
2. Open the file in a text editor, copy everything including the `-----BEGIN CERTIFICATE-----` and
   `-----END CERTIFICATE-----` lines, and paste it as `SXC_DATABASE_CA` on Render.
3. Save and deploy. If the deploy fails with a certificate error, delete `SXC_DATABASE_CA` and redeploy (the previous
   version stays live meanwhile), then tell Claude what the log said.
4. Once it is up, the `?sslmode=no-verify` on `SXC_DATABASE_URL` no longer matters; you can leave it or remove it.

## Optional: tenants, domains and sign-in counts (your call, per platform)
This is an **additive change to that platform's production database**: it adds a schema of views and a read-only login.
It changes no table, row or code, and is removed with two statements (bottom of each script). Not for OwnHealth.
1. Open `setup/<platform>.sql`, read it, and run it in that platform's Supabase SQL editor.
2. In the same editor: `alter role simplexcore_reader with password '<long random password>';`
3. On SimplexCore's Render service set `SXC_READER_RESTFUL` (or `_TATAMIWAY`, `_MORPHSIGHT`) to
   `postgres://simplexcore_reader.<project-ref>:<password>@<pooler-host>:5432/postgres`.
4. Within 15 minutes the platform's tenants, domains and activity appear. A wrong address shows as "Couldn't read" with
   the reason, never as an empty list.

## The Presence Score (scan any business)
1. **Google.** In Google Cloud, in a project with billing on, enable **Places API (New)** and **PageSpeed Insights
   API**, then create an API key and restrict it to those two APIs (Restful's key, `TS_PRESENCE_GOOGLE_KEY`, can be
   reused if it already has both). Set it on SimplexCore's Render service as `SXC_GOOGLE_KEY`.
2. **The design grade.** Create an Anthropic API key (console.anthropic.com > API keys; Restful's `TS_AI_API_KEY` can be
   reused) and set it as `SXC_AI_KEY`.
3. Optional: `SXC_PRESENCE_AI_CENTS` (the monthly design-grade budget in cents; default 2500, $25).
4. After the deploy, open **Presence** and scan a business you know. A source that isn't connected says so on the page.
5. **Only when a platform is ready to show scores to its tenants** (a later, separate change to that platform): make a
   random key of at least 32 characters (`openssl rand -hex 32`) and set it as `SXC_FEED_KEY_RESTFUL` (or
   `_TATAMIWAY`, `_MORPHSIGHT`) here and on that platform. Until then every platform's feed is off.

## Turning it off
- `SXC_MONITOR=off` on Render stops all polling at once.
- `SXC_PRESENCE=off` stops Presence scans; `SXC_AI=off` stops every model call.
- On a platform: `drop schema simplexcore cascade; drop role simplexcore_reader;`
