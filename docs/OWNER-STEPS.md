# Owner steps: one running checklist

Everything only the owner can do (accounts, keys, money, DNS, a platform's database), and the checks to run after each
deploy. Claude keeps this list current with every change; a box is ticked only when the owner has said it is done.
`[x]` done, `[ ]` to do, *optional* where it is your call.

Every key below goes on **SimplexCore's Render service > Environment**. Saving it redeploys; the previous version stays
live until the new one passes its health check.

## 1. SimplexCore itself (Phase 1)
- [x] Supabase project for SimplexCore (its own), Session pooler address set as `SXC_DATABASE_URL`.
- [x] Render web service from this repository, with `SXC_DATABASE_URL`, `SXC_TOTP_KEY` (keep a copy in your password
      manager: losing it means every operator re-enrolls their authenticator) and `NODE_ENV=production`.
- [x] Your operator account (`node scripts/grant-operator.js you@yourdomain.com "Your Name"` in the Render Shell),
      signed in with your authenticator, password changed.
- [x] The four health URLs show **Up** on the Platforms page (`restful.menu/healthz`, `tatamiway.com/healthz`,
      `morphsight.net/api/health`, `ownhealth.fit/healthz`).
- [ ] **The console's own address** (still to decide: name and domain). Then: a CNAME to the Render service, add it
      under the service's Custom Domains, and set `SXC_PUBLIC_ORIGIN`, e.g. `https://console.simplexit.com`.

## 2. Alerts and the database certificate (PR 4)
- [x] Resend: `SXC_RESEND_KEY`, `SXC_ALERT_FROM`, `SXC_ALERT_TO` set.
- [x] `SXC_DATABASE_CA` set and deployed.
- [ ] *Test:* Platforms > **Send a test alert** and see it arrive. If Resend refuses it, the page says why.

## 3. The Presence Score (PR 5)
- [ ] `SXC_GOOGLE_KEY`: in Google Cloud (a project with billing on) enable **Places API (New)** and **PageSpeed
      Insights API**, create an API key restricted to those two. Restful's `TS_PRESENCE_GOOGLE_KEY` can be reused if it
      already has both.
- [ ] `SXC_AI_KEY`: an Anthropic API key (console.anthropic.com > API keys). Restful's `TS_AI_API_KEY` can be reused.
- [ ] *Optional* `SXC_PRESENCE_AI_CENTS`: the monthly AI budget in cents, default 2500 ($25). It applies separately to
      the design grade and to reading social posts, so the most both can spend in a month is twice this.
- [ ] *Test:* open **Presence**, find a business you know on Google, **Scan**. Expect a score, the industry it detected,
      five local searches and a design grade. A source that isn't connected says so on the page, never a blank.
- [ ] *Test:* **Approve** it, then **Platform tenants > Link** it to a tenant. (No platform shows it yet; see step 5.)

## 4. Social posts and monthly rescans (this PR)
Nothing new to set: both use the keys from step 3.
- [ ] *Test the social deep-dive:* in Meta Business Suite for a Page you manage, **Insights > Content > Export**, the
      last 90 days, as CSV. On a scan's report, under **Social posts**, choose the file, type the Page's follower count,
      **Read the posts**. Expect a score out of 100, what the posts are about, and the posts people reacted to most.
      Then **Approve** it.
- [ ] *Test monthly rescans:* on a scan's report press **Make baseline**. The **Over time** panel then says when the
      next monthly rescan runs (09:00 UTC on the first morning of each month, or the next morning if one is due). After
      it runs, the rescan appears there as a draft to approve.
- [ ] *Optional, per business:* tick **Approve this business's monthly rescans automatically** if you trust them to go
      to the platform without reading them first. A rescan with too little to score is never approved this way.

## 4b. The console on your iPhone (PR 8)
Nothing to set.
- [ ] *Test:* open the console in Safari on your iPhone, **Share > Add to Home Screen**. Expect the teal "S" icon and
      the name SimplexCore. Open it from the home screen: it opens on its own, without Safari's bars, so sign in once
      there (a home-screen app keeps its own sign-in, separate from Safari). Tap a field: the page must not zoom. Open
      the menu: it sits under the top bar, and Sign out is reachable above the home bar.

## 4c. Fewer codes, longer sign-ins (D19)
Nothing to set; the migration runs on deploy.
- [ ] *Test:* sign in with "Remember this device" ticked (it is by default) and enter the code once. Sign out and back
      in: only the password is asked. Your home-screen app counts as its own device, so do it once there too.
- [ ] *Optional:* to stop codes everywhere, open **Sign-in settings** (sidebar), type your password and a current code,
      and press **Turn codes off**. Remembering your own devices is usually enough; with codes off your password alone
      opens the console from anywhere.

## 5. Later, your call per platform
- [ ] *Optional* **Tenants, domains and sign-in counts.** An additive change to that platform's production database
      (a schema of views and a read-only login; no table, row or code changes; two statements remove it). Not OwnHealth.
      1. Read `setup/<platform>.sql` and run it in that platform's Supabase SQL editor.
      2. In the same editor: `alter role simplexcore_reader with password '<long random password>';`
      3. Set `SXC_READER_RESTFUL` (or `_TATAMIWAY`, `_MORPHSIGHT`) to
         `postgres://simplexcore_reader.<project-ref>:<password>@<pooler-host>:5432/postgres`.
      4. *Test:* within 15 minutes its tenants appear on **Tenants**. A wrong address shows "Couldn't read" with why.
- [ ] *When a platform is ready to show scores to its tenants* (a separate change to that platform, after your go):
      make a key with `openssl rand -hex 32` and set it as `SXC_FEED_KEY_RESTFUL` (or `_TATAMIWAY`, `_MORPHSIGHT`)
      here and on that platform. Until then every platform's feed is off.

## 6. The Core Kit packages (D17)
Nothing to set: no platform uses the packages yet, and nothing here changes a platform.
- [x] *Decided* (19 Dec): platforms get them from **git tags** (D18). Nothing to set: each package is tagged
      automatically after a merge (`tenancy-v0.1.0` and so on, under **Tags** on GitHub), and installing needs no token
      while this repository is public. If you ever make it private, each platform's Render build will need a read token.
- [ ] *Test, after this merges:* on GitHub, SimplexCore > **Tags** lists nine tags ending in `-v0.1.0`. If it doesn't,
      **Actions > Release Core Kit packages** shows why.
- [ ] *Decide* the first adoption, if any, and say "go" for that platform and package. Each one is a separate pull
      request to that platform, behind its own tests, merged the way that platform's changes always are.
- [ ] *Before TatamiWay adopts one:* on its Render service, check the Node version is 20.19 or later (or 22.12+), so
      it can `require()` the packages. Render's **Environment** tab, or `node -v` in its shell.
- [ ] *When a platform adopts `@simplexit/domains`:* make a proof secret with `openssl rand -hex 32` and set it on that
      platform (the name is in its PR, which also says what happens to its existing domains).
- [ ] *Optional, to see it:* `node scripts/probe-admin-ui.mjs --shots /tmp` on a machine with Playwright draws the
      shared admin shell at desktop and phone width.

## Switches, if something goes wrong
- `SXC_MONITOR=off` stops all polling and the monthly rescans at once.
- `SXC_PRESENCE=off` stops scans, social readings and rescans; `SXC_AI=off` stops every model call (scans still run
  without the design grade; social posts are still scored without the AI's reading).
- On a platform: `drop schema simplexcore cascade; drop role simplexcore_reader;`
