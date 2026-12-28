# Owner steps: from this folder to a live Exampleco

Everything only the owner can do, in order: accounts, keys, DNS and money. Allow about two hours, plus waiting for DNS.
Tick a box when it is done. Whoever changes the code keeps this list current: a new key or step lands here in the same
pull request.

Keep every password and key in your password manager. Settings go on **Render > exampleco > Environment**, pasted with no
quotes and no space at the end. Don't send a secret in chat or commit one.

The console's **System** page always shows what is connected and what isn't set up yet.

## Before anything else: three decisions
- [ ] **The name and domain** are right: Exampleco, `exampleco.example`. Changing them later is possible but slow.
- [ ] **How it charges**: a plan catalog people pick from, or a quote per tenant (`PLATFORM-STANDARD.md` section 6). The Stripe connection
      is built; the billing pages are built once this is decided. It can wait until after launch.
- [ ] **What it does**: the first real feature, to replace the example "Updates" (`docs/FIRST-FEATURE.md`).

## 1. GitHub
- [ ] Create an empty **private** repository for it (no README), and let the Claude GitHub App use it. Then ask Claude to push this folder to it.
- [ ] **Settings > Rules > Rulesets > New branch ruleset**, for `main`: require a pull request and the status check named `test`.

## 2. Supabase (the database and sign-in)
- [ ] supabase.com > **New project**: name `exampleco`, the region nearest your customers (note it; Render should match), and a
      long database password made of letters and numbers only. Choose a paid plan before real customers: it includes daily backups.
- [ ] **Authentication > Sign In / Providers**: turn **Allow new users to sign up** off (people are invited, never self-registered). Under **Email**,
      set the shortest password to **12**.
- [ ] Collect four values for step 3:

