# Telemetry: website visits, item interest and admin use, once for every platform

**Status: approved; SimplexCore's side (step 1 of §10) is built (D27, 2026-12-22). No platform sends anything yet.** Every
step that changes a platform still waits for the owner's go. What the build settled is in D27. It turns the website
analytics proposal written from Restful into a SimplexCore service. OwnHealth is out of scope throughout.
Platform facts were read from each repository's `main` on 2026-12-22; live sites were not checked.

## 1. In short

- SimplexCore owns the format, the collector, the daily counts, the reports and one console view. Each platform keeps a
  small `/e` route on its own domain, its own permissions and its own admin page.
- **Only counts leave a platform.** Its server adds up a few seconds of events and sends "3 visits from Google on phones".
  SimplexCore never receives a single visit, an internet address, a visitor id or a raw web address.
- Orders, requests and sign-ups are counted **on the platform's server when they succeed**, never by the browser. Each
  night the platform also sends its own database totals for the day, so a lost count shows up instead of hiding.
- Admin use is counted by page, action and staff role. Never a person.
- Visits and follow-through sit **beside** the Presence Score as "Results", not inside the 100 points (§9).
- A tenant with no tracking reads "Not measured yet", never zero.

## 2. What exists, and what this builds on

| Already here | How telemetry uses it |
|---|---|
| `products` with `data_scope` | Only a `directory` platform may send counts, so OwnHealth (`activity_only`) is refused by the same rule that refuses it a feed key |
| `SXC_FEED_KEY_<PRODUCT>` and `feedAuthorized()` | The same pattern (one key per platform, 32+ characters, constant-time compare, unset means 404 and off) with a key of its own, so turning on telemetry doesn't turn on the Presence feed |
| `core.tenants` | Names for the console; a tenant id not in the directory is kept and flagged |
| `core.company_links` | Joins a tenant's counts to its company, and so to its Presence Score |
| Presence checks with `source: 'platform'` | The precedent for "not checked until the business is on a platform" |
| Monitor ticks, advisory locks, alert outbox | Pruning, and "this platform stopped sending" |
| Core Kit (`packages/`, D17) | A new package, `@simplexit/telemetry`, holds the shared `/e` logic. The roadmap already lists telemetry as the kit's missing piece |
| Console **Activity** page | Stays what it is, sign-in counts. The new page is **Traffic** |

On the platforms:

- **Restful** has no visit counting. It already counts opens of its social posts' short links, and its order call is
  idempotent and says whether the order is new (`created`), which is exactly where to count it. Restaurant pages carry
  private tokens in some addresses (`/order/<token>`, `/visit/<token>`, `/v/<token>`).
- **TatamiWay** has one empty analytics slot in every tatamiway.com page, and its privacy page promises to update that
  section before any analytics tool is added. Trial and contact forms are saved on the server.
- **MorphSight** already has a `track()` function with five marketing events and no provider chosen. It could point here.

**A rule this changes.** `CLAUDE.md` says SimplexCore reads a platform in exactly two ways and no platform calls it with
data. Telemetry adds a third: a platform *sends* counts. SimplexCore still never writes to a platform. The owner
amended the rule on 2026-12-22 (D27).

## 3. How it flows

```
Visitor's browser        small script, sendBeacon, no cookie, nothing stored on the device
   │ POST /e              same domain as the page
   ▼
Platform server          works out the tenant from the domain; checks names and item ids; drops bots;
   │                     works out the source; adds to counts in memory
   │ every 10 s          POST /collect/v1/counts/<product>   (a batch of counts, platform key)
   │ every night         PUT  /collect/v1/days/<product>/<day>   (its own database totals)
   ▼
SimplexCore              core.telemetry_daily, core.telemetry_days
   │
   ├─ GET /feed/v1/traffic/<product>/<tenant>  ──▶ the platform's own admin page
   └─ GET /api/traffic                          ──▶ the console's Traffic page
```

The page never waits for any of this. If SimplexCore is down, the platform keeps up to 15 minutes of counts in memory and
then drops them. A platform restart flushes first; a crash can lose up to 10 seconds, or whatever was waiting if
SimplexCore was also down. The nightly totals show any gap in orders. Lost visits can't be recovered.

