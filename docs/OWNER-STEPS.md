# Owner steps: one running checklist

Everything only the owner can do (accounts, keys, money, DNS, a platform's database), and the checks to run after each
deploy. Claude keeps this list current with every change; a box is ticked only when the owner has said it is done.
`[x]` done, `[ ]` to do, *optional* where it is your call.

Every key below goes on **SimplexCore's Render service > Environment**. Saving it redeploys; the previous version stays
live until the new one passes its health check.

## Every key SimplexCore reads, and where it stands
All of them are named in `lib/env.js` (the only file that reads them). "Set" means you have told us it is done.
Paste a value with no quotes and no trailing space. Nothing else is needed for the Core Kit packages (D17, D18) or the
remembered-device sign-in (D19).

| Key | Status | What it is | Where the value comes from |
|---|---|---|---|
| `NODE_ENV` | Set | `production` | Type it. Turns on Secure cookies and refuses the test-only keys. |
| `NODE_VERSION` | Set | `22` | Type it, if the Environment tab doesn't already show it (the blueprint sets it; `package.json` needs Node 22+). |
| `SXC_DATABASE_URL` | Set | SimplexCore's own database | SimplexCore's Supabase > **Connect** > Session pooler (port 5432). |
| `SXC_TOTP_KEY` | Set | Seals authenticator secrets | `openssl rand -hex 32`, made once. Keep the copy in your password manager; never change it. |
| `SXC_PUBLIC_ORIGIN` | Set | The console's own address (`https://core.simplexit.ai`) | Your custom domain, with `https://` and no trailing slash. |
| `SXC_RESEND_KEY` | Set | Sends alert email | resend.com > **API Keys**. |
| `SXC_ALERT_FROM` | Set | Sender, e.g. `SimplexCore <alerts@yourdomain.com>` | A domain verified in Resend. |
| `SXC_ALERT_TO` | Set | Who gets alerts; several allowed, comma-separated | Your address(es). |
| `SXC_DATABASE_CA` | Set | Checks database certificates (also used for the platform readers below) | SimplexCore's Supabase > **Database** (left rail) > **Settings** > **SSL configuration** > Download certificate; paste the whole file. |
| `SXC_GOOGLE_KEY` | Set | Google Places (New) and PageSpeed, for the Presence Score | Google Cloud console; steps in section 3. |
| `SXC_AI_KEY` | Set | Anthropic key for the design grade and reading social posts | console.anthropic.com > **API Keys** (Restful's `TS_AI_API_KEY` works). |
| `SXC_PRESENCE_AI_CENTS` | *Optional* | Monthly AI budget in cents; default 2500 ($25), per purpose | Type a whole number. Leave unset for the default. |
| `SXC_READER_RESTFUL` | Set | Restful's read-only address | Built in section 5, step D. |
| `SXC_READER_TATAMIWAY` | Set | TatamiWay's read-only address | Same steps, in TatamiWay's Supabase. |
| `SXC_READER_MORPHSIGHT` | Set | MorphSight's read-only address | Same steps, in MorphSight's Supabase. |
| `SXC_READER_OWNHEALTH` | Set | OwnHealth's read-only address: activity counts only (D21) | Same steps with `setup/ownhealth.sql`, in OwnHealth's Supabase. |
| `SXC_FEED_KEY_RESTFUL` | Set | Lets Restful read its approved scans and ask for one | Section 5, last items. |
| `SXC_FEED_KEY_TATAMIWAY` | Set | Lets TatamiWay show a dojo its approved Presence Score | Section 9, step A. The same value as `TATAMI_CORE_PRESENCE_KEY` on TatamiWay. |
| `SXC_TRAFFIC_KEY_TATAMIWAY` | Set | Lets TatamiWay send its daily counts | Section 9, step B. The same value as `TATAMI_CORE_TRAFFIC_KEY` on TatamiWay. |
| `SXC_META_APP_ID_TATAMIWAY`, `SXC_META_APP_SECRET_TATAMIWAY`, `SXC_META_CONFIG_ID_TATAMIWAY` | Set | TatamiWay's own Meta app | Section 9, step C. |
| `SXC_META_KEY_TATAMIWAY` | Set | Lets TatamiWay connect a dojo's Facebook Page | Section 9, step D. The same value as `TATAMI_CORE_META_KEY` on TatamiWay. |
| `SXC_GBP_CLIENT_ID`, `SXC_GBP_CLIENT_SECRET` | To do | SimplexIT's sign-in with Google, one for every platform | Section 13, step C. |
| `SXC_GBP_SEAL_KEY` | To do | Seals Google's permissions | Section 13, step D: `openssl rand -hex 32`, made once. Never change it. |
| `SXC_GBP_KEY_RESTFUL`, `SXC_GBP_KEY_TATAMIWAY` | Later | Lets a platform use Google for its tenants | Section 13, step F. |
| `SXC_MONITOR`, `SXC_PRESENCE`, `SXC_AI` | Leave unset | Emergency switches: `off` stops that part | See "Switches" at the bottom. |
| `SXC_TEST_PLACES_BASE`, `SXC_TEST_SPEED_BASE`, `SXC_TEST_AI_BASE` | Never set | Test fakes | Refused in production; the service won't scan with them. |

There is never an OwnHealth feed key, and OwnHealth's reader sees counts only (D21; a test fails if its script exposes
anything else).

## 1. SimplexCore itself (Phase 1)
- [x] Supabase project for SimplexCore (its own), Session pooler address set as `SXC_DATABASE_URL`.
- [x] Render web service from this repository, with `SXC_DATABASE_URL`, `SXC_TOTP_KEY` (keep a copy in your password
      manager: losing it means every operator re-enrolls their authenticator) and `NODE_ENV=production`.
- [x] Your operator account (`node scripts/grant-operator.js you@yourdomain.com "Your Name"` in the Render Shell),
      signed in with your authenticator, password changed.
- [x] The four health URLs show **Up** on the Platforms page (`restful.menu/healthz`, `tatamiway.com/healthz`,
      `morphsight.net/api/health`, `ownhealth.fit/healthz`).
- [x] **The console's own address**: CNAME to the Render service, added under Custom Domains, `SXC_PUBLIC_ORIGIN`
      set (done 21 Dec).

## 2. Alerts and the database certificate (PR 4)
All set and tested 21 Dec. *Optional, SimplexCore's own project only:* turn on **Enforce SSL** under the same settings,
after `/healthz` shows `"db":"ok"` with the certificate. Leave it alone on the platforms' projects.
- [x] **Alerts by email (Resend)** (done 21 Dec, domain `send.simplexit.ai`, its own key).
      1. resend.com > **Domains** > **Add Domain**: `simplexit.ai` (or a subdomain such as `alerts.simplexit.ai`). Add the
         DNS records it shows at your DNS host and wait for **Verified**.
      2. **API Keys** > **Create API Key**, permission *Sending access*, that domain. Copy it (shown once).
      3. On Render: `SXC_RESEND_KEY` = the key; `SXC_ALERT_FROM` = `SimplexCore <alerts@simplexit.ai>` (any address at
         the verified domain); `SXC_ALERT_TO` = where alerts go (several allowed, comma-separated).
- [x] **The database certificate.** SimplexCore's Supabase project > **Database** (left rail) > **Settings** > **SSL
      configuration** > **Download certificate**. Open it in TextEdit (right-click > Open With; a double-click opens
      Keychain Access) or run `pbcopy < ~/Downloads/prod-ca-2021.crt`, copy everything from
      `-----BEGIN CERTIFICATE-----` to `-----END CERTIFICATE-----`, and paste it as `SXC_DATABASE_CA`. Set it before the
      platform readers (section 5): they are checked against the same certificate.
- [x] *Test:* after the deploy, `/healthz` still says `"db":"ok"` (a wrong certificate shows here first; delete the key
      to go back). Then Platforms > **Send a test alert** and see it arrive. If Resend refuses it, the page says why.

## 3. The Presence Score (PR 5)
- [x] `SXC_GOOGLE_KEY` (set 21 Dec): in Google Cloud (a project with billing on) enable **Places API (New)** and **PageSpeed
      Insights API**, create an API key restricted to those two. Restful's `TS_PRESENCE_GOOGLE_KEY` can be reused if it
      already has both.
- [x] `SXC_AI_KEY` (set 21 Dec): an Anthropic API key (console.anthropic.com > API keys). Restful's `TS_AI_API_KEY` can be reused.
- [ ] *Optional* `SXC_PRESENCE_AI_CENTS`: the monthly AI budget in cents, default 2500 ($25). It applies separately to
      the design grade and to reading social posts, so the most both can spend in a month is twice this.
- [ ] *Test:* open **Presence**, find a business you know on Google, **Scan**. Expect a score, the industry it detected,
      five local searches and a design grade. A source that isn't connected says so on the page, never a blank.
- [ ] *Test:* **Approve** it, then **Platform tenants > Link** it to a tenant. (No platform shows it yet; see step 5.)

## 4. Social posts and monthly rescans (this PR)
Nothing new to set: both use the keys from step 3.
- [ ] *Test the social deep-dive:* in Meta Business Suite for a Page you manage, **Insights > Content > Export data** (Facebook, **Lifetime**, **Post**).
      On a scan's report, under **Social posts**, the form says which days to export. For a business whose marketing has already
      begun, set **Last day to read** to the day before it began (D40). Choose the file, type the Page's follower count,
      **Read the posts**. Expect a score out of 100, what the posts are about, and the posts people reacted to most.
      Then **Approve** it.
- [ ] *Test monthly rescans:* on a scan's report press **Make baseline**. The **Over time** panel then says when the
      next monthly rescan runs (09:00 UTC on the first morning of each month, or the next morning if one is due). After
      it runs, the rescan appears there as a draft to approve.
- [ ] *Optional, per business:* tick **Approve this business's monthly rescans automatically** if you trust them to go
      to the platform without reading them first. A rescan with too little to score is never approved this way.

## 4a. The printed reports (D24)
Nothing to set.
- [ ] *Test the one-pager:* open a scan's report and choose **The one-pager to print**. Expect a page in Restful's brand
      for a restaurant (TatamiWay's for a martial arts school, SimplexIT's otherwise), with **How Restful can help**.
      Switch **Brand** to see another; **Print or save as PDF** gives a clean printout without the console around it.
- [ ] *Test the kickoff report:* from a business that has a social reading, choose **The kickoff report**. Expect the
      Presence Score beside the Social score, the parts, what the posts are about, the best posts and **How Restful
      starts**.
- [ ] *Read:* TatamiWay's points on the one-pager are written from what TatamiWay does today (website editor and
      timetable, trial forms, gallery, drafted Facebook posts). Say if any should be worded differently before you hand
      one to a school.

