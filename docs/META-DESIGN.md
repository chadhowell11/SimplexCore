# The SimplexIT Meta app: Facebook and Instagram, once for every platform

**Status: SimplexCore's side is built (D31, 2026-12-24); no platform uses it yet.** It has only been tried against a stand-in
for Meta. The owner's steps are in `docs/OWNER-STEPS.md` §8; the review answers and recording script in `docs/META-APP-REVIEW.md`. Meta's rules below were read on 2026-12-24, some from stored copies of Meta's pages up to two
months old; check names and rules on the day you apply.

## 1. In short

- **One connection service, run by SimplexCore, serves every platform**, through one shared Meta app or one app per platform,
  all owned by the SimplexIT business (§2). Restful, TatamiWay and MorphSight ask SimplexCore to post
  or read; SimplexCore holds the connection to Meta. SimplexIT is verified once either way.
- A tenant presses **Connect Facebook** in their own platform's admin, agrees on Meta's screen, picks their Page, and
  lands back where they started. They need no Zapier account.
- Approval of each post stays on the platform. SimplexCore only delivers what was approved.
- **OwnHealth is out of scope** (HIPAA); it never gets a key.
- Zapier keeps working beside this. Each tenant moves by connecting once. **Google Business Profile posts still go through
  Zapier**: that is Google's API with its own approval, so this app alone does not end the need for Zapier. **[D55, 2026-12-30:** SimplexCore now has its own Google connection, `docs/GOOGLE-DESIGN.md`.**]**

## 2. One app, or one per platform

SimplexIT's business portfolio is verified once and can own several apps. Approval is given app by app. The build works with
either, and a platform can move to an app of its own later (its tenants then connect again).

| | One SimplexIT app | One app per platform |
|---|---|---|
| Business verification | Once | Once |
| Meta reviews | Once per permission | Once per permission, per platform; the answers and script are mostly reused |
| Name on Meta's consent screen | SimplexIT, so each platform's Connect page must say "Facebook will show SimplexIT, the company behind Restful" | The platform's own |
| If Meta restricts the app | Every platform stops posting | One platform stops |
| New platform | Works from its first day | Starts again |
| Keeping it alive | One app to keep in use | Each app must be used at least every 28 days |

**Decided 2026-12-24 (D32): one app per platform, Restful first.** Each client's
data is kept apart either way (Meta Platform Terms §5): every record names its app, product and tenant.

## 3. What our own app can do that Zapier can't

Compared with the actions Zapier lists for Facebook Pages (post, draft, photo, video, profile photo, post insights; triggers
for comments, mentions, posts and recommendations) and Instagram for Business (publish photos, publish a video as a Reel;
triggers for new and tagged media). Zapier may also offer raw API requests on some apps; this compares its ready-made actions.

"Extra approval" means another permission in App Review with its own description and recording. It never means a new app or
a second business verification, except where the table says so.

| Option | On Zapier | Permission | Extra approval beyond the first review |
|---|---|---|---|
| Post, draft, edit and delete Page posts; keep our copy in step | Post and draft only | `pages_manage_posts`, `pages_read_engagement`, `pages_show_list` | None: first review |
| Schedule on Facebook itself (10 minutes to 30 days ahead) | No | same | None |
| Facebook Stories | No | same | None |
| Show a post by country or city | No | same | None |
| Instagram photos, carousels, Reels | Yes | `instagram_basic`, `instagram_content_publish` | None: first review |
| Instagram Stories | No | same | None |
| Read past posts for the Presence Score of a connected tenant | No | `pages_read_engagement` | None, if the first recording shows it |
| Results per Page and post (views, reactions) | Post insights only | `read_insights`; Instagram: `instagram_manage_insights` | Yes: 2 permissions |
| Reply to and moderate comments from our admin | Reads new Facebook comments; no reply | `pages_read_user_content`, `pages_manage_engagement`; Instagram: `instagram_manage_comments` | Yes: 3 permissions |
| Instant notice of comments and messages (webhooks) | Triggers, for the few events it lists | `pages_manage_metadata` | Yes: 1 permission |
| Messenger and Instagram inbox, with replies | Not in these two apps | `pages_messaging`, `instagram_manage_messages`; the Human Agent feature to reply up to 7 days later | Yes, stricter: Meta has a separate messaging policy, and the reviewer must be able to hold a conversation |
| Lead ad forms straight into a platform | Through a separate Zapier app | `leads_retrieval`, `pages_manage_ads` | Yes |
| Create and report on ads | Through separate Zapier apps | `ads_read`, `ads_management`, Ads Management Standard Access | Yes, the heaviest; it spends clients' money |
| Score a business that has not connected (prospects) | No | Page Public Content Access | Yes: a feature with its own review |
| WhatsApp messages | Through a separate Zapier app | `whatsapp_business_messaging`, `whatsapp_business_management` | Yes: its own use case, two recordings, and payment set up by each client |

