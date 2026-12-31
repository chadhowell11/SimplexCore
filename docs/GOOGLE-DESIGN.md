# Google Business Profile, through SimplexCore (D55)

## 1. What it is
- One Google Cloud project, owned by SimplexIT and approved by Google on 29 December 2026, serves every platform. A tenant never needs a project, a key or
  a Zapier account of their own.
- In their platform's admin, a tenant presses **Connect Google**, agrees on Google's own screen, picks their profile, and lands back where they started.
  From then on the platform can read and answer their reviews, post updates, events, offers and photos, and read and change their hours.
- **A person at the business approves everything that shows on Google.** The platform says so with `approved: true`; without it SimplexCore refuses
  and Google hears nothing. SimplexCore writes nothing on its own.
- **OwnHealth is out of scope** and is refused even with a key set.
- Zapier keeps working beside this. Nothing changes on a platform until that platform is changed to call this, tenant by tenant.

## 2. The parts
| Part | Job |
|---|---|
| `lib/google-business.js` | The only file that calls Google Business Profile or Google's sign-in (guarded) |
| `lib/google-store.js` | Connections and posts, and forgetting them |
| `lib/logic/google-post.js` | Pure: what may be sent, and what Google's answers mean |
| `routes/google.js`, `routes/google-admin.js` | The platforms' calls and Google's way back; the console's |
| `lib/return-address.js` | A tenant's own live address, shared with Meta |
| Console > **Google** | Who is connected, what didn't go out, what is still to set |

## 3. Connecting
1. The platform's server asks for a link: `POST /connect` with a `return_url` at one of the tenant's own live addresses. The link works once, for ten minutes.
2. The person agrees on Google. Google sends them to `https://core.simplexit.ai/gbp/callback`, and they go on to `return_url` with `google=confirm` and
   `google_code=…`, or `google=cancelled`, `not_allowed` (the box was left unticked) or `failed`.
3. The platform checks that this browser is signed in to that tenant, then confirms: `POST /connect/confirm {code}`. Until then nothing is connected, so nobody can
   be tricked into connecting their profile to someone else's account.
4. The platform lists the profiles (`GET /locations`) and saves the one picked (`PUT /location`). Connecting again keeps the profile when the new person can manage it too.

States: `none`, `choose_location`, `connected`, `reconnect` (Google no longer accepts the permission, or the person no longer manages the profile). Google being
down is never `reconnect`.

## 4. The calls
All under `https://core.simplexit.ai/gbp/v1/<platform>/<tenant id>`, from the platform's server, with `Authorization: Bearer <SXC_GBP_KEY_<PLATFORM>>`. Errors are
`{code, message, request_id}`, and the message can be shown to the tenant.

| Call | Body | Answer |
|---|---|---|
| `GET /connection`, `POST /connection/check` | | `{state, location: {id, title, address, verified}, problem, connected_at}` |
| `DELETE /connection` | | `{disconnected, removed_on_google}` |
| `POST /connect` | `{return_url}` | `{url, expires_at}` |
| `POST /connect/confirm` | `{code}` | the connection |
| `GET /locations`; `PUT /location` | `{location_id}` | `{locations: [{id, title, address, verified, chosen}]}`; the connection |
| `GET /reviews?page_token=` | | `{reviews, total, average, next_page_token}`, 50 a page, latest change first |
| `GET /reviews/<id>` | | `{review}` as Google has it now, for a last look before replying; 404 `GOOGLE_GONE` when the guest deleted it |
| `PUT /reviews/<id>/reply` | `{approved, comment}` | `{reply: {comment, updated_at, state}}`; writes or replaces |
| `DELETE /reviews/<id>/reply` | | `{reply: null}` |
| `GET /hours`; `PUT /hours` | `{approved, regular?, special?}` | `{regular, special}` as Google has them; a part left out is left alone |
| `POST /posts` | `{approved, ref, kind, message, photo?, button?, event?, offer?, category?}` | `{post: {ref, kind, state, detail, permalink, can_send_again, …}, repeat?}` |
| `GET`, `PATCH`, `DELETE /posts/<ref>` | `PATCH`: `{approved, message}` | `{post}` |

- `kind`: `update` (default), `event`, `offer`, `photo`. `button.type`: `book`, `order`, `shop`, `learn_more`, `sign_up`, `call`.
- `ref` is the platform's own id for the post. The same `ref` never posts twice; the same `ref` with other contents is 409 `REF_USED`.
- Post states: `posted`, `processing` (Google is still checking it; asked again by itself), `rejected` (Google took it down), `refused`, `not_sent` and `reconnect` (nothing reached
  the profile, may be sent again), `unknown` (no clear answer: look at the profile; never sent again by itself), `deleted`.
- There is no scheduling here. A platform holds an approved post until its time and sends it then.
- `NOT_VERIFIED` (409) on reviews: Google shows none for an unverified profile, which is not the same as having none.
- Google has no message to tell us about a new review in this build; a platform asks for the first page as often as it needs, sharing 300 calls a minute among all platforms.

## 5. Google's rules, and how each is kept
Read 29 December 2026: [who can apply](https://developers.google.com/my-business/content/prereqs), [policies](https://developers.google.com/my-business/content/policies).

| Rule | Here |
|---|---|
| Replies and changes need the business's authority | `approved: true`, from a person, for exactly this |
| Google's content is kept 30 days at most | Reviews and hours are never kept. A profile's name and address are read again weekly and dropped at 28 days; a post's link at 28 days |
| A business can leave, within 7 business days | At once: our copy of the permission is deleted, and Google's is taken back when no other tenant relies on the same Google account (Google's is one per person for the whole project) |
| Tell a business about changes a tool made to its profile within 48 hours | Each change is asked for by its own staff and answered on the spot. A platform that ever automates one must add a notice |
| Don't suggest that Google endorses us | Words on every platform: "Connect Google", never "Google partner" |

Limits checked before sending: a reply is 4,096 bytes; a post is 1,500 characters and an event's title 58. The two post limits are the commonly published ones, not from Google's
API pages; if they are wrong, Google refuses and we say so.

What [simplexit.ai's privacy policy](https://simplexit.ai/privacy.html#google) says about Google is a promise this code and both platforms keep; change them together.

## 6. Choices
- **Reviews use Google's established API (v4), not the newer Business Profile Reviews API**, which Google marks v1alpha and says can still change. v4 has no announced end. Only
  `lib/google-business.js` changes if we move.
- **A permission is sealed** with its own key (`SXC_GBP_SEAL_KEY`) and never leaves. The one-hour access tokens are kept in memory only.
- **One OAuth client**, unlike Meta's app per platform. Google's screen therefore says SimplexIT, whichever platform the person came from; each platform's Connect page should say so first.

## 7. Known risks
- **Google's screen for outside businesses.** While the app is in Testing, only listed test users can connect (100 at most) and their permission ends after 7 days. Published
  but unverified, Google warns people and allows 100 new users in total. Developers also report (July to October 2026,
  [Google's forum](https://discuss.google.dev/t/oauth-business-manage-shown-as-non-sensitive-in-auth-platform-but-backend-blocks-all-external-users-with-error-403-access-denied-no-submit-for-verification-path-exists/384175))
  that this permission can't be submitted for verification while people outside the test list are blocked with "Error 403: access_denied". Google hadn't answered there. So one outside account is tried
  before any client is promised this. If it is blocked, clients stay on Zapier while we ask Google.
- **Only tried against a stand-in for Google** (`test/helpers/fake-google.js`) until the owner's first real connection.