## 4b. The console on your iPhone (PR 8)
Nothing to set.
- [ ] *Test:* open the console in Safari on your iPhone, **Share > Add to Home Screen**. Expect the black-on-black S icon (D35) and
      the name SimplexCore. Open it from the home screen: it opens on its own, without Safari's bars, so sign in once
      there (a home-screen app keeps its own sign-in, separate from Safari). Tap a field: the page must not zoom. Open
      the menu: it sits under the top bar, and Sign out is reachable above the home bar.
- [ ] *New icon (D35):* iOS keeps the picture it saved, so remove SimplexCore from your home screen, open the console in Safari and
      add it again. Look at it in light and dark mode: the S should be just visible in both.

## 4c. Fewer codes, longer sign-ins (D19)
Nothing to set; the migration runs on deploy.
- [x] *Test:* sign in with "Remember this device" ticked (it is by default) and enter the code once. Sign out and back
      in: only the password is asked. Your home-screen app counts as its own device, so do it once there too.
- [ ] *Optional:* to stop codes everywhere, open **Sign-in settings** (your name, bottom left), type your password and a current code,
      and press **Turn codes off**. Remembering your own devices is usually enough; with codes off your password alone
      opens the console from anywhere.

## 4d. Baselines from Restful, and the rescan schedule (D37)
The migration runs on deploy. One step in Restful's database: a fourth read-only view for the same `simplexcore_reader` login.
It changes no table or row, and the reader's password stays as it is.
- [ ] **Add the view.** Restful's Supabase project > **SQL Editor** > new query, paste this and **Run** (it is the last view in
      `setup/restful.sql`; running that whole file again does the same):
      ```sql
      create or replace view simplexcore.presence_baselines as
      select s.id::text as scan_id, s.tenant_id::text as tenant_id, t.name as tenant_name, s.created_at, s.place_id, s.name, s.website,
             s.rubric_version, s.score, s.checked_points, s.checks, s.facts, s.google_dropped_at
        from platform.presence_scans s join platform.tenants t on t.id = s.tenant_id
       where s.is_baseline and t.status <> 'archived' and t.slug <> 'resteasy';
      revoke all on simplexcore.presence_baselines from public;
      grant select on simplexcore.presence_baselines to simplexcore_reader;
      ```
