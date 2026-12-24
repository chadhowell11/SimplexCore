# The SimplexIT Meta app: Facebook and Instagram, once for every platform

**Status: design, 2026-12-24 (D30). Nothing is built and no platform is changed.** The owner's steps are in
`docs/OWNER-STEPS.md` §8. Meta's rules below were read on 2026-12-24, some from stored copies of Meta's pages up to two
months old; check names and rules on the day you apply.

## 1. In short

- **One Meta app, owned by SimplexIT, serves every platform.** Restful, TatamiWay and MorphSight ask SimplexCore to post
  or read; SimplexCore holds the connection to Meta. One verification, one app secret, and one review per permission.
- A tenant presses **Connect Facebook** in their own platform's admin, agrees on Meta's screen, picks their Page, and
  lands back where they started. They need no Zapier account.
- Approval of each post stays on the platform. SimplexCore only delivers what was approved.
- **OwnHealth is out of scope** (HIPAA); it never gets a key.
- Zapier keeps working beside this. Each tenant moves by connecting once. **Google Business Profile posts still go through
  Zapier**: that is Google's API with its own approval, so this app alone does not end the need for Zapier.

## 2. One app, and what it costs

This replaces the plan in Restful's D336 (each product with its own app).

| | One SimplexIT app | One app per platform |
|---|---|---|
| Meta reviews | Once per permission | Once per permission, per platform |
| Name on Meta's consent screen | SimplexIT, so each platform's Connect page must say "Facebook will show SimplexIT, the company behind Restful" | The platform's own |
| If Meta restricts the app | Every platform stops posting | One platform stops |
| New platform | Works from its first day | Starts again |

If one platform later needs its own name on the screen, the design allows a second app: a connection records which app made
it. Each client's data must be kept apart (Meta Platform Terms §5), so every record names its product and tenant.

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

- **Product keys.** `SXC_META_KEY_<PRODUCT>`, the pattern of the feed and traffic keys. Unset means off (404). Only a
  `directory` platform may have one.
- **Connect.** The platform's server asks SimplexCore for a connect link for one tenant and one return address on that
  tenant's registered domains. The link is signed, works once and lasts ten minutes. Meta returns to
  `https://core.simplexit.ai/meta/callback`; SimplexCore keeps the connection and sends the browser back.
- **Login setup.** Facebook Login for Business, with a *user* access token configuration. A system-user token needs the
  client to have a business portfolio, which a small business may not have. Page tokens come from the long-lived user token.
- **Tokens** are sealed in SimplexCore's database with a key of their own (`SXC_META_SEAL_KEY`), never logged, and never sent
  to a browser or a platform. A platform sees only the Page's name and the state of the connection.
- **Publish.** The platform posts the approved words, picture addresses, places and time with its own post id. That id makes
  a retry safe: the same id never posts twice. The answer is *posted*, *saved as a draft*, *scheduled*, *refused by Meta* with
  the reason, *reconnect needed*, or *couldn't tell*. *Couldn't tell* is never retried blindly.
- **Meta's calls back.** `/meta/deauthorize` and `/meta/data-deletion`, checked with the app secret, forget the connection for
  every product that person connected. A deletion gets a status page.
- **Console.** A **Meta** page: connections by platform and tenant, what failed, which need reconnecting.
- **Switch.** `SXC_META=off` stops every call to Meta. `lib/meta.js` is the only file that calls Meta (static guard).
- **The watch-only rule is kept.** SimplexCore writes to Meta for a tenant who connected and a post they approved. It still
  writes nothing to a platform's database; the platform calls SimplexCore.

Restful's `lib/meta.js` and `routes/meta.js` (its D336) already do the sign-in, Page choice, posting, disconnect and deletion
for one platform, tested against a stand-in for Meta. That is the starting point here, not a fresh build. It pins Graph API
v25.0; v26.0 came out on 2026-07-29 and a newer one is reported, so the version is chosen at build time.

## 5. The order of work

| Step | Who | Waits on |
|---|---|---|
| 1. Business verification of the SimplexIT portfolio | Owner | Meta (reported: up to 14 business days) |
| 2. Create the app, unpublished | Owner | Nothing; can be done now |
| 3. Build §4 in SimplexCore | Claude | Owner's go |
| 4. Privacy, terms and data-deletion pages for SimplexIT, naming the platforms | Claude drafts, owner signs off | Where the site lives |
| 5. Restful uses SimplexCore for its showroom only | Claude | Owner's go for a change to Restful |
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
- Page posts: https://developers.facebook.com/documentation/pages-api/posts
- Page Stories: https://developers.facebook.com/documentation/video-api/page-stories-api
- Instagram publishing: https://developers.facebook.com/documentation/instagram-platform/content-publishing
- WhatsApp: https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers
- Zapier: https://zapier.com/apps/facebook-pages/integrations and https://zapier.com/apps/instagram-for-business/integrations
- Review times (a vendor's report): https://bundle.social/blog/meta-app-review-20-days
- Verification documents (third party): https://tofuads.com/resources/meta-business-verification-documents
