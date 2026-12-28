# App Review: what to type and what to record

For the Restful app, matched to Restful's own screens (its D404); the showroom is the demo restaurant. TatamiWay's app has its
own answers and recording at the end; everything about the business and the settings is the same. This is the first review: posting to Facebook and Instagram. **Don't submit until the pilot has really posted with this app**: every sentence below must be
something the recording shows. Meta's form changes, so match by meaning, not by position.

Checked against Meta's own pages on 28 Dec 2026 ([submission guide](https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/app-review/submission-guide),
[business verification](https://developers.facebook.com/documentation/development/release/business-verification),
[screen recordings](https://developers.facebook.com/docs/app-review/submission-guide/screen-recordings)). What matters most:
- Until the business is verified, nobody outside it can grant these permissions. Meta asks for verification inside the review request if it isn't done.
- **Request advanced access** stays gray until a permission has really been used, and can take up to 2 days after that. The use must be within 30 days of submitting.
- The separate Access Verification form for tech providers is [retired](https://developers.facebook.com/blog/post/2026/10/09/retiring-access-verification-for-tech-provider-apps/). Don't look for it.
- Reviewers connect with their own Facebook test accounts. Never give them yours. Decisions usually come within a week.

## Before submitting
- [ ] The business shows as verified, and the app is connected to that portfolio.
- [ ] App settings > Basic: icon (`docs/brand/meta/`), category Business and Pages, privacy `https://simplexit.ai/privacy.html`,
      terms `https://simplexit.ai/terms.html`, data deletion callback `https://core.simplexit.ai/meta/data-deletion`.
- [ ] App purpose, if asked: **Clients** (restaurants we don't own will use it), not "Yourself or your own business".
- [ ] Each permission below was used in the last 30 days: connect once and post once to each place. If one is still gray 2 days later (most likely
      `business_management`), open Meta's Graph API Explorer, choose this app, add that permission and run `me/businesses` once.
- [ ] A reviewer sign-in to the platform's demo account that needs no code or email check, tried in a private window. Never a
      real client's account.
- [ ] The Facebook account used in the recording manages a Page held in a business portfolio, with a linked Instagram business account.
      For Restful that is Restful's own Page: the showroom already posts there and every post says it is a demo, so no test Page is needed.
- [ ] In the showroom: Social posts > Setup > untick **Review on Facebook first** and save, so an approved post is published and not
      saved as a draft. Under Instagram, press **Post there too**. Then press **Disconnect**, so the recording starts unconnected.
- [ ] After recording, leave the showroom **disconnected** until Meta answers. The reviewer connects a Page of their own there, and a connection
      left in place would let them post to ours. The showroom's own posts pause until then; afterwards connect again and choose our Page.

## What the app does (the general description)
> Restful is software restaurants use to run their websites and daily work. In Social posts, Restful drafts a post for the
> restaurant, for example about an event or a special it published in Restful. A manager or owner reviews it, can edit it, and
> approves it. Our app then publishes that approved post to the restaurant's own Facebook Page and Instagram account. A restaurant
> connects its own Page, chooses which one, and can disconnect at any time, which deletes our access immediately. Nothing is
> published without a person's approval. We don't use Meta data for advertising, and we don't sell or share it.

## Each permission
| Permission | How we use it (paste) | What the recording must show |
|---|---|---|
| `pages_show_list` | After a manager connects Facebook, we list the Pages they manage so they can choose the one Restful will post to. | The list of Pages, and one being chosen |
| `business_management` | Many small businesses hold their Page in a business portfolio. We use this only to include those Pages in the list the manager chooses from. We don't read or change any other portfolio setting. | The chosen Page is one owned by a portfolio |
| `pages_read_engagement` | We read the chosen Page's name and whether our connection still works, so the manager sees which Page is connected and can check it. | The connected Page's name in Setup, and **Check the connection** |
| `pages_manage_posts` | We publish the post a manager approved to the Page they chose, either at once or on its planned day. | Approve, then the same post on the Page |
| `instagram_basic` | We read the ID and username of the Instagram business account linked to the chosen Page, so the manager sees which account will be posted to. | The Instagram name in Setup |
| `instagram_content_publish` | We publish the photo post a manager approved to that Instagram account. | Approve, then the same post on Instagram |

Every sentence matches what Restful does today. Don't add what SimplexCore could do but Restful doesn't offer yet (Reels, Stories,
correcting or deleting a post).

## The recording
1080p or better, English, no sound, one take, about three minutes. Set the screen to 1440 wide or less, use the mouse, and make the pointer
bigger. Slow down on each screen. Add a caption for each step (iMovie is enough). Hide bookmarks and other tabs. Start signed out of Restful,
because Meta wants to see the whole sign-in. Meta asks for a recording for each permission: upload this same one each time.

1. Open `https://resteasy.restful.menu/admin` and sign in as the reviewer account.
2. Open **Social posts**, then the **Setup** tab, and choose **Facebook**. Caption: *This restaurant has not connected Facebook.*
3. Press **Continue with Facebook**. On Meta's screen, stop on the list of permissions for three seconds. Choose the Page and its
   Instagram account, and allow everything.
4. Back in Setup, press **Choose your page** (or **Change page**), choose the Page and confirm it. Caption: *pages_show_list, business_management.*
5. Show the connected Page's name, press **Check the connection**, and show the Instagram name. If Instagram says it isn't posting
   there, press **Post there too**. Caption: *pages_read_engagement, instagram_basic.*
6. Open the **Posts** tab. Read a draft, then press **Approve and send now** and confirm. Caption: *A manager approves every post.*
7. Open the Facebook Page in a new tab and show the post. Caption: *pages_manage_posts.*
8. Open the Instagram account and show the same post. Caption: *instagram_content_publish.*
9. Back in Setup, press **Disconnect**, confirm, and show **Continue with Facebook** again. Caption: *Our access is deleted
   immediately.*

Instagram can take a minute to prepare the picture. Reload the Posts tab until it says the post is there before step 8.

## Data handling (the same for every SimplexIT app)
- Service providers with access to Meta's data: **Yes**. Render and Supabase, each for IT solutions and services (cloud storage and processing), United States.
- Responsible for the data: `SIMPLEXIT, LLC`, United States.
- National security requests in the past 12 months: the owner answers this each time.
- Policies for public authority requests: the first four boxes, as `docs/AUTHORITY-REQUESTS-POLICY.md` promises.

`public_profile`, if it is listed:
> We read only the ID of the person who connects Facebook, so we can remove our access when they disconnect or ask for their data to be deleted. We don't
> read or show their name or photo.

## Notes for the reviewer (paste, with the sign-in filled in on Meta's form only)
Meta shows these boxes only after App settings > Basic has a **Website** platform (`https://restful.menu/`, also in App domains).

**Instructions for accessing the app:**
> This app uses Facebook Login for Business and Meta's Graph API. A restaurant manager signs in to Restful with an email and password, then uses Facebook
> Login only to connect the restaurant's own Facebook Page and its linked Instagram business account, so posts they approve can be published there. It is
> not used to sign in to Restful.
>
> To test: 1. Sign in at https://resteasy.restful.menu/admin with the account in the test credentials box below. 2. Open Social posts, then Setup, and press
> Continue with Facebook. 3. Choose a Page, then press Post to this page. If Instagram shows Post there too, press it. 4. Open the Posts tab, and on any
> draft with a picture press Approve and send now. The post appears on the Page and on Instagram. 5. In Setup, press Disconnect to remove our access.
>
> This is our own demo restaurant and its data is invented. No payment is needed.

- Is Facebook Login integrated: **Yes**. Test credentials: the reviewer's email and password. Keep that account working for a year.
- Gift codes and geographic limits: empty. Supporting documentation: the recording.

## While Meta decides (every app)
- Keep a draft with a picture waiting in the demo account, **moved to a day about four weeks out**. A draft can't be approved once its time has passed, so
  one planned for this week would leave the reviewer with nothing to send. If the review runs long, move it again.
- Leave the demo account disconnected, and don't change the reviewer's sign-in.

## Lessons from the first two
- If Meta shows "Continue as ..." instead of the permissions, the app was connected before. Disconnect it everywhere, remove it in Facebook's
  **Business integrations**, and record the connection again.
- Meta's **Pre-fill from another app** copies only from an app that has been submitted.

## If Meta refuses
Read the reason for each permission; one can be refused while the others pass. The usual causes: the recording doesn't show the
permission in use, the consent screen is cut off, or the sign-in didn't work. Fix that one thing and submit that permission again.

# TatamiWay's app
A separate app with its own review. "Before submitting" and "If Meta refuses" above apply as they are, except the last item: here the
setting is **Save each post as a draft on Facebook** (untick it, then save). Use the test dojo from `docs/OWNER-STEPS.md` section 9 D, never the
public demo dojo and never a client's. Use Tatami Way's own Page and Instagram (the owner's choice, 28 Dec; no test Page). The test
dojo's posts carry no demo line, so word the test post to say it is a test, and delete it once Meta approves. Before recording, **Disconnect** both the test
dojo and the public demo dojo: while either is connected, Meta may skip the permission screens. Leave both disconnected until Meta answers.

## What the app does (the general description)
> Tatami Way is software martial arts schools use to run their websites and daily work. In Social posts, Tatami Way drafts a post about something
> the school already published on its website, such as a program, an upcoming event or a past event in its gallery. An admin of the school reviews it, can edit it, and
> approves it. Our app then publishes that approved post to the school's own Facebook Page and Instagram account. A school connects its own Page,
> chooses which one, and can disconnect at any time, which deletes our access immediately. Nothing is published without a person's approval. We
> don't use Meta data for advertising, and we don't sell or share it.

## Each permission
| Permission | How we use it (paste) | What the recording must show |
|---|---|---|
| `pages_show_list` | After an admin of the school connects Facebook, we list the Pages they manage so they can choose the one Tatami Way will post to. | **Choose your page**, the list, and one being chosen |
| `business_management` | Many small schools hold their Page in a business portfolio. We use this only to include those Pages in the list the admin chooses from. We don't read or change any other portfolio setting. | The chosen Page is one owned by a portfolio |
| `pages_read_engagement` | We read the chosen Page's name and whether our connection still works, so the admin sees which Page is connected and can check it. | "Connected to" with the Page's name, and **Check it works** |
| `pages_manage_posts` | We publish the post an admin approved to the Page they chose, either at once or on its planned day. | Approve, send, then the same post on the Page |
| `instagram_basic` | We read the ID and username of the Instagram business account linked to the chosen Page, so the admin sees which account will be posted to. | The Instagram name in Setup |
| `instagram_content_publish` | We publish the photo post an admin approved to that Instagram account. | Approve, send, then the same post on Instagram |

## The recording
The same rules as above: 1080p or better, English, one take, a caption for each step. Have one draft with a photo ready under **Waiting for you**.

1. Signed out, open the test dojo's `/admin-social` and sign in as the reviewer account.
2. Open **Setup** and choose **Facebook, connected directly**. Caption: *This school has not connected Facebook.*
3. Press **Connect Facebook**. On Meta's screen, stop on the list of permissions for three seconds. Choose our Page and its Instagram
   account, and allow everything.
4. Back in Setup, press **Choose your page**, pick our Page and press **Post here**. Caption: *pages_show_list, business_management.*
5. Show the connected Page's name, press **Check it works**, and tick **Also post to** the Instagram account. Caption: *pages_read_engagement,
   instagram_basic.*
6. Open **Posts**. Read the draft, approve it, then press **Send now**. Caption: *An admin approves every post.*
7. Open the Facebook Page in a new tab and show the post. Caption: *pages_manage_posts.*
8. Open the Instagram account and show the same post. Caption: *instagram_content_publish.* Instagram can take a minute.
9. Back in Setup, press **Disconnect**, confirm, and show **Connect Facebook** again. Caption: *Our access is deleted immediately.*

## Notes for the reviewer (paste, with the test dojo's address and sign-in filled in on Meta's form only)
Add the **Website** platform first (`https://tatamiway.com/`, also in App domains). The other boxes are as for Restful.

**Instructions for accessing the app:**
> This app uses Facebook Login for Business and Meta's Graph API. An admin of a martial arts school signs in to Tatami Way with an email and password, then
> uses Facebook Login only to connect the school's own Facebook Page and its linked Instagram business account, so posts they approve can be published
> there. It is not used to sign in to Tatami Way.
>
> To test: 1. Sign in at (the test dojo's address)/admin-social with the account in the test credentials box below. 2. Open Setup, choose Facebook, connected
> directly, and press Connect Facebook. 3. Choose a Page and press Post here, then tick Also post to for its Instagram account. 4. Open the Posts tab. On any
> draft with a picture press Approve, then Send now. The post appears on the Page and on Instagram. 5. In Setup, press Disconnect to remove our access.
>
> This is our own test school and its data is invented. No payment is needed.