- [ ] **Bring it in.** Open **Presence**: **Baselines in Restful** lists each one. Press **Bring in**. Expect the same score and date
      as in Restful, marked **Baseline**, as a draft, already linked to its restaurant. If a later scan here was the baseline, it asks first.
- [ ] *Pick how often it is scanned again:* on the scan, **Over time > Scan again** (every month unless you change it).

## 5. Platform data: tenants, domains and sign-in counts
Your call per platform: Restful first, then TatamiWay, then MorphSight; OwnHealth last, counts only (its own notes
below step 11). Each one is an additive
change to that platform's production database: a schema `simplexcore` of three views and a login `simplexcore_reader`
that can only read them. No table, row or code of the platform changes, the platform never calls it, and two statements
remove it. The views carry tenant names, slugs, status and plan, each domain's state, and counts of sign-ins: no
emails, no people, no content. About 10 minutes per platform.

Before you start, have open: that platform's Supabase project, SimplexCore's Render service > **Environment**, and
your password manager.

**A. Run the setup script (in that platform's Supabase)**
1. In this repository on GitHub open `setup/restful.sql` (or `tatamiway.sql`, `morphsight.sql`), press **Raw**, copy
   all of it. **Each platform has its own script**; Restful's fails in MorphSight with `relation "platform.tenants"
   does not exist` (harmless: a failed query is rolled back). Read it first if you like: it is about 50 lines.
2. In Supabase pick the **platform's** project (Restful's, not SimplexCore's) > **SQL Editor** > **New query**, paste,
   **Run**. Expect "Success. No rows returned". Safe to run again.
   - If it says a relation does not exist (for example `platform.tenant_domains`), stop and send us the message: the
     platform's tables differ from what the script expects. Nothing was half-made that matters; it is all re-runnable.

**B. Give the reader a password (same editor)**
3. Make a password with only letters and digits, so it needs no escaping in the address: in your password manager,
   40 characters, symbols off (or `openssl rand -hex 24` in a terminal). Save it there as
   "simplexcore_reader, <platform>".
4. New query: `alter role simplexcore_reader with password 'PASTE_IT_HERE';` > **Run**.

**C. Check it works before touching Render (same editor)**
5. New query, run it; expect three numbers and then `true, true, true` (the reader can read all three views):
   ```sql
   select (select count(*) from simplexcore.tenants) as tenants,
          (select count(*) from simplexcore.domains) as domains,
          (select users_total from simplexcore.activity) as accounts;
   select has_table_privilege('simplexcore_reader', 'simplexcore.tenants', 'select')  as tenants_ok,
          has_table_privilege('simplexcore_reader', 'simplexcore.domains', 'select')  as domains_ok,
          has_table_privilege('simplexcore_reader', 'simplexcore.activity', 'select') as activity_ok;
   ```
   *Optional proof it reads nothing else:*
   `select has_table_privilege('simplexcore_reader', 'platform.tenant_domains', 'select') as blocked_if_false;` returns `false`.
   (Give each column its own name with `as`: the SQL editor shows only one of several same-named columns.)

**D. Build the address**
6. Still in the platform's Supabase: **Connect** (top bar) > **Connection string** > **Session pooler** (not "Direct",
   which is IPv6-only and times out from Render, as it did for SimplexCore's own). It looks like
   `postgresql://postgres.abcdefghijklmnop:[YOUR-PASSWORD]@aws-0-us-east-1.pooler.supabase.com:5432/postgres`.
7. Change two things in it: `postgres.` becomes `simplexcore_reader.` (keep the project ref after the dot), and
   `[YOUR-PASSWORD]` becomes the password from step 3. Result:
   `postgresql://simplexcore_reader.abcdefghijklmnop:<password>@aws-0-us-east-1.pooler.supabase.com:5432/postgres`.
   Keep port 5432. Don't add `?sslmode=`; SimplexCore checks the certificate itself with `SXC_DATABASE_CA`.

**E. Give it to SimplexCore (Render)**
8. SimplexCore's Render service > **Environment** > **Add environment variable**: key `SXC_READER_RESTFUL` (or
   `SXC_READER_TATAMIWAY`, `SXC_READER_MORPHSIGHT`), value the address from step 7 > **Save, rebuild and deploy**.