| Setting on Render | Where it is in Supabase |
|---|---|
| `EXC_DATABASE_URL` | **Connect > Session pooler** (port 5432; not "Direct", which Render can't reach). Put the database password in place of `[YOUR-PASSWORD]`. |
| `EXC_SUPABASE_URL` | **Settings > API**, the project URL, like `https://abcd.supabase.co` |
| `EXC_SUPABASE_PUBLISHABLE_KEY` | **Settings > API Keys**, starts with `sb_publishable_` |
| `EXC_SUPABASE_SECRET_KEY` | **Settings > API Keys**, starts with `sb_secret_` |

- [ ] **Database > Settings > SSL configuration > Download certificate**. The whole file's text is `EXC_DATABASE_CA`. It makes the
      server check it is talking to your database. Without it, add `?sslmode=no-verify` to the end of `EXC_DATABASE_URL`.

## 3. Render (the server)
- [ ] In a terminal, make a secret: `openssl rand -hex 32`. This is `EXC_SECRET`. Make it once and keep it.
- [ ] render.com > **New > Blueprint**, choose the repository. It reads `render.yaml` and asks for the settings. Fill in these six and leave the rest empty:
      `EXC_DATABASE_URL`, `EXC_SUPABASE_URL`, `EXC_SUPABASE_PUBLISHABLE_KEY`, `EXC_SUPABASE_SECRET_KEY`, `EXC_SECRET`, and
      `EXC_BASE_DOMAIN` = `exampleco.example`. Add `EXC_DATABASE_CA` too if you downloaded it.
- [ ] When the deploy is live, open `https://<its name>.onrender.com/healthz`. It should say it is ok. If the deploy failed, the last lines of
      its log name the setting that is missing.
- [ ] That `<its name>.onrender.com`, without `https://`, is `EXC_RENDER_HOST`. Add it.

## 4. The domain (GoDaddy, or wherever you bought it)
- [ ] Render > exampleco > **Settings > Custom Domains**: add `exampleco.example`, then `*.exampleco.example`.
- [ ] At GoDaddy > **DNS**, delete the "Parked" A record, then add the records below. `NAME` is your Render name without `.onrender.com`. If Render's own page
      shows something different, use Render's.

| Type | Name | Value | For |
|---|---|---|---|
| A | `@` | `216.24.57.1` | The main address. The wildcard doesn't work without it. |
| CNAME | `*` | `NAME.onrender.com` | Every tenant, and the console |
| CNAME | `_acme-challenge` | `NAME.verify.renderdns.com` | The certificate |
| CNAME | `_cf-custom-hostname` | `NAME.hostname.renderdns.com` | Proof that it is yours |

- [ ] Back on Render, press **Verify** for both. Then `https://exampleco.example` shows the name and tagline.

## 5. Yourself, as the first administrator
- [ ] Render > exampleco > **Shell**: `node scripts/grant-admin.js you@example.com`, with your own address. Until email is set up it prints a link:
      open it once and choose a password.
- [ ] Sign in at `https://console.exampleco.example`. Choose **New tenant** and make a test one, with yourself as its owner.
- [ ] Open its address, then add `/admin`, and sign in.

## 6. Email (Resend)
- [ ] resend.com > **Domains > Add domain**: `send.exampleco.example`. Add the records it shows at GoDaddy, then press Verify.
- [ ] Check that `_dmarc` exists **once** at GoDaddy. Add it if it is missing: TXT, `_dmarc`, `v=DMARC1; p=none;`. Two of them send your mail to junk.
- [ ] **API Keys > Create**, sending access only. Set `EXC_RESEND_KEY`, and `EXC_SENDING_DOMAIN` = `send.exampleco.example`.
- [ ] **Webhooks > Add**: `https://exampleco.example/webhooks/email`, events `email.bounced` and `email.complained`. Its signing secret is `EXC_RESEND_WEBHOOK_SECRET`.
- [ ] `EXC_SUPPORT_EMAIL` is where tenants' questions ("Ask Exampleco") should reach you.
- [ ] *Test:* on your sign-in page press **Forgot your password?** The email should arrive within a minute, not in junk.

## 7. Tenants' own domains
- [ ] Render > **Account Settings > API Keys > Create**. Set `EXC_RENDER_API_KEY`, and `EXC_RENDER_SERVICE_ID` (the `srv-...` in the service's web address).
      Without them, each domain a tenant adds must also be added by you on Render.
- [ ] Know the cost: Render includes a few custom domains per plan (15 on Pro in December 2026) and charges a little for each one after that.

## 8. Before the first real customer
- [ ] **Error tracking**: sentry.io > new project (Node). Its DSN is `EXC_SENTRY_DSN`.
- [ ] **Backups**: in Supabase, restore a backup into a scratch project once. Write the date here: ____________.
- [ ] **Privacy page and terms**: written for what this platform really collects. Ask Claude for a draft, then have it checked.
- [ ] **Browser check**: ask Claude to run `npm run e2e` and read you the result.

## 9. SimplexCore (watching it with the others)
Ask Claude for the SimplexCore change in `docs/SIMPLEXCORE.md` first. Once that is merged:
- [ ] In Exampleco's Supabase > **SQL Editor**, paste and run `setup/simplexcore.sql`.
- [ ] Make a password with `openssl rand -hex 24`, then run `alter role simplexcore_reader with password 'PASTE_IT_HERE';`
- [ ] Take the Session pooler address again. Change `postgres.` to `simplexcore_reader.` and use the new password. On **SimplexCore's** Render
      service, that is the reader setting named in `docs/SIMPLEXCORE.md`.
- [ ] *Test:* SimplexCore's **Platforms** page shows Exampleco as Up, and **Tenants** lists your test tenant.
- [ ] *Optional, visit counts:* only after the privacy page mentions them. Make one value with `openssl rand -hex 32`. Set it as `EXC_CORE_TRAFFIC_KEY` here and as
      the traffic setting on SimplexCore. Set `EXC_CORE_URL` = `https://core.simplexit.ai`.

## 10. Stripe (after you decide how it charges)
- [ ] In Stripe's **test mode**: a restricted key is `EXC_STRIPE_TEST_SECRET_KEY`. A webhook to `https://exampleco.example/webhooks/stripe/test`, with the three
      `customer.subscription` events (created, updated, deleted), gives `EXC_STRIPE_TEST_WEBHOOK_SECRET`.
- [ ] The billing pages are built and tried in test mode.
- [ ] Then the same in **live mode**, ending in `/webhooks/stripe/live`: `EXC_STRIPE_LIVE_SECRET_KEY` and `EXC_STRIPE_LIVE_WEBHOOK_SECRET`.

## Switches, if something goes wrong
| Setting | What it does |
|---|---|
| `EXC_JOBS` = `off` | Stops the timers: email sending, domain checks and visit counts. The site stays up; mail waits and goes later. |
| `EXC_STRIPE_ENABLED` = `off` | Nothing is sent to Stripe. |
| Render > **Events > Rollback** | Puts the previous version back. |