## 4. The event format

### 4a. Browser to platform: `POST /e`

```json
{ "v": 1, "e": "item_view", "p": "dish", "i": "<public item id>", "r": "www.google.com", "s": "newsletter", "n": true }
```

| Field | Meaning |
|---|---|
| `e` | `page_view`, `item_view` or `action` |
| `p` | A page type from the platform's list. **Never the address** |
| `i` / `a` | A public item id, or an action name |
| `r` | The referring site's hostname only |
| `s` | The page's `utm_source` or `src` tag, if any; `powered_by` when `utm_campaign` says so |
| `n` | True when the browser says this was a real navigation, not a reload or the Back button |

The server decides everything that matters: tenant (from the domain), day (in the tenant's time zone), source and device
class. It answers `204` whatever happens. It refuses a body over 1 kB, a page or action not on its list, an item that
isn't published for that tenant, and too many requests from one address (the address is used for that limit only).

**A visit** is a `page_view` with `n` true whose referrer isn't one of the tenant's own domains. The proposal used the
referrer alone, but a reloaded page keeps its original referrer, so every refresh would count as a new visit.
The number is always called "visits", never "people".

**Sources:** `google`, `other_search`, `facebook`, `instagram`, `email`, `qr`, `powered_by` (the "Powered by" link),
`other_site`, `direct`, `unknown`. A tag wins over the referrer. QR codes, emails and Google Business Profile links need
a tag, or they count as direct (or as plain Google).

### 4b. Platform to SimplexCore: counts

```json
{ "v": 1, "batch": "<uuid>",
  "rows": [
    { "tenant": "<id>", "surface": "site",  "day": "2026-12-22", "event": "visit", "page": "menu", "source": "google", "device": "phone", "n": 3 },
    { "tenant": "<id>", "surface": "site",  "day": "2026-12-22", "event": "item_view", "page": "dish", "item": "<id>", "n": 5 },
    { "tenant": "<id>", "surface": "site",  "day": "2026-12-22", "event": "item_ordered", "item": "<id>", "n": 1, "units": 2 },
    { "tenant": "<id>", "surface": "admin", "day": "2026-12-22", "event": "page_view", "page": "menus", "role": "manager", "n": 4 }
  ] }
```

- Retries are safe by **batch id**, not by event: SimplexCore applies a batch once and remembers its id for 48 hours.
- `item_view` rows carry no source or device, and `page_view` rows no source. Only `visit` carries both. That keeps the
  table small and stops rare combinations describing one person's visit.
- The platform's own site (restful.menu) uses the reserved tenant `_platform`.
- An item's name may be sent once a day so the console can show it. A platform's own page looks names up itself.

### 4c. Names

Each platform keeps the strict list `/e` checks against. SimplexCore keeps a data file per platform with the label for
each name and which actions are **outcomes** (used for follow-through). A well-formed name it doesn't know is kept and
shown as "unlabelled", so a platform release never loses counts because SimplexCore wasn't updated first.

| | Outcomes (server, on success) | Taps (browser) | Items |
|---|---|---|---|
| Restful restaurants | `order_placed`, `request_sent`, ~~`list_joined`~~ **[D29:** not counted yet**]** | `call_tap`, `directions_tap` | dishes |
| restful.menu | `demo_requested`, `support_requested` | `call_tap`, `showroom_open` | none |
| TatamiWay (later) | `trial_requested`, `inquiry_sent` | `call_tap`, `directions_tap` | programs |
| MorphSight stores (D50) | `inquiry_sent`, `order_placed` (a purchase request) | `call_tap`, `email_tap`, `directions_tap` | animals |
| morphsight.net (D50) | `build_requested`, `message_sent` | `start_free_tap`, `build_tap`, `call_tap`, `email_tap` | none |

`list_joined` is an outcome to report but not part of follow-through: it usually comes with an order or request and
would count the same visit twice.

## 5. In SimplexCore

### 5a. Tables (the next migration)

```sql
create table if not exists core.telemetry_daily (
  product_key text not null references core.products(key) on delete cascade,
  tenant_id   text not null check (length(tenant_id) between 1 and 200),
  surface     text not null check (surface in ('site', 'admin')),
  day         date not null,                       -- the tenant's local day
  event       text not null check (event in ('visit', 'page_view', 'item_view', 'action', 'item_ordered')),
  page        text not null default '',
  action      text not null default '',
  item        text not null default '',
  source      text not null default '',
  device      text not null default '',
  role        text not null default '',
  n           bigint not null check (n > 0),
  units       bigint not null default 0 check (units >= 0),   -- plates, for item_ordered
  primary key (product_key, tenant_id, surface, day, event, page, action, item, source, device, role),
  check (surface = 'admin' or role = '')
);
create table if not exists core.telemetry_batches (              -- pruned after 48 hours
  product_key text not null references core.products(key) on delete cascade,
  batch_id    uuid not null,
  received_at timestamptz not null default now(),
  primary key (product_key, batch_id)
);
create table if not exists core.telemetry_days (                 -- one row per tenant per finished day
  product_key text not null references core.products(key) on delete cascade,
  tenant_id   text not null,
  day         date not null,
  totals      jsonb not null default '{}'::jsonb,                -- the platform's own database totals
  closed_at   timestamptz not null default now(),
  primary key (product_key, tenant_id, day)
);
```

Claiming the batch id and adding its counts is one SQL statement. Tried on a scratch Postgres with this schema: the same
batch sent twice, and six times at once, counted once each time.

**Why `telemetry_days` matters.** A quiet day and a broken tracker look the same in the counts. The nightly call names
every tracked tenant, including those with nothing to report. So *closed with no rows* is a true zero, *not closed* is
"couldn't tell", and the first closed day is "tracking since".

**Size.** Assuming 150 rows per tenant per day (a guess to check in the pilot), 10 tenants over 25 months came to
1.14 million rows and 355 MB on the scratch database, and a 90-day item report read in about 10 ms. A hundred tenants
would be about 3.5 GB, so check the Supabase plan's size before then. If it matters, days older than 13 months can be folded into months.

**Limits.** A batch is at most 2,000 rows and 256 kB. A day is accepted from three days ago to tomorrow. A tenant gets at
most 2,000 different rows a day; past that, new ones go to `(other)`, so junk sent to a public `/e` can't fill the
database. Counts are kept 25 months.

### 5b. Routes

| Route | Who | What |
|---|---|---|
| `POST /collect/v1/counts/:product` | Platform key | Applies one batch. `202`, or `200` for a repeat. `503` when not stored: send it again |
| `PUT /collect/v1/days/:product/:day` | Platform key | Closes a day with the platform's totals. Sending it again replaces it |
| `GET /feed/v1/traffic/:product/:tenant?days=7\|30\|90` | Platform key | One tenant's site report. Never the admin counts |
| `GET /api/traffic`, `/api/traffic/:product/:tenant` | Operators | Across platforms; one tenant, with admin use |

- **Key:** `SXC_TRAFFIC_KEY_<PRODUCT>`, held only by that platform's server. It reaches that platform's data and nothing
  else, and unset means the service is off for it. The platform itself checks that a user may see a tenant.
- `SXC_TELEMETRY=off` is the emergency switch: the collector answers `503`, platforms drop counts, pages are unaffected.
- The key is checked before the body is read.

A report always carries `since`, `closed_through` and one state: `ok`, `not_started`, `too_little` or `stale` (nothing
closed for two days). A report that can't be read is a `503`, and the page says "couldn't load", never 0.

### 5c. Console: the Traffic page

Tabs **Websites** (visits, sources, follow-through per tenant and platform, against the period before) and **Admin use**
(§7). One attention item when a platform hasn't closed a day for two days.

## 6. Dishes viewed and ordered

- **Viewed:** `item_view` when a guest opens a dish's page or its pop-up on the menu. Scrolling past it isn't a view.
- **Ordered:** the server records one `item_ordered` per dish, `n` = orders containing it and `units` = plates, only when
  `place_order` says the order is new. A repeated submit adds nothing.

**Show the two numbers side by side, not as a conversion rate.** On Restful's menu a dish with no choices goes into the
cart with one tap, without being opened. A popular simple dish can have 40 orders and 10 views, and "400% conversion"
would be nonsense. The page sorts dishes into plain groups instead:

| Group | Meaning |
|---|---|
| Looked at, rarely ordered | At least 20 views, in the lowest quarter for orders per view. Check the price, photo, description |
| Ordered without a look | More orders than views. A known favourite |
| Rarely seen | Few of either. Move it up the menu or give it a photo |

A dish is left out of "rarely ordered" when it couldn't be ordered online in the period (online ordering off, no price,
sold out), and the page says "ordered online": a guest who looks and then orders at the table is never seen here.
Cancelled orders still count as interest; the money reports stay in Restful's own pages.