**F. Verify**
9. When the deploy is live, SimplexCore reads within a minute of starting, then every 15 minutes. Open the console >
   **Tenants**: that platform's tenants and domains are listed, and **Activity** shows its sign-in counts.
10. If it says **Couldn't read**, the reason follows it:
    - `password authentication failed`: step 4 or 7 (a typo, or the role name without `.projectref`).
    - `Tenant or user not found`: the project ref after `simplexcore_reader.` is wrong.
    - `permission denied for schema simplexcore`: step 2 didn't finish; run the script again.
    - a certificate error: tell us; that project's certificate differs from SimplexCore's (Supabase normally uses one
      root for every project).
    - a timeout: you used the Direct address; use the Session pooler (step 6).
11. Tick the platform here:
    - [x] Restful (`SXC_READER_RESTFUL`), 21 Dec
    - [x] TatamiWay (`SXC_READER_TATAMIWAY`), 21 Dec
    - [x] MorphSight (`SXC_READER_MORPHSIGHT`), 21 Dec
    - [x] OwnHealth (`SXC_READER_OWNHEALTH`), counts only, 21 Dec: see below

**OwnHealth (D21): the same steps A to F, with these differences.**
- The script is `setup/ownhealth.sql`, run in **OwnHealth's** Supabase project. It makes one view,
  `simplexcore.activity`: a single row of five numbers (accounts, active in the last 1, 7 and 30 days, new in 30 days).
  No tenants or domains view, no names or emails, nothing from the `store` table, nothing from labs. If you ever ran
  another platform's script there, it removes that script's tenants and domains views.
- Step 5 (check) is instead, expecting one row of five numbers, then `true, false, false, false`:
  ```sql
  select * from simplexcore.activity;
  select has_table_privilege('simplexcore_reader', 'simplexcore.activity', 'select') as counts_ok,
         has_table_privilege('simplexcore_reader', 'public.users', 'select')        as users_blocked_if_false,
         has_table_privilege('simplexcore_reader', 'public.store', 'select')        as store_blocked_if_false,
         exists (select 1 from information_schema.views where table_schema = 'simplexcore' and table_name <> 'activity') as other_views;
  ```
- Step 8's key is `SXC_READER_OWNHEALTH`.
- Step 9: OwnHealth has no Tenants or Domains tab. Its card on **Overview** shows *Active, 7 days* and *Accounts*, and
  **Activity** shows its counts. "Active" there means any signed-in visit, not only a fresh sign-in, so it reads higher
  than the other platforms' "signed in".
- *Test:* after the first read, **Platforms** shows OwnHealth as "Activity counts only" and "Read … ago".

To change the password later: step 4 with a new one, then step 8 with the new address. To remove access completely,
in the platform's SQL editor: `drop schema simplexcore cascade; drop role simplexcore_reader;` then delete its
`SXC_READER_*` key on Render.

- [x] *Restful's scores and scans (D38)* (25 Dec): one key, as `SXC_FEED_KEY_RESTFUL` on **SimplexCore** and `TS_CORE_PRESENCE_KEY` on
      **Restful's web service**. Restful's own scanner is removed; SimplexCore does all the scanning.
- [x] *Check* (25 Dec, Connected): open **Presence** in Restful's console. Expect **Connected**. **Key refused** means the two values differ.
- [x] *Clean up, after that check* (25 Dec): on Render, delete `TS_PRESENCE_GOOGLE_KEY` and `TS_PRESENCE_ENABLED` from Restful, and `TS_CORE_PRESENCE_KEY`
      from its nightly job. Keep the Google key itself if SimplexCore uses the same one.
- [ ] *TatamiWay's scores:* built; section 9, step A.
- [ ] *When MorphSight is ready to show scores to its tenants* (a separate change to that platform, after your go):
      the same with `SXC_FEED_KEY_MORPHSIGHT`. Until then its feed is off.

### 5b. Tenants' logos (D42)
Nothing to set up. SimplexCore finds each tenant's logo on its own website, once a day, at its own domain or the address its platform
gave it (`<name>.<platform's domain>`, D43).
- [ ] *Test, after this deploys:* wait 20 minutes, then open **Tenants**. Tenants with an icon or logo on their site show their
  logo; the rest show their initials. Open a tenant to read why at the bottom of its panel.

## 6. The Core Kit packages (D17)
Restful, TatamiWay and MorphSight use `telemetry` and the `ops` health check, Restful also uses `domains`, and MorphSight `stripe`. Nothing else changes on a platform until you say go; `packages/README.md` says who uses what.
- [x] *Decided* (19 Dec): platforms get them from **git tags** (D18). Nothing to set: each package is tagged
      automatically after a merge (`tenancy-v0.1.0` and so on, under **Tags** on GitHub), and installing needs no token
      while this repository is public. If you ever make it private, each platform's Render build will need a read token.
- [x] *Checked* (28 Dec): the version tags are on GitHub, and two platforms install from them.
- [x] *Decided 1: the health check* (28 Dec): go for `ops` on TatamiWay, Restful and MorphSight, and it is live on all three.
      Each should still show **Up** on SimplexCore's Platforms page.
- [x] *Decided 2: Stripe on MorphSight* (28 Dec): go, and it is live. It passed its billing journey against a Stripe sandbox first.
- [x] *Give the test run a sandbox key* (28 Dec).
- [ ] *Tidy up:* the run is done, so delete the network secret for `api.stripe.com` from the cloud environment.
- [x] *Decided 3: domains on Restful* (28 Dec): go for `domains`, and it is live. Domains already connected are untouched.
- [x] *Set the proof secret on Restful* (28 Dec, checked on a live domain). Run `openssl rand -hex 32`, then Render → **rest-platform** → **Environment** → add
      `TS_DOMAIN_PROOF_SECRET` with that value and save. Use it nowhere else. Until then a new domain gets the older check.