**Order.** First review: posting to Facebook and Instagram, including Stories and scheduling. Second: results, comments and
webhooks, which every tenant can use. Third: the inbox. Ads, leads, prospects and WhatsApp only when a client asks. Asking
for a permission the app does not visibly use is a common reason to be refused, so later options are not requested early.

## 4. How it works

- **Apps.** A platform uses its own app when `SXC_META_APP_ID_<PRODUCT>` and `SXC_META_APP_SECRET_<PRODUCT>` are set, else the
  shared one (`SXC_META_APP_ID`, `SXC_META_APP_SECRET`). Every app uses the same three addresses; Meta's calls back are matched
  to an app by its signature.
- **Product keys.** `SXC_META_KEY_<PRODUCT>`, the pattern of the feed and traffic keys. Unset means off (404). Only a
  `directory` platform may have one.
- **Connect.** The platform's server asks SimplexCore for a connect link for one tenant and one return address on that
  tenant's live domains, or its `<slug>.<platform's domain>` address (D44). The link works once and lasts ten minutes. Meta returns to
  `https://core.simplexit.ai/meta/callback`; SimplexCore sends the browser back with a one-time `meta_code`, and nothing counts
  until the platform's server confirms that code for the tenant the person is signed in to. That stops anyone being tricked
  into connecting their Page to somebody else's account.
- **Login setup.** Facebook Login for Business, with a *user* access token configuration. A system-user token needs the
  client to have a business portfolio, which a small business may not have. Page tokens come from the long-lived user token.
- **Tokens** are sealed in SimplexCore's database with a key of their own (`SXC_META_SEAL_KEY`), never logged, and never sent
  to a browser or a platform. A platform sees only the Page's name and the state of the connection.
- **Publish.** The platform posts the approved words, picture addresses, places and time with its own post id. That id makes
  a retry safe: the same id never posts twice. The answer is *posted*, *saved as a draft*, *scheduled*, *refused by Meta* with
  the reason, *not sent* (safe to send again), *reconnect needed*, or *couldn't tell*. *Couldn't tell* is never sent again by
  itself. Neither the words nor the pictures are kept.
- **Meta's calls back.** `/meta/deauthorize` and `/meta/data-deletion`, checked with the app secret, forget the connection for
  every product that person connected. A deletion gets a status page.
- **Console.** A **Meta** page: connections by platform and tenant, what failed, which need reconnecting.
- **Switch.** `SXC_META=off` stops every call to Meta. `lib/meta.js` is the only file that calls Meta (static guard).
- **The watch-only rule is kept.** SimplexCore writes to Meta for a tenant who connected and a post they approved. It still
  writes nothing to a platform's database; the platform calls SimplexCore.

Restful's `lib/meta.js` and `routes/meta.js` (its D336) already do the sign-in, Page choice, posting, disconnect and deletion
for one platform, tested against a stand-in for Meta. That is the starting point here, not a fresh build. It pins Graph API
v25.0; this uses v27.0 (2026-11-04), since a new app starts on the newest version.

### What a platform calls
`Authorization: Bearer <SXC_META_KEY_<PRODUCT>>`, from its server only, at `https://core.simplexit.ai/meta/v1/<product>/<tenant>`.
The platform checks who may act for the tenant and that a person approved the post.

| Call | What |
|---|---|
| `GET /connection` | `state`: `none`, `choose_page`, `connected` or `reconnect`; the Page, the Instagram name, what is wrong |
| `POST /connect` `{return_url}` | `{url, expires_at}`: send the browser there. It comes back to `return_url` with `meta=confirm&meta_code=…`, `meta=cancelled` or `meta=failed` |
| `POST /connect/confirm` `{code}` | Makes the connection real. The Page chosen before is kept if this person can still post to it |
| `GET /pages`, `PUT /page` `{page_id}` | The Pages this person can post to; choose one |
| `POST /connection/check`, `DELETE /connection` | Ask Meta if it still works; disconnect (works even with `SXC_META=off`) |
| `POST /posts` | `{ref, place, kind, message, link, photos: [{url, alt}], video, when, scheduled_for}`. 202 while Instagram prepares the media |
| `GET /posts/:ref` | What became of it |
| `PATCH /posts/:ref` `{message}`, `DELETE /posts/:ref` | Facebook only; Meta offers neither for Instagram |