TatamiWay's programs and MorphSight's animals use the same two events later.

## 7. Admin use

- **Pages opened:** the admin shell reports the page's nav key. The platform's signed-in route adds the tenant and role
  **from the session**, never from the browser. It is not the public `/e`.
- **Key actions:** a short list per platform (menu saved, special published, post approved), counted on the server when
  the action succeeds.
- Never sent: names, emails, user ids, record ids, times of day. Platform operators signed in as support are excluded.

**The honest limit.** Where a tenant has one owner, "owner opened Menus 12 times" describes one person. So this stays in
SimplexCore's console for product decisions, is never in the tenant feed, and is shown by day at the finest. Across all
tenants the role split is anonymous and more useful anyway: which features managers use, which nobody opens.

## 8. Privacy rules

- No cookies, device storage, visitor ids or fingerprints. No internet address is stored or passed on.
- Page types and hostnames only. Tests plant a private token in an address, a referrer and a tag, and fail if any of it
  reaches a count or a log.
- Not counted: known bots and link previews, staff previews, draft tenants, browsers sending Global Privacy Control.
- An order from a browser that isn't counted is still an order. It is recorded with source `uncounted`: it is in the
  order total but left out of follow-through, which would otherwise read too high.
- Each platform's privacy page says so **in the same release** that turns it on. Restful's "no third-party analytics"
  stays true, but its pages don't yet mention counting visits. Suggested wording: *"We count visits to our pages, such
  as how many came from Google and which dishes were looked at. The counts don't use cookies and don't identify you."*