- [x] *No longer needed:* checking TatamiWay's Node version. It loads the packages in a way that works on any Node 20.
- [ ] *Optional, to see it:* `node scripts/probe-admin-ui.mjs --shots /tmp` on a machine with Playwright draws the
      shared admin shell at desktop and phone width.

## 7. Telemetry (D27): website visits and admin use
The **Traffic** page says "Not connected yet" until one does.
- [x] *Decided* (22 Dec): the five questions in `docs/TELEMETRY-DESIGN.md` §12, all as recommended.
- [ ] *Test, after this deploys:* open **Traffic** in the console. It should list Restful, TatamiWay and MorphSight as not
      connected, with no error. On GitHub, **Tags** should list `telemetry-v0.1.1`.
- [x] *Decided* (22 Dec): the pilot on Restful's own site (D28).
- [x] (Counting since 22 Dec, seen on **Traffic** 27 Dec.) *Set, to start the pilot:* one value from `openssl rand -hex 32`, in `SXC_TRAFFIC_KEY_RESTFUL` on SimplexCore
      and in `TS_TELEMETRY_KEY` on Restful's web service.
- [x] (27 Dec) *Test:* **Traffic** lists Restful's own site as started, with no difference from Restful's own totals.
- [ ] *Give the check something to match:* no demo or support request has come in yet, and zero matching zero proves little. Send one
      test message from `restful.menu/support`. After 3 AM the next morning **Traffic** > Restful's own website should show 1 support request
      and no yellow note about totals that differ.
- [ ] *Check, from the morning of 6 Jan:* that is 14 full days (23 Dec to 5 Jan). There should be no yellow note and no missing day.
- [x] (Counting since 23 Dec, seen 27 Dec.) *One restaurant first* (D29): **Website visits** is on for it, ahead of the 14 days.
- [ ] *Tell its owner,* if you haven't: its privacy page has a paragraph about visits while this is on.
- [ ] *Its own page, from the morning of 31 Dec:* that is 7 full days (24 to 30 Dec). If **Traffic** shows no missing day, open the restaurant in Restful's
      console, then **Features**, and turn on **Website visits page**. Its owner and managers then see their numbers.
- [ ] *The other restaurants, after both checks:* tell each owner, then turn on **Website visits**, one at a time. The first restaurant takes no online
      orders or requests, so the first one that does is where those are checked: a full week with no yellow note before its owner gets the page.
- TatamiWay is built: section 9, step B. MorphSight: section 12. Never set one for OwnHealth; it is refused.
- [ ] *Optional, any time:* add each public domain to Google Search Console (search.google.com/search-console). It is
      free, needs one DNS record per domain, and shows which searches bring people in.

## 8. The Restful Meta app (D30 to D32): Facebook and Instagram without Zapier
The design, and what each later option needs from Meta, is in `docs/META-DESIGN.md`. SimplexCore's side is
built (D31). **Decided 24 Dec: a separate app for each platform, Restful first (D32).** A to D are done. What is left, in order: the last step of E, then F.
TatamiWay's own app is section 9, step C; the business is verified only once.

**A. Business verification** (one time, for both apps)
- [x] (28 Dec) Verified: Meta shows **Verified** for SIMPLEXIT, LLC. Leave **Meta Verified**, the paid badge, alone.
- For another app whose menu has no **Review** section: Meta's guide says **Dashboard** > **Become a Tech Provider** > **Yes, I'm a Tech Provider**, then
  **Business verification**, and choose the verified portfolio. App settings > Basic doesn't show it.

**B. Create the app** (about 10 minutes, on a computer, signed in to the Facebook account that manages the portfolio)
- [x] First check developers.facebook.com > **My Apps**. If a Restful app was already made there, stop and say so.
- [x] (Done 24 Dec, App ID 2279553522658751.) developers.facebook.com/apps/creation. Name: `Restful`. Contact email: one you read daily, since review
      notices go there.
- [x] Use cases: tick **Manage everything on your Page** and **Manage messaging & content on Instagram**. If the second is
      greyed out, take the first only and say so. A use case can't be removed later, so tick nothing else.
- [x] Business: choose the SimplexIT portfolio, verified or not yet. Finish, and leave the app unpublished.
- [x] In the Instagram use case use **API setup with Facebook login**. Meta marks it legacy and suggests Unified login; stay with
      Facebook login (D34). Don't press **Add required messaging permissions**.
- [x] Send Claude the **App ID** (it is public). Put the **App secret** (App settings > Basic) in your password manager only;
      never in a chat, an email or this repository.

**C. Settings on Meta** (about 10 minutes, after B; the console's **Meta** page shows the same addresses to copy)
- [x] App settings > **Basic**: icon `docs/brand/meta/restful-1024.png` (transparent; Meta refuses a white background); privacy policy
      `https://simplexit.ai/privacy.html`; terms `https://simplexit.ai/terms.html`; data deletion: choose the **callback** and
      enter `https://core.simplexit.ai/meta/data-deletion`; app domain `core.simplexit.ai`. Save.
- [x] **Facebook Login for Business** > Settings: valid OAuth redirect URI `https://core.simplexit.ai/meta/callback`; deauthorize
      callback `https://core.simplexit.ai/meta/deauthorize`. Leave client and web OAuth login on. Save.
- [x] **Facebook Login for Business** > Configurations > create one. Token type: **User access token**. Permissions, exactly these:
      `business_management`, `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`,
      `instagram_content_publish`. Copy the **configuration ID**.

**D. Keys on Render** (SimplexCore > Environment)
- [x] `SXC_META_APP_ID_RESTFUL`: the App ID. `SXC_META_APP_SECRET_RESTFUL`: the App secret. `SXC_META_CONFIG_ID_RESTFUL`: the
      configuration ID.
- [x] `SXC_META_SEAL_KEY`: 64 hex characters. In a terminal: `openssl rand -hex 32`. Keep a copy in your password manager: if it
      is lost or changed, every tenant has to connect again.
- [x] *Check:* the console's **Meta** page shows Restful's app and lists only `SXC_META_KEY_RESTFUL` as still to set. That key
      is the first step of E.

**E. Connect Restful's showroom** (Restful's side is built, its D404; the showroom only)
- [x] Make one more key with `openssl rand -hex 32`. On Render add it twice: `SXC_META_KEY_RESTFUL` on SimplexCore, and
      `TS_CORE_META_KEY` on **rest-platform** (the web service). *Check:* the console's **Meta** page has nothing left to set.