`place` facebook: `post`, `video`, `story` (photo); `when` `now`, `draft` or `schedule`. `place` instagram: `post` (1 to 10 JPEG
photos), `reel`, `story`; now only. The same `ref` never posts twice; `refused`, `not_sent` and `reconnect` may be sent again under it.

**To confirm in the pilot**, since only a stand-in has answered so far: scheduled posts with several photos, draft videos, picture
descriptions, and whether a Page run through a business portfolio also asks for `ads_read` and `ads_management` on Instagram
(Meta's Instagram page says so for some roles; the first review does not ask for them).

## 5. The order of work

| Step | Who | Waits on |
|---|---|---|
| 1. Business verification of the SimplexIT portfolio | Owner | Meta (reported: up to 14 business days) |
| 2. Create the app, unpublished | Owner | Nothing; can be done now |
| 3. Build §4 in SimplexCore | Claude | Done (D31) |
| 4. Privacy, terms and data-deletion pages for SimplexIT, naming the platforms | Claude | Done, live on simplexit.ai |
| 5. Restful uses SimplexCore for its showroom only | Claude | Built (Restful D404), off until its key is set |
| 6. Pilot with people who have a role on the app | Owner | 2, 3, 5 |
| 7. App Review: descriptions, recording, reviewer sign-in | Claude writes, owner records | 1, 4, 6 |
| 8. Publish the app, then move tenants one at a time | Owner's go per platform | 7 |

Before approval, only people with a role on the app can connect, and what it posts may be visible only to them. So a pilot
proves the flow, not a public post. Meta says most reviews finish within a week; one vendor reports up to 20 days in 2026.

## 6. What App Review needs

- Verified business; app icon 1024×1024 with no Meta logos; category; privacy policy, terms and data-deletion addresses.
- At least one successful call for each permission, within 30 days before submitting.
- For each permission: its own description, and a recording showing the consent screen and the permission in use, in English,
  1080p or better, no sound.
- A sign-in for the reviewer to Restful's showroom that needs no code or email check. Never a real client's account.
- Meta retired its separate Access Verification step in October 2026. Business Verification and App Review remain, and
  Advanced Access brings a yearly Data Use Checkup.
- An app that sits unused for 28 days can lose its access to the API (Platform Terms §7), so the build follows soon after step 2.

## 7. Sources

- Create an app: https://developers.facebook.com/documentation/development/create-an-app.md
- Pages use case: https://developers.facebook.com/documentation/development/create-an-app/pages-use-case
- Instagram use case: https://developers.facebook.com/documentation/development/create-an-app/instagram-use-case.md
- Facebook Login for Business: https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business
- Permissions: https://developers.facebook.com/docs/permissions
- Features: https://developers.facebook.com/documentation/development/features-reference
- App Review: https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/app-review/submission-guide
- Access levels: https://developers.facebook.com/docs/graph-api/overview/access-levels
- App modes: https://developers.facebook.com/documentation/development/build-and-test/app-modes
- Access Verification retired: https://developers.facebook.com/blog/post/2026/10/09/retiring-access-verification-for-tech-provider-apps/
- Platform Terms: https://developers.facebook.com/terms/dfc_platform_terms
- Graph API v27.0: https://developers.facebook.com/blog/post/2026/11/04/introducing-graph-api-v27-and-marketing-api-v27/
- Page posts: https://developers.facebook.com/documentation/pages-api/posts
- Page Stories: https://developers.facebook.com/documentation/video-api/page-stories-api
- Instagram publishing: https://developers.facebook.com/documentation/instagram-platform/content-publishing
- WhatsApp: https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers
- Zapier: https://zapier.com/apps/facebook-pages/integrations and https://zapier.com/apps/instagram-for-business/integrations
- Review times (a vendor's report): https://bundle.social/blog/meta-app-review-20-days
- Verification documents (third party): https://tofuads.com/resources/meta-business-verification-documents