- TatamiWay's member, parent and student areas are never counted. Its public pages wait for a check of the children's
  wording.

These rules lower the risk; they aren't legal advice on any one state's or country's law.

## 9. Visits and the Presence Score

**Recommendation: show Results beside the score, not in it.** The Social score already works this way (D14).

The Presence Score answers "how good does this business look online?" from things anyone can check. Visits answer "is it
working?" Mixing them would cause four problems:

1. **It breaks before and after.** A baseline is taken before a platform helps, when there was no tracking. Changing the
   rubric makes every existing baseline and trend incomparable.
2. **Turning tracking on could lower a score.** Unchecked points are left out of the total. A business with 61 of 88
   points scores 69; add a 6-point visits check that earns 2 and it scores 67, with nothing about the business changed.
3. **It would no longer compare prospects with customers.** A prospect can never have the data.
4. **Visits aren't quality.** A busy street, an ad or a bot raises them, and a small town limits them.

It would also end the exact match with Restful's own engine (D12) while Restful still runs its copy.

### 9a. What Results shows

For a linked tenant, on the Presence report, the kickoff comparison and the approved feed:

| Result | From | Helps explain |
|---|---|---|
| Visits, last 28 full days against the 28 before | `visit` | overall |
| Visits from search | `google`, `other_search` | **Found** |
| Follow-through: orders and requests per 100 visits | outcomes ÷ visits | **Chosen** |
| Visits from social, email and QR | those sources | **Active** |

Nothing maps to **Trusted** and the report doesn't pretend otherwise. Follow-through is a ratio of totals, not a record
of what one visitor did. The outcomes are the profile's own: an order or request for a restaurant, a trial request for a
martial arts school.

### 9b. How it makes the score more useful