- [x] Restful's console > **Rest Easy** > **Features**: turn on **Connect Facebook directly** and **Instagram and Google posts**.
- [x] (24 Dec) The showroom is connected to Restful's own Page and its Instagram, chosen instead of a test Page; every post says it is a demo.
- [x] (28 Dec) **Setup**: untick **Review on Facebook first**, save, and press **Post there too** under Instagram. On **Posts**, press **Approve and send now**
      on one story. *Check:* it is on the Page and on Instagram, and still there in a private window. This also counts as the use Meta asks for.

**F. App Review** (after A says verified and E has posted once to each place; decisions usually take about a week)
- [x] (28 Dec) The showroom's admin > **Staff**: invite a second email address of yours as **Manager** and set its password. That is the
      reviewer's sign-in; try it in a private window. Type the password only into Meta's form.
- [x] (28 Dec) Press **Disconnect** in Setup, then record the screen, following `docs/META-APP-REVIEW.md`. Disconnect again at the end and leave it so until Meta answers.
- [x] (29 Dec) **Review** > **App Review** > **Edit**: check that all six permissions are listed, paste the answers, add the captioned recording to each.
      Submit once **Review** > **Testing** shows both use cases as complete. (Submitted 29 Dec; in review.)
- [x] (28 Dec) Showroom: move one draft with a picture to about four weeks out before submitting, so Meta's reviewer has a post to send.
- [ ] When Meta approves, publish the app and connect the showroom again. Moving a real restaurant onto it is a separate decision, one at a time.

## 9. TatamiWay on SimplexCore (D44): scores, visits, Facebook and Instagram
TatamiWay's side is built. A, B and C to E don't depend on each other, so do them in any order. "TatamiWay" below is its web service on
Render; "TatamiWay's console" is `tatamiway.com/platform`. Make each key once with `openssl rand -hex 32` in a terminal, a different one each time,
and paste the same value in both places, **SimplexCore first**. Never send a key in a chat or an email.

**A. Presence Score** (about 10 minutes, plus the scan)
- [x] (26 Dec) One key: `SXC_FEED_KEY_TATAMIWAY` on SimplexCore, then `TATAMI_CORE_PRESENCE_KEY` on TatamiWay.
- [ ] In SimplexCore, **Presence**: scan the dojo with the martial arts profile, read it, approve it, and link it to its TatamiWay tenant.
- [ ] TatamiWay's console > the dojo > **Switches**: turn on **Presence Score**.
- [ ] *Check:* the dojo's admin has a **Presence Score** page showing the approved score. The page itself says when it can't read SimplexCore.

**B. Visits and admin activity** (about 5 minutes)
- [x] (26 Dec) One key: `SXC_TRAFFIC_KEY_TATAMIWAY` on SimplexCore, then `TATAMI_CORE_TRAFFIC_KEY` on TatamiWay. tatamiway.com itself is counted from then on.
- [x] (26 Dec) *Check:* open tatamiway.com on your phone, wait a minute, then open **Traffic** here: TatamiWay's own site says it has started. The first
      day shows the next morning, and is a part day.
- [x] (Switched on 26 Dec.) *Per dojo, one first:* tell its owner. Then TatamiWay's console > the dojo > **Switches**: **Website visits** counts its public website and
      gives its admins a **Visits** page. **Admin activity counts** counts which admin pages are used, by role, seen only here.

**C. TatamiWay's own Meta app** (about 30 minutes, done 26 Dec; App ID 1925598008621585)
- [x] First check developers.facebook.com > **My Apps**. If a TatamiWay app is already there, stop and say so.
- [x] developers.facebook.com/apps/creation. Name: `Tatami Way`, as customers see it on
      tatamiway.com. Contact email: one you read daily.
- [x] Use cases: **Manage everything on your Page** and **Manage messaging & content on Instagram**, nothing else. Business: the SimplexIT portfolio.
      Finish, and leave the app unpublished.
- [x] In the Instagram use case use **API setup with Facebook login** (D34). Don't press **Add required messaging permissions**.
- [x] App settings > **Basic**: icon `docs/brand/meta/tatamiway-1024.png` (transparent); category Business and Pages; privacy `https://simplexit.ai/privacy.html`; terms
      `https://simplexit.ai/terms.html`; data deletion: the **callback** `https://core.simplexit.ai/meta/data-deletion`; app domain
      `core.simplexit.ai`. Save.
- [x] **Facebook Login for Business** > Settings: valid OAuth redirect URI `https://core.simplexit.ai/meta/callback`; deauthorize callback
      `https://core.simplexit.ai/meta/deauthorize`. Leave client and web OAuth login on. Save.
- [x] **Facebook Login for Business** > Configurations > create one. Token type: **User access token**. Permissions, exactly these:
      `business_management`, `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`.
      Copy the **configuration ID**. Leave **Conversions API with Meta** unticked.