- **It picks the next fix.** Few visits: lead with the Found fixes. Plenty of visits and low follow-through: lead with
  Chosen (menu page, order button, speed). The score's own points and order don't change; Results adds a "start here".
- **It shows whether the work paid off.** The Over time panel can draw visits under the score, with "since we fixed
  this" on the dates scans changed. It says the two moved together, never that one caused the other.
- **It can test the score itself.** With about 20 tenants in one industry and six months of data, check whether higher
  Found scores go with more search visits and higher Chosen scores with more follow-through. If some checks don't
  matter, reweigh them in a new profile version. If a traffic signal then earns a place, that is the time to add one.

### 9c. When there is no tracking, or not enough

| Situation | What the report says |
|---|---|
| A prospect, or a business not on a platform | Results is left out. The score is complete without it |
| On a platform, tracking not on | "Not measured yet" |
| Tracking on for under 28 full days | "Measuring since 3 January", with visits so far and no comparison |
| Under 200 visits in 28 days | Visits only: "too few visits for a rate" |
| Under 30 outcomes in either period | The rate is shown, but not called up or down |
| Tracker silent for two days | "Couldn't tell since …", never a drop |

The 200 and 30 are judgment calls: at 3 orders per 100 visits, 200 visits is only 6 orders, and one more or less moves
the rate a lot. A tenant's first 28 full days become its traffic baseline. It can't show traffic from before it joined,
so turn tracking on at launch. Tenants are compared with their own past, not with each other.

## 10. Pilot on restful.menu

Each step on Restful is a change to Restful and waits for the owner's go.

| Step | Where | Done when |
|---|---|---|
| 1. Build the collector, tables, reports, Traffic page and `@simplexit/telemetry` | SimplexCore only | Tests pass; a fake platform sends, retries and closes days end to end |
| 2. restful.menu: page views, sources, demo and support requests. Privacy policy updated in the same release | Restful, behind a switch | 14 days in a row where demo requests match the database exactly |
| 3. ~~Restful's showroom: dish views, orders, requests~~ **[D29:** skipped; step 4 checks dishes**]** | Restful | Dish counts match its database. It is a demo, so its numbers are marked and left out of totals |
| 4. One restaurant, with its owner told | Restful | A full week where orders match, then the **Website visits** page |
| 5. Admin use counts | Restful | Pages match the nav list; no person in any row |
| 6. Other restaurants, then Results on the Presence report, then TatamiWay and MorphSight | One platform at a time | The owner's go for each |

restful.menu has no dishes or orders, so it proves the pipe but not views against orders. That is why the showroom comes next.

**Checked at step 2, and again at step 4:** pages load normally with SimplexCore switched off; no token, address or tag
text appears in the counts or logs; one platform's key can't read another's; reloads and Back add no visits; the script
adds nothing noticeable to page load.

**To roll back:** turn the platform's switch off. The counts stay.

**Not part of this:** Google Search Console for each public domain. It is free, shows the searches that bring people in,
and can be set up now. Google Analytics stays an option for a tenant who asks for it.

## 11. What it won't tell you

- How many different people visited, or whether someone came back.
- Which source an individual order came from. Carrying the source to the order means keeping one word ("google") in the
  browser tab, which changes the privacy wording. Left out for now; it can be added later.
- Visits from browsers with scripts blocked, or with Global Privacy Control on.

## 12. Decisions for the owner

| # | Decision | Recommended |
|---|---|---|
| 1 | May platforms send counts to SimplexCore? This amends the "exactly two ways" rule, and holds all platforms' counts in one place | Yes: counts only, one key per platform |
| 2 | Visits beside the Presence Score, or inside it? | Beside, as Results; revisit with six months of data |
| 3 | Admin use by role, where one owner is one person? | Yes, in the console only, never shown to the tenant |
| 4 | Is it included for every tenant, or paid? | Included. It shows tenants what the platform brings them |
| 5 | Build step 1 (SimplexCore only)? | Yes. Step 2 needs a separate go because it changes Restful |

**Decided 2026-12-22: all five as recommended (D27).**

Set as defaults unless changed: 25 months of counts, no unique visitors, Global Privacy Control honored.