- [x] On SimplexCore: `SXC_META_APP_ID_TATAMIWAY` (the App ID), `SXC_META_APP_SECRET_TATAMIWAY` (the App secret, which goes nowhere else but
      your password manager) and `SXC_META_CONFIG_ID_TATAMIWAY` (the configuration ID). `SXC_META_SEAL_KEY` is already set; don't change it.

**D1. Connect the demo dojo to TatamiWay's own Page and Instagram.** Every post it sends ends with a line saying it comes from a demo dojo,
and only you can run it, with your own TatamiWay console sign-in.
- [x] The demo's admin > **Marketing** > **Social posts** > **Team sign-in**, with your console sign-in (it is kept in that tab only).
- [x] (27 Dec) **Setup** > **Facebook, connected directly** > **Connect Facebook**. Allow only TatamiWay's Page and its Instagram. Then **Choose your page** and **Check it works**.
- [ ] Keep **Save each post as a draft on Facebook** ticked and Instagram off. Approve one post, **Send now**, and read the draft on the Page. *Check:* it ends with the demo line.
- [ ] Untick the draft setting, turn Instagram on, and send one with a photo. *Check:* it is on the Page and on Instagram.

**D2. A test dojo for App Review** (reviewers need their own sign-in, and the demo's posts need yours, so the demo can't be used for this)
- [x] (27 Dec, connected.) One more key: `SXC_META_KEY_TATAMIWAY` on SimplexCore, then `TATAMI_CORE_META_KEY` on TatamiWay. *Check:* **Meta** here has nothing left to
      set for TatamiWay.
- [ ] TatamiWay's console > create a dojo for testing, with an invented name and yourself as its first admin. Set its status to **live**. SimplexCore must read it once before it can connect (every 15 minutes): wait until **Tenants** here lists it.
- [ ] That dojo's **Switches**: **Photo gallery**, **Social posts**, **Instagram and Google posts** and **Connect Facebook directly**. **Post ideas and campaigns** and **Graphics on posts** are optional.
- [x] (28 Dec) No test Page: the owner chose Tatami Way's own Page and Instagram. The test post says it is a test.
- [ ] The dojo's admin > **Marketing** > **Social posts** > **Setup** > **Facebook, connected directly** > **Connect Facebook**. Then **Choose your page**, **Check it
      works**, and tick **Also post to** its Instagram. Untick **Save each post as a draft on Facebook**, and save.
- [ ] **Gallery** > **Events**: make an event dated yesterday, shown on the website, with a public photo. Then edit it, tick **OK to share on social
      media** and say yes to **Post about this now?** That makes one draft with its photo.
- [ ] On **Posts**: approve it, then **Send now**. *Check:* it is on the Page and on Instagram.

**E. App Review** (after the business is verified, section 8 A, and D has posted once to each place)
- [ ] In the test dojo, make a second email address of yours an admin, and try its sign-in in a private window. Its password goes only into Meta's form.
- [x] Record and fill in the form with TatamiWay's part of `docs/META-APP-REVIEW.md` (28 Dec).
- [x] (28 Dec, submitted; in review) In the test dojo, move one draft with a picture to about four weeks out, so Meta's reviewer has a post to send. Then **Submit for review**.
- [ ] When Meta approves, publish the app. Then turn **Connect Facebook directly** on for real dojos, one at a time.

## 10. Restful's email landing in junk: one DMARC record, not two
**Done 2026-12-28:** public DNS shows one record, and the owner's test reached the inbox. `restful.menu` had two `_dmarc` records, which mail services treat as none. TatamiWay's domain has one and needs nothing.
- [x] GoDaddy > **restful.menu** > **DNS**: find the two **TXT** records named `_dmarc`. Delete the one that says `p=none`. Keep the one
      that says `p=quarantine`. Leave every other record alone.
- [ ] *Optional now:* in the support@ mailbox, mark the junked message **Not junk** and add `notifications@send.restful.menu` to **Safe senders**.
- [x] *Test, an hour later:* send yourself something from **Ask Restful**. *Check:* it is in the inbox. If it is in junk again, send Claude the
      message's `Authentication-Results` line (Outlook on the web: the message's **...** menu > **View** > **View message source**).

## 11. The next platform (D49)
Nothing to do until you want one. The template is ready and costs nothing while it waits.
- [ ] *Decide, when you're ready:* its name, a domain you own, and its first real feature in a sentence or two. `docs/NEW-PLATFORM.md` says why each matters.
- [ ] Give those to Claude. You get back a tested folder and its own `docs/OWNER-STEPS.md`: GitHub, Supabase, Render, DNS and email, about two hours of your time.
- [ ] *Can wait until after it launches:* how it charges, a plan catalog or a quote per tenant.
- Nothing to prepare at Meta or Google first: the company is verified, and scores use the Google key already here. Its own Meta app and review come once it can post.

## 12. MorphSight on SimplexCore (D50): Ask MorphSight, visits and admin activity
"MorphSight" below is its web service on Render; "MorphSight's console" is `console.morphsight.net`. Both SQL files are in the CH-Repo repository, `app/supabase/migrations/`.

**A. Two database scripts** (about 5 minutes; both can be run in one sitting, in this order)
- [x] MorphSight's Supabase project > **SQL Editor**: paste all of `091_platform_requests.sql`, **Run**. Then tell Claude: the **Ask MorphSight** button is released after this.
- [x] The same with `092_visit_counts.sql`.
- [x] (28 Dec, worked and the email arrived.) *Check:* sign in to a store, press **Ask MorphSight**, send yourself a line. It arrives by email and shows on **Requests** in MorphSight's console.

**B. Visits and admin activity** (about 5 minutes; the visits release merged 28 Dec 2026)
- [x] (28 Dec) Make one key with `openssl rand -hex 32` in a terminal. Set it as `SXC_TRAFFIC_KEY_MORPHSIGHT` on SimplexCore, **first**, then the same value as
      `MORPHSIGHT_CORE_TRAFFIC_KEY` on MorphSight. Never send a key in a chat or an email. morphsight.net itself is counted from then on.
- [x] (28 Dec) *Check:* open morphsight.net on your phone, signed out, wait a minute, then open **Traffic** here: MorphSight's own site says it has started. The first full
      day shows the morning after it.
- [x] (28 Dec, the first store is counted.) *Per store, one first:* tell its owner. Then MorphSight's console > the store > **Features** > **Counted for SimplexCore**. **Website visits** counts its public
      website and gives its owner and managers a **Visits** tab under Website. **Admin activity** counts which pages its team opens, by role, seen only here.

**C. OwnHealth's Ask button:** nothing to do. It was removed on 28 Dec 2026, because **Talk to us** already does the job (D52). OwnHealth stays out of visit tracking.

## 13. Direct access to Google Business Profile (reviews, posts and photos without Zapier)
Google approves one Google Cloud project, once, for every platform here. Zapier keeps working meanwhile. SimplexCore's side is built (D55) and stays off until the keys below are set.
Google's rules: [who can apply](https://developers.google.com/my-business/content/prereqs), [what the API may be used for](https://developers.google.com/my-business/content/policies).

**A. The application**
- [x] (29 Dec) Make the business email a manager of a Business Profile that has been verified for 60 days or more and lists its website. A client's profile
      counts; ask that client first, in writing.
- [x] (29 Dec) Signed in as that email, make a Google Cloud project named **SimplexIT Business Profile** and copy its **Project number** (digits, not the project ID).
- [x] (29 Dec) Send [Google's form](https://support.google.com/business/contact/api_default), choosing **Application for Basic API Access**. Claude has the answers written out.
- [x] (29 Dec) Approved: the project's Business Profile quota is 300 a minute. Don't send a second request.

Do B and C signed in to Google as the business email, with **SimplexIT Business Profile** chosen at the top of the page. Google may word a button a little differently.

**B. Turn on the services, and fill in the screen people see**
- [ ] In [the API Library](https://console.cloud.google.com/apis/library), **Enable** these three: **Google My Business API**, **My Business Business Information API**, **My Business Account Management API**.
- [x] (29 Dec) In [Google Auth Platform](https://console.cloud.google.com/auth/overview), press **Get started**. App name `SimplexIT`, support email the business email, audience **External**, contact email the business email.
- [x] (29 Dec) **Branding:** home page `https://simplexit.ai`, privacy policy `https://simplexit.ai/privacy.html`, terms `https://simplexit.ai/terms.html`, authorized domain `simplexit.ai`. Leave the logo out for now: adding one can start a review.
- [x] (29 Dec) **Data Access** > **Add or remove scopes:** `openid` and `https://www.googleapis.com/auth/business.manage` (paste the second under *Manually add scopes*), then **Update** and **Save**.
- [x] (29 Dec) **Audience:** leave it in **Testing**, and under **Test users** add the Google account that manages the profile you will test with.

**C. The sign-in details**
- [x] (29 Dec) **Clients** > **Create client**: type **Web application**, name `SimplexCore`. Under **Authorized redirect URIs** add exactly `https://core.simplexit.ai/gbp/callback` (also shown on SimplexCore's **Google** page). Leave *JavaScript origins* empty.
- [x] (29 Dec) Copy the **Client ID** and **Client secret** when they appear: the secret may be shown only once. Never paste the secret in a chat.

**D. On SimplexCore's Render service > Environment**
- [ ] `SXC_GBP_CLIENT_ID` and `SXC_GBP_CLIENT_SECRET` from step C.
- [ ] `SXC_GBP_SEAL_KEY`: run `openssl rand -hex 32` in Terminal and paste the result. Keep a copy in your password manager.
- [ ] *Check:* SimplexCore > **Google** > Setup lists only `SXC_GBP_KEY_…` as still to set.

**E. Before the first client connects**
- [ ] A Google section in simplexit.ai's privacy policy.
- [ ] **Audience** > **Publish app**, then one try from a Google account that isn't a test user. Developers have reported this permission being blocked for outside accounts (`docs/GOOGLE-DESIGN.md` §7), so don't promise it to a client before this works.

**F. Each platform** (owner, 29 Dec: Restful and TatamiWay, for every tenant)
For each one, run `openssl rand -hex 32` once and paste the same value on both sides. Then turn the switch on for one of your own tenants and connect it.
- [ ] Restful: `SXC_GBP_KEY_RESTFUL` here, `TS_CORE_GOOGLE_KEY` on Restful's Render service. Switch: **Connect Google directly**.
- [ ] TatamiWay: `SXC_GBP_KEY_TATAMIWAY` here, `TATAMI_CORE_GOOGLE_KEY` on TatamiWay's Render service. Switch: **Connect Google directly**.
- While the app is in Testing, only the test users from step B can connect, and each connection ends after 7 days. Turn the switch on for clients after step E.

## Switches, if something goes wrong
- `SXC_MONITOR=off` stops all polling and the monthly rescans at once.
- `SXC_PRESENCE=off` stops scans, social readings and rescans; `SXC_AI=off` stops every model call (scans still run
  without the design grade; social posts are still scored without the AI's reading).
- `SXC_TELEMETRY=off` refuses every platform's counts. Their websites are unaffected; the counts of that time are lost.
- `SXC_META=off` stops every call to Facebook and Instagram. Tenants can still disconnect; Meta's own deletion calls still work.
- `SXC_GBP=off` stops every call to Google Business Profile. Tenants can still disconnect. The Presence Score is unaffected.
- On a platform: `drop schema simplexcore cascade; drop role simplexcore_reader;`
