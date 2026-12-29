# UI/UX Standard

Version 1, 19 Dec 2026. The base look-and-behaviour every SimplexIT platform starts from: navigation, icons, layout,
text, phones (including the iPhone home-screen app), refresh, feedback, theme and testing. It is the companion to
`PLATFORM-STANDARD.md` §9 ("Admin design"), which it expands; where the two differ, this file is newer and wins until
the master copy of the platform standard is updated.

Nothing here was invented for this file. Every rule was set by the owner on one of the four platforms, usually after
something went wrong on a real phone, and the "From" line says where. A new platform conforms out of the box; an
existing one moves toward it one change at a time (and only with the owner's go-ahead, because all four have live
users).

**How to read it**

- **Must** rules hold on every platform. Breaking one needs a written exception (§14).
- **Default** rules are the starting value. A platform may change the value (a breakpoint, a width, a colour) and
  records the change in its own `DECISIONS.md`.
- **From** names the platform and the decision or section that set the rule. **Copy from** names the file that does
  it best today. **Test** names the guard that enforces it, where one exists.
- Platform names: Restful (`rest-platform`), TatamiWay (`Tatami`), MorphSight (`CH-Repo`, app in `app/`), OwnHealth
  (`peptide-catalog`).

---

## 1. Principles

1. **One source for each shared thing.** One nav registry, one icons file, one dialog helper, one busy-button helper,
   one fetch wrapper, one drawer, one tabs helper. A page never builds its own copy. (All four platforms; OwnHealth
   CLAUDE.md "one definition", Restful D58, TatamiWay "extend what exists".)
2. **Failure is not absence.** A read that failed never looks like "there is nothing". Every list, panel and live
   view has three states: has content, genuinely empty, could not read. (Restful CLAUDE.md, OwnHealth
   `ENGINEERING_STANDARDS.md` §1, SimplexCore CLAUDE.md.)
3. **Say what is happening, in plain words, naming the right party.** A button says "Saving...", not "Loading...". An
   error says what failed and whether anything was saved. (OwnHealth button rule, Restful D103.)
4. **A rule that matters is a test.** Each must-rule below that can be checked statically has a guard, with a positive
   control that proves the guard can fail. (PLATFORM-STANDARD §10.)
5. **Verify in a real browser, not by reading code.** Layout, focus, scroll and phone bugs are invisible in review.
   (OwnHealth §100, §114.3; Restful D140.)

---

## 2. Navigation

### 2.1 One registry builds the frame (must)
Every signed-in page has one entry in a nav registry: group, label, icon, one-line description, the feature switch and
the roles that may see it. The sidebar, the page header, the browser title and the help link are all built from that
entry. A page calls one init function (`initPage('<key>')`) and never hand-builds its heading. A platform console has
its own registry.
- From: Restful D58 (adopted from OwnHealth at the owner's request), PLATFORM-STANDARD §9.
- Copy from: Restful `admin/js/nav.js`, `shell.js`; SimplexCore `console/js/nav.js`.
- Test: SimplexCore `test/static/guards.test.js` (every nav entry has its page and calls `initPage` with its key).

### 2.2 Group the sidebar by job, not by data (default)
Groups say what the person is doing: for Restful, *Today* (live service), *Your restaurant*, *Marketing*, *Website*,
*Admin*. Live, minute-to-minute work goes first; settings and billing go last. Changing groups never changes a URL.
- From: Restful D283.

### 2.3 Every page has its own icon (must)
Each registry entry names one line icon (§3). The same icon appears in the sidebar row, the collapsed rail, and the
page header's icon tile, so a person learns one picture per page. The active row tints its icon with the accent.
- From: PLATFORM-STANDARD §9; OwnHealth `PAGE_NAV_ICONS`; MorphSight `PageHeader` icon tile; TatamiWay
  `.app-header__icon`.
- Copy from: Restful `page()` in `admin/js/shell.js` (`.phead-ico`); SimplexCore `initPage()` (`.page-icon`).
- Test: SimplexCore `test/static/ui-standard.test.js` (the header's icon is the entry's icon).

### 2.4 Page header (must)
Every signed-in page opens with the same header, built from its registry entry, never by hand:
- **Icon tile, then title.** The page's nav icon (§2.3) sits to the left of the title in a rounded tile (about 44 px,
  12 px radius, 24 px icon; 40 px on phones), tinted with the accent at low strength and the icon in the accent colour.
- **Title and one line.** The title (about 24 px, 21 px on phones) with the one-line description under it in the muted
  colour. The browser tab's title is the same label.
- **Actions on the right.** The page's own actions (for example **New special**, **Refresh**, the help button) sit at
  the right of the title row; on phones they wrap under it, left-aligned.
- **A band, with a border under it.** On a desk the header is a full-width band on the panel surface (the sidebar's
  colour, not the page's), padded about 22 px top, 18 px bottom and the page's 32 px gutter at the sides, with a 1 px
  border along its bottom edge. The page's content starts under that border on the page background, so the header
  and the work area are always told apart in both themes.
- **Tabs sit on that border.** When the page has tabs (§2.5) they are the bottom row of the band: the band loses its
  bottom padding, the tabs' own border is dropped, and the open tab's underline sits on the band's border. No tabs, no
  empty row. Nothing else (filters, banners, search) goes in the band; those start the content below.
- **Not sticky on phones**: the header scrolls away under the sticky top bar (§2.7).

Content is left-aligned under the band with a 32 px gutter (16 px on phones), not centred in a narrow column.
- From: Restful D158 (modelled on the OwnHealth admin); owner, 21 Dec 2026, pointing at Restful's admin as the
  reference ("the same icon that shows in the navigation to the left of the title", "a bottom border separating the
  header from the main page area, which is where page tabs would appear").
- Copy from: Restful `page()` in `admin/js/shell.js` and `.phead` in `admin/css/admin.css`; SimplexCore `initPage()`
  (`.page-head`, `setTabs()`); MorphSight `components/ui/PageHeader`.
- Test: SimplexCore `test/static/ui-standard.test.js`.

### 2.5 Tabs (must)
One shared tabs helper; two levels at most (page tabs, then sub-tabs). The open tab is in the URL, so a refresh, a
shared link or Back returns to it. A view switch such as List / Panels sits at the top right *above the content*, not
in the page header, and is remembered per person on the device.
- From: PLATFORM-STANDARD §9; Restful D321; MorphSight `?view=` with `localStorage` fallback.
- Copy from: Restful `admin/js/tabs.js`, `viewToggle.js`; MorphSight `PageTabs`.

### 2.6 The sidebar: brand row on top, folds to a rail (must)
**The brand row.** The sidebar opens with one head row, separated from the nav by a 1 px border: the product's mark
(or the tenant's logo), then its name in bold with a small muted line under it saying whose area this is (for example
*Staff admin*, *Operator console*). The name truncates with an ellipsis, never wraps. The mark and name link to the
area's home. The fold button sits at the right end of the same row.

**The fold.** That button (a line icon of a panel with a chevron pointing the way it will go: left to fold, right to
open, with the tooltip and accessible name *Collapse the menu* / *Expand the menu* and `aria-expanded`) folds the
sidebar from about 256 px to a 64 px rail of icons and back. In the rail:
- the brand row stacks: the mark alone (a wide logo falls back to its mark or initial), the fold button under it;
- each link is its icon alone, centred, keeping its name as its `title` (the tooltip and its accessible name); the
  active link keeps its tinted background;
- group headings and the account's name hide (the name moves to a tooltip); the account area (§2.12) stays as its
  avatar, and its list opens at full width beside the rail.

The choice is a layout preference in `localStorage` (or a cookie for server-rendered apps), per browser and per area,
applied by a one-line head script before first paint so there is no wide-then-narrow flash (§7.6). Phones never fold:
below the phone breakpoint the toggle is hidden and the drawer (§2.7) always shows names.
- From: MorphSight SIDEBAR-COLLAPSE-SPEC, then Restful D246; owner, 21 Dec 2026 ("the main navigation should have a
  collapsible option that reduces the nav bar down to just the icons"), raised from default to must.
- Copy from: Restful `lib/logic/sidebar.js`, `lib/sidebar-head.js`, `initFrame()` in `admin/js/shell.js`;
  SimplexCore `initPage()` and `console/js/head.js`; MorphSight `lib/sidebar.ts`; for a new platform, the Core Kit `packages/admin-ui`.
- Test: SimplexCore `test/static/ui-standard.test.js`; drive it in Playwright (folded, reloaded, at 1280 and 390).

### 2.7 Phones: a top bar and a drawer (must)
At 900 px and below (default value), the sidebar becomes a drawer opened from a sticky top bar (mark and name on the
left, menu button on the right; the button turns into an X). Esc and the scrim close it. The drawer opens *beneath* the
top bar, so the brand stays in view, and is sized to the visible screen (§6.2). The page header stops being sticky and
scrolls away; only the top bar sticks.
- From: Restful D209, D284; TatamiWay DESIGN-SYSTEM §5; SimplexCore console.
- Copy from: TatamiWay `app-shell.js` (`.app-topbar`, `stickyTop()`); Restful `admin/css/admin.css`.

### 2.8 A record opened on a phone has a real Back button (must)
A drawer, sheet or help panel on a phone starts under the top bar and has a full-size Back button at the top left with
a chevron and the *name of the page it returns to* ("< Events"), with Save at the top right and the record's name on
its own line below. The site menu button hides while it is open, so the only way out is Back, which asks about unsaved
edits. A desk keeps its close (X) icon.
- From: Restful D284 (from an iPhone: "Back was hard to find on all the pages").
- Copy from: Restful `admin/js/drawer.js` (`underTopBar`, `currentPageName`), `admin/js/help.js`.

### 2.9 Two nav levels on a page: page flyout plus site nav (when a page has its own sections)
A page with its own section list (a library's filters, a protocol's days) gets a page flyout on phones, opened by its
own trigger in a `.page-nav-bar`. Opening the site menu must close the page flyout first. A page that has no flyout must
not register a close hook; a hook that points at a deleted element once killed the site menu on every phone.
- From: OwnHealth CLAUDE.md "Mobile Flyout Navigation Pattern" (incident 2026-08-25).
- Copy from: OwnHealth `nav.js` (`window.closePageFlyout?.()`, wrapped in try/catch), `shell.css` `.page-nav-*`.
- Test: OwnHealth `tests/mobile-nav-flyout-contract.test.js`.

### 2.10 Public sites (must)
The public navigation has a visible **Home** link, not just the logo. At 860 px and below (default) the links fold into
a panel opened by a menu button; choosing a page or Esc closes it. Account and Cart are icon buttons with their
names as accessible names.
- From: Restful D87; TatamiWay DESIGN-SYSTEM §5; MorphSight `SiteNav`.

### 2.11 Deep links survive sign-in (must)
A signed-out visit to a signed-in page goes to sign-in with `?redirect=<path and query>` and returns there after. The
redirect is checked to be an in-app path.
- From: MorphSight `proxy.ts`; Restful and TatamiWay sign-in pages.

### 2.12 The account area: one button, a list that opens from it (must)
Everything about the signed-in person's own account lives in one place: the foot of the sidebar, pinned so it is always
in view while the nav above it scrolls. It is **one button**: a round avatar with their initials, their name in bold, a
small muted line under it (their role, or their email), and an up-and-down chevron. Pressing it opens a list just above.
Account controls are never laid out in the sidebar as separate buttons or links.

The list, top to bottom, leaving out what a platform doesn't have:
1. the platform's own entries: *My account*, *Plan and billing*, *Visit your website*, the platform console;
2. **Theme**, with its current value at the right (*Dark* / *Light*); it switches in place and the list stays open;
3. *Change password*, *Sign-in settings*;
4. a line, then **Sign out**, always last.

Each entry is a line icon and a label. Things about the business (its settings, staff, domains) are nav pages, not
account entries. The button has `aria-haspopup="menu"` and `aria-expanded`, and is named "<name>: account menu". Opening
moves the focus to the first entry; the arrow keys, Home and End move through it; Esc closes only the list and gives the
focus back; a press elsewhere or Tab closes it. On a phone it sits at the foot of the menu drawer, entries 44 px tall.
The sidebar itself must not clip the list: the nav scrolls, not the sidebar.
- From: MorphSight `Sidebar.tsx` and TatamiWay `app-shell.js`; owner, 25 Dec 2026 ("an account area that has a pop up
  kind of list ... This should be a standard for systems moving forward").
- Copy from: the Core Kit `packages/admin-ui` (`js/account-menu.js`, the `.acct-*` rules in `css/kit.css`); the
  SimplexCore console uses the same file.
- Test: SimplexCore `test/static/ui-standard.test.js`, `scripts/probe-console.mjs`, `scripts/probe-admin-ui.mjs`.

### 2.13 A tenant can always reach the platform: Ask <platform> (must)
Every tenant's admin has an **Ask <platform>** button in the sidebar's foot, just above the account area: always in view, on
every page, on a phone too. Without one, people put their questions in whatever box they find. It is not a feature
switch and no plan leaves it out. Where the whole menu scrolls, it stays in view at the foot, and the account list still
opens over it, never under.
1. **Who.** The people who run the account (managers and owners, or the platform's equal). Others are told to ask one of them.
2. **The form** opens over the page: *Question*, *Request* or *Something isn't working*, the message, and the address to
   reply to, filled from the sign-in and changeable (a business may share one). It says it goes to the platform's team
   and is never published.
3. **The server says who asked:** the tenant, person and role come from the sign-in, never the browser. The page they were
   on is kept as a path only, never its query.
4. **Saved first, then emailed** to the platform's support address with replies going to the asker. A failed email never
   loses a request, and the console marks it *Not emailed*. One inbox: a public help form writes to the same table.
5. **It opens on an empty new message; history has its own tab.** *New message* is always the one selected, and *History*, which
   has no Send button, shows where each one stands: *Sent*, *Answered* or *Closed*. Never list what was sent beside a Send
   button: it reads as asking to be sent again. A manager sees their own, an owner everyone's
   there. A list that couldn't be read never says "nothing sent".
6. **The platform's console has a Requests page**: who, what, from which page, how long ago, with a count in the menu,
   *Reply by email*, and *Mark answered* or *Close*. Changes are audited.

On a health platform, the form also says not to include health details.

**A platform that already has a two-way conversation with its team uses that, not a second form (D52).** OwnHealth's is *Talk to us*. Look for
one before building this.
- From: Restful D409, 27 Dec 2026 (a manager typed a request for the platform into the ideas box for social posts, and it was
  drafted as a post).
- Copy from: Restful `admin/js/ask.js`, `lib/support-requests.js`, `lib/logic/supportRequest.js`, `routes/api-platform-requests.js`.
- Test: Restful `test/db/ask-platform.test.js`, `test/probes/ask-platform.test.js`.

---

## 3. Icons, and no emoji

### 3.1 No emoji, anywhere in the product (must)
Not in headings, buttons, badges, cards, toasts, empty states, nav, emails, help articles, or any string a person
reads. Emoji read as cheap and off-brand and render differently on every device. Existing emoji are replaced when a
file is touched.
- Allowed: typographic glyphs that are not emoji: arrows (→ ← ↑ ↓), the middot (·), a check or cross used purely as
  text. Prefer an SVG icon for anything decorative or that carries a status.
- From: OwnHealth CLAUDE.md (and §100.6: 91 emoji removed from help articles); PLATFORM-STANDARD §9; SimplexCore
  invariant 4.
- Test: OwnHealth `tests/no-emoji-grep-lock.test.js` (repo-wide); SimplexCore `guards.test.js` (`\p{Extended_Pictographic}`
  with a positive control). Copy the SimplexCore form: it is short and has its control.

### 3.2 The house icon (must)
Inline SVG line icons:

```html
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
     stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">...</svg>
```

- 24 px grid, stroke 1.7, round caps and joins, `currentColor`, so an icon takes the colour of its text. Brand tokens
  (accent, success, warning, danger) are fine when the colour carries meaning.
- One second form is allowed: a **filled glyph** (`fill="currentColor"`, no stroke) for things that have no line to
  draw, such as a status dot or a drag-handle grid.
- Decorative icons are `aria-hidden="true"`; an icon-only button has an accessible name (`aria-label` or `title`).
- Default sizes: 20 px in rows and buttons, 16-18 px in dense menus, 24 px for the menu button.
- All icons live in **one icons file** per app. Never a bitmap, never an icon font, never an emoji as a shortcut.
- From: OwnHealth "Direction-2" house style; TatamiWay DESIGN-SYSTEM §6; Restful `admin/js/icons.js`.
- Copy from: SimplexCore `console/js/icons.js` (the `icon(name)` helper); TatamiWay `public/assets/js/icons.js`.

### 3.3 The SimplexIT mark and the SimplexCore icon (must)
One mark, two uses, so the company and the console are never mistaken for each other:

| | Looks like | Used for |
|---|---|---|
| **SimplexIT**, the company | The mark plain: white on black, or black on white | simplexit.ai, documents, reports, the company's Meta app |
| **SimplexCore**, the console | **Black on black**: the mark in near-black on a black tile, seen by the light on its edges | SimplexCore's home-screen and app icons, and beside its name in the header, sidebar, sign-in and browser tab |

- The edge light comes from the upper left: brightest there, faint on the far side. It is just enough to see the mark
  at home-screen size (60 pt), never a white outline and never a coloured one.
- In a browser tab (16 px) the home-screen picture is a blank black square, so the tab icon is a drawing of its own: the
  mark nearly fills the tile and its edge is a wide, bright line. A dark tab bar gets a thin grey border on the tile, so
  it doesn't vanish into the bar. SimplexIT's own site keeps the plain mark in the tab.
- Inside the console the tile is 34 to 56 px with a hairline border (`--line`), so it stands off a dark header. It uses
  its own drawing, with a larger mark and a wider, brighter edge, because the big one shrunk down loses the mark.
- Never ask the phone to make this look: iOS darkens a white icon in its own way, and only in dark mode. The black
  tile is the committed picture, the same in both modes.
- Files: `docs/brand/simplexcore-icon-1024.png` (the master); `scripts/simplexcore-icon.mjs` holds the look, and
  `node scripts/make-icons.mjs` makes every size. Never redraw it by hand.
- From: SimplexCore D35. Test: SimplexCore `test/static/brand.test.js`.

---

## 4. Layout and surfaces

### 4.1 Panels stand off the page (must)
A page's sections must be easy to tell apart at a glance. A panel, card, list row or table of records is a surface of
its own: a panel background, a border and (in the light theme) a soft shadow. Something inside a panel goes back toward
the page's tone. Never panel-on-panel in the same tone; never sections that share the page background with only a faint
outline. Check every new page in both themes.

| Token | Use |
|---|---|
| `--panel-bg` | the surface of a panel, card, row or table |
| `--panel-line` | its border |
| `--panel-shadow` | its lift (needed in light; dark reads by tone) |
| `--panel-inset` | a row or nested panel inside a panel |

- From: TatamiWay CLAUDE.md and DESIGN-SYSTEM §7 (2026-11-28).

### 4.2 A page that keeps a list of records is the list (must)
**New ...** is the primary action in the page header. Rows show the record's picture (or the page's icon), its name, a
line under it and a status pill. A click on the row, its name or Edit opens the record in a side **drawer**, its form
grouped into titled sections, Save in the footer, Delete at the footer's end. Nothing on the page is a form until
someone asks for one: never park an empty "New" form under a list.
- Drawer width default: `clamp(420px, 46vw, 760px)`; full screen under the top bar on phones (§2.8).
- From: Restful D282; OwnHealth §100.3.
- Copy from: Restful `admin/js/recordList.js`, `admin/js/drawer.js`.

### 4.3 Empty and unreadable are different screens (must)
An empty list says so and offers the next step ("No specials yet. **New special**"). A list that could not be read says
that, keeps any last good copy visible and marked stale, and never shows the empty state. Optional pictures are
optional: no picture means no empty image frame.
- From: Restful CLAUDE.md "Failure is not absence", D80, D159.

### 4.4 Unsaved work is never lost silently (must)
A form with unsaved edits asks "Leave without saving?" before a nav link, Back, Esc, the scrim or the close icon takes
the person away; the browser asks on reload or tab close. A save never redraws other forms and drops what was typed in
them.
- From: Restful D96, D107, D282.
- Copy from: Restful `admin/js/unsaved.js`; `buildForm` `dirty()` / `reset()`.

### 4.5 `[hidden]` must actually hide (must)
`hidden` is a browser-stylesheet rule, so any class that sets `display:` beats it. Put
`[hidden] { display: none !important; }` in the global stylesheet. When testing, measure the computed display and the
on-screen area, not the `hidden` attribute.
- From: OwnHealth §124 (a panel shipped stuck open with a close button that did nothing).
- Test: OwnHealth `tests/hidden-attr-is-not-overridden.test.js`.

---

## 5. Text and wrapping

### 5.1 Text uses the width it has (must)
A description or intro paragraph runs the full width of its container and wraps only at the edge. No `max-width` in
`ch` (or a narrow fixed width) on a paragraph that has empty space beside it: it pushes the page's real content down
for nothing.
- From: TatamiWay CLAUDE.md (2026-11-28); Restful D193 (a 780 px heading cap removed).

### 5.2 Headings never strand a word (must)
- Headings use `text-wrap: balance`; paragraphs and list items use `text-wrap: pretty`. A heading stays on one line when
  it fits and, when it cannot, splits into even lines, never one word alone.
- A multi-sentence heading breaks between its sentences, not inside one. Mark a deliberate clause break in the source
  (TatamiWay writes ` | `, which the build turns into the split and never shows).
- A short phrase that reads badly split (a short link, "Ask us on a demo.") gets a no-wrap class (`.nw`) and moves to
  the next line whole.
- A two-colour heading wraps by colour: the accent part is `inline-block` (and `block` below 600 px), and nothing
  follows it in the same heading.
- A hero heading that must not wrap is `nowrap` with its size in container units, so on a phone it shrinks instead.
- From: TatamiWay site PLAN §27; Restful D193; OwnHealth §155.
- Test: OwnHealth `tests/marketing-title-wrap-standard.test.js`; Restful's `marketing` probe measures the last line of
  every heading word by word.

### 5.3 Long values do not break the layout (must)
IDs, addresses, emails and code get `overflow-wrap: anywhere`. A title in a header row truncates with an ellipsis
rather than pushing Back or Save off the edge. Flex and grid children that hold text get `min-width: 0`.
- From: OwnHealth §100.5; Restful D284 (date boxes); SimplexCore console CSS.

---

## 6. Phones and the iPhone home-screen app

The owner uses every platform from an iPhone, often from a home-screen shortcut. Most rules in this section were
found that way.

### 6.1 The viewport (must)
```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
```
Never `maximum-scale=1` or `user-scalable=no`: people must be able to zoom. The 16 px field rule (§6.4) is how zoom is
kept from jumping, not by disabling it.

### 6.2 Heights use the visible screen (must)
In Safari `100vh` is the screen with the toolbars *hidden*, so anything that tall runs on behind the bottom toolbar
(an account panel with Sign out, a drawer's Save button). Every `height` or `max-height` in `vh` is followed in the same
rule by the same property in `dvh`, with `vh` kept first as the fallback. A phone drawer uses `height: auto;
max-height: 100dvh` so its top and bottom size it, and its nav scrolls above its footer.
- From: Restful D209; TatamiWay ("Edit dojo" drawer's Save under Safari's bar); MorphSight `.app-shell`.
- Test: Restful `test/static/viewport-height.test.js`; TatamiWay `test/mobile-viewport.test.mjs` (both with controls).

### 6.3 Safe areas (must)
With `viewport-fit=cover` the page draws under the status bar and the home indicator.
- Every sticky top bar pads by `env(safe-area-inset-top)` and paints its own dark strip there, so its controls sit below
  the clock and the white status text stays readable on light pages.
- Drawers pad top, left and bottom; anything pinned to the bottom (a drawer footer, a toast, a sticky action bar) pads
  by `env(safe-area-inset-bottom)` to clear the home indicator.
- From: MorphSight ARCHITECTURE ("Installed web app"); Restful D209.

### 6.4 No field makes iOS zoom the page (must)
iOS Safari zooms the whole page into any text field, select or textarea under 16 px when it is tapped, and the page
stays zoomed and shifted sideways. On screens 900 px wide and below, every field is at least 16 px (an `!important`
rule, so compact styles cannot undercut it). Checkboxes and radios are at least 20 px.
- From: Restful D210 (every admin field was 15 px); OwnHealth `shell.css`.

### 6.5 Touch targets (default)
44 px is the comfortable size for anything tapped (the menu button, row actions, Back, Save); 24 px is the floor
(WCAG 2.2 AA) and only for dense secondary links. Nothing interactive relies on hover alone.
- From: PLATFORM-STANDARD §9; Restful D210.

### 6.6 iOS control gotchas (must)
- **Date and time inputs:** iOS draws them centred and wider than their column. Give them `min-width: 0` and, on iOS
  only (`@supports (-webkit-touch-callout: none)`), drop the native centred look. (Restful D284.)
- **Native `<select>` inside a fixed overlay with `backdrop-filter`** will not open on iOS Safari. Inside sheets and
  slide-overs use a tap-driven picker whose menu is portaled to `body`. (MorphSight `components/ui/Picker`.)
- **Drag and drop fights scrolling on touch.** On a coarse pointer, drag is off by default behind a visible toggle; the
  draggable cards get their `touch-action` back while it is off. (MorphSight `DragLock`.)
- **A control the person is holding must not re-render the markup it lives in** (a caret, a pointer, a drag). Typing a
  quantity of "15" produced "1" because each keystroke rebuilt the list. Update in place; commit on `change` or blur.
  (OwnHealth §112 and the orders quantity field.)
- **Never nest a `<button>` in a `<button>`.** The parser moves the inner one out of the row. One interactive element
  per row. (OwnHealth §108.1.)

### 6.7 The home-screen app (must)
To be added to an iPhone home screen properly, every page (app and public) names:
- **A touch icon**: `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`, a 180 px PNG, square, with **no
  transparency** (iOS shows transparency as black) flattened onto the brand background. iOS ignores the favicon and
  otherwise draws the title's first letter on grey. Also 192 and 512 px for the manifest. A tenant's app uses the
  tenant's icon, made from its own logo.
- **A manifest** with `name`, `short_name` (12 characters or less), `start_url`, `scope`, `display`,
  `background_color`, `theme_color` and the icons.
- **The app title**: `apple-mobile-web-app-title` = the product's (or tenant's) name.
- An icon already on a home screen keeps its old picture: iOS copies it when the shortcut is made. Tell the person to
  remove and re-add it after an icon change.
- From: Restful D364 (a grey "P" instead of the restaurant's own icon); MorphSight `app/manifest.ts`.
- Copy from: Restful `lib/home-icon.js` (makes the sizes, flattens, versions the URL); MorphSight `app/manifest.ts`
  (per-tenant name).

### 6.8 Standalone or browser: choose on purpose (default: standalone for the signed-in app)
- **Standalone** (`display: standalone`, `apple-mobile-web-app-capable`, status bar `black-translucent`) opens without
  Safari's chrome and feels like an app. It is the default for the signed-in member or customer app, starting at its
  home page (MorphSight `start_url: /husbandry`).
- **The catch:** on iOS a standalone app has its own storage, separate from Safari. The person signs in once inside it,
  and links from email open in Safari, not in the app. Restful chose `display: browser` for its staff admin for this
  reason, so a shortcut opens in Safari with the staff member's existing sign-in. Record the choice in the platform's
  decisions.
- **Launch into the app, not the marketing page.** A standalone launch with a stored session goes straight to the app's
  home; a normal browser tab on the same address still shows the website. Hide the body until that check has run, so
  the marketing page never flashes. (OwnHealth `index.html` head script, 2026-11-06.)

### 6.9 What to check on a phone
- Widths: 390 (iPhone 12-16), 375 (SE), 360 (small Android). Heights: also a *short* screen with Safari's toolbars
  showing (375 x 553, 393 x 659, 390 x 560), with every drawer opened.
- On each page: no field under 16 px, no control past the screen's edge outside a sideways scroller, no page that
  scrolls sideways, no fixed element ending below the screen, and the drawer's last control reachable.
- From: Restful D210 (`phoneFit` in the `@sweep`).

---

## 7. Refresh and freshness

### 7.1 Data a person is looking at refreshes itself (must)
- When the app comes back to the foreground (`visibilitychange` to visible), refresh anything live: inbox counts,
  queues, today's view.
- After it has been in the background for a while (default 60 s), refresh the page's data **in place** through a
  handler the page registers. Never reload the page on resume by default: it can throw away a half-filled form.
- From: OwnHealth SPEC-PTR r2 §6.4 (`resume`, `staleWindowMs: 60000`, `reloadOnStaleResume: false`), `nav.js`.

### 7.2 Pull to refresh, only in the installed app (default)
An installed (standalone) app has no browser reload, so it gets pull-to-refresh at the top of a page; a browser tab
keeps the browser's own. The gesture must not fire during ordinary scrolling:
- Check *both* the page scroller and the nearest scrollable ancestor of the touched element on every touch; disarm the
  moment either is scrolled down.
- A dead zone before it engages (12 px), a vertical direction lock, resistance (0.5), a trigger distance (64 px of
  indicator travel) and a cap (140 px). About 140 px of finger travel fires it.
- Prefer an in-place refresh handler over a reload. Respect reduced motion. Keep a master off switch.
- From: OwnHealth SPEC-PTR r2 (r1 fired during normal scrolling because content scrolled inside an inner container).
- Copy from: OwnHealth `pull-to-refresh.js` (`window.OHRefresh.register`, `.update`).

### 7.3 Live views show how fresh they are (must)
A live view (an orders queue, a check-in desk) shows one of three freshness states at all times: live, stale (with the
time of the last good read and a banner), or could not read. An empty list with no timestamp is a bug. Realtime with a
polling fallback; a wake lock while it is on screen; the count in the tab title.
- From: Restful D47 and its Phase 2 rules.

### 7.4 A save keeps what is on screen (must)
After a save, take the server's stamps (id, `updatedAt`) and keep the local object; do not replace local state with
the response, or everything typed during the round trip is painted back over. Redraw only the record that changed.
- From: OwnHealth §112 (`saveNow` replaced the template being typed into).

### 7.5 A list that redraws must not catch the next tap (must, where a list reorders under the pointer)
When an action redraws a list and moves the next row's button into the spot just tapped, a second tap must not act on
the new row. Allow one move at a time on that list, and ignore taps on its move buttons briefly after the redraw.
- From: Restful D315 (accepting "Christmas" also accepted "Christmas Eve"). Owner-requested; apply only to lists that
  redraw under the pointer.

### 7.6 Theme and layout choices apply before first paint (must)
The theme and the sidebar's folded state are read from storage by a one-line script in `<head>`, inside `try`, so the
page never flashes the wrong theme or width.
- Copy from: TatamiWay theme bootstrap (DESIGN-SYSTEM §8); MorphSight `app/layout.tsx`; Restful `lib/sidebar-head.js`.

---

## 8. Feedback: buttons, dialogs, toasts, errors

### 8.1 Every button that does work shows the click landed, before the work starts (must)
A bare `disabled = true` is not feedback: the button looks the same. Use the shared helper, which sets the busy state
and a label that says what is happening ("Saving...", "Sending...", "Deleting..."), ignores a second click while in
flight, and releases in `finally` so every exit (early return, error, throw) restores the button.
- From: OwnHealth (a Send Invite button sat silent for 30 seconds and was clicked three times); PLATFORM-STANDARD §9.
- Copy from: OwnHealth `withButtonBusy` / `setBtnBusy` in `nav.js`; Restful `admin/js/withBtn.js`; TatamiWay
  `ui-busy.js`; MorphSight `useBusy`; SimplexCore `console/js/btn.js`.

### 8.2 No native `alert`, `confirm` or `prompt` (must)
They render unbrandable browser chrome ("example.com says...") and break each tenant's look. Use the shared dialog:
`confirmDialog({ title, message, confirmLabel, danger })` and `alertDialog(message)`. A destructive confirm names the
thing and uses the danger style. Use a toast, not a dialog, for success.
- Test: TatamiWay `test/no-native-dialogs.test.mjs`; Restful and SimplexCore static guards.
- Copy from: TatamiWay `shared/assets/js/ui-dialog.js`; MorphSight `ConfirmProvider`; Restful `admin/js/dialog.js`.

### 8.3 Errors show the server's words (must)
One fetch wrapper. It refreshes the sign-in once on a 401, and on failure throws the server's own message; it never
returns `null`. A screen shows that message, not a generic "Something went wrong". A failed save says nothing was
saved.
- From: OwnHealth `safeFetch` incident (CLAUDE.md, 2026-09-15); MorphSight `lib/apiFetch.ts`; Restful `apiFetch.js`.

### 8.4 Toasts (default)
Short, bottom of the screen (bottom-right on a desk), auto-dismissing, with an `ok` / `info` / `error` accent and an
`aria-live` region. Clear the home indicator on phones (§6.3). Never the only place an error that blocks the person
is shown.

### 8.5 A box that publishes says so (must)
Where what someone types can end up in public (a post idea, a review reply, an announcement), the page, the button and the
form say what it becomes: *New Facebook post idea*, not *New idea*; *Add to upcoming posts*, not *Add to the queue*. Beside the box,
one line offers **Ask <platform> instead** (§2.13) and carries the words over, so nothing is typed twice.
- **Send to <platform> instead** on a saved one sends the words first, then puts the record away and withdraws anything drafted
  from it. In that order, a failure never loses the message. Not offered on records the system wrote itself.
- **Putting a record away withdraws what is waiting because of it**, drafted or approved, and says so. Bringing it back makes
  that a draft again, never approved.
- From: Restful D409. Copy from: Restful `admin/js/ideas.js` (`notAnAsk`), `lib/social-skip.js`.

---

## 9. Theme and tokens

- **Dark by default, light optional, the choice remembered** per browser, applied before paint (§7.6). (Must.)
- **Every colour is a token.** Components never hard-code `#fff`, a dark hex, or `rgba(255,255,255,...)` borders.
  Include at least: page background, panel tokens (§4.1), text, muted text, border, accent, text-on-accent, success,
  warning, danger, field background. A separate `--on-accent` token is needed because "primary text" flips in light
  mode but text on an accent button does not. (Must. TatamiWay DESIGN-SYSTEM §13 lists what goes wrong without it.)
- **Tenant brand comes from tokens.** Shared pages contain no tenant names or colours; brand arrives through
  `window.__BRAND__` and a per-tenant tokens file, checked by a test. (Must. PLATFORM-STANDARD §9.)
- Status and alert text on tinted backgrounds is checked for contrast in both themes; dark-mode greens and ambers are
  often too light.

## 10. Motion and accessibility

- Respect `prefers-reduced-motion`: reveals show at once, transitions and spinners slow or stop. (Must.)
- Transitions are short (0.18-0.4 s) and use one easing token. Animate width or transform, not layout-heavy properties.
- Visible focus on every control. Icons are `aria-hidden`; icon-only buttons have names; toggles use `aria-expanded`
  and `aria-busy`; dialogs trap focus and return it.
- Signed-in and auth pages are `noindex`.

## 11. Copy

- Plain words, sentence case, the person's own vocabulary (one name for one thing, used everywhere).
- Buttons are verbs that say what happens ("Save changes", "Send invite"), and the busy label continues the verb.
- Copy promises only what is configured (do not mention email if email is not set up).
- An error names the right party: "we couldn't save this, nothing was changed" for a server fault, never "invalid
  request" for a fault that is not the person's.
- From: Restful D103, D107, CLAUDE.md "Status codes name the right party"; OwnHealth §116.

---

## 12. Testing a UI change (must)

- Drive every page a person sees in Playwright at **1280** and **390** wide, with `pageerror` and `console.error`
  captured, and a control run in the healthy state. Add the short-phone heights in §6.9 for anything with a drawer,
  sheet or sticky bar.
- Check both themes for any new surface (§4.1).
- A guard ships with a positive control: break the thing, watch the test fail, restore.
- Static guards every platform should carry (copy the form that exists):

| Guard | Copy from |
|---|---|
| No emoji | SimplexCore `test/static/guards.test.js` |
| No native dialogs | TatamiWay `test/no-native-dialogs.test.mjs` |
| Every `vh` height has a `dvh` after it | TatamiWay `test/mobile-viewport.test.mjs` |
| Every nav entry has its page and `initPage` | SimplexCore `guards.test.js` |
| The frame: header icon from the entry, header band border, rail before first paint | SimplexCore `ui-standard.test.js` |
| No raw `fetch` in client files | MorphSight `tests/static/apiFetch.test.mjs` |
| `[hidden]` is not overridden | OwnHealth `tests/hidden-attr-is-not-overridden.test.js` |
| Shared pages carry no tenant strings or colours | Restful guard 5; TatamiWay `test/tenant-isolation.test.mjs` |
| Headings do not strand a word | OwnHealth `tests/marketing-title-wrap-standard.test.js` |

- Browser user testing (every role, desk and phone) lives in `e2e/USER-TESTING.md` with the shared `user-testing`
  skill, run on demand after a batch of user-facing changes.

---

## 13. Where each platform stands (19 Dec 2026, read from each repo's default branch)

| Rule | Restful | TatamiWay | MorphSight | OwnHealth |
|---|---|---|---|---|
| Nav registry + page icons (§2.1, §2.3) | yes | yes | yes | yes (icons on a 28 px grid at 1.6, not 24 / 1.7) |
| Sidebar brand row + rail (§2.6) | yes (the source) | no | yes | no |
| Account area: one button, a list (§2.12) | no (name and Sign out side by side) | yes (a source) | yes (a source) | not checked |
| Ask <platform> and a Requests page (§2.13) | yes (the source) | yes (its PR 240) | yes (its PR 161) | its own way: **Talk to us**, answered in Messages (D52) |
| Header band: icon tile, bottom border, tabs on it (§2.4) | yes (the source) | icon yes, band not checked | icon tile yes, band not checked | not checked |
| Phone drawer under the top bar + named Back (§2.7, §2.8) | yes | drawer yes, named Back not confirmed | topbar + drawer | page flyout + site nav |
| No emoji, enforced (§3.1) | rule only, no test found | test on the platform site only | rule not written down (a lock pill uses one) | yes (app purge was scoped separately, §100.6) |
| Panels stand off the page (§4.1) | partly | yes (the source) | partly | partly |
| List-and-drawer (§4.2) | yes (the source) | partly | sheets | partly |
| Wrapping rules (§5) | yes | yes (the source) | not checked | public site yes |
| `vh` then `dvh` guard (§6.2) | yes | yes | in CSS, no guard | not checked |
| Safe areas (§6.3) | bottom | not checked | yes (the source) | partly |
| 16 px fields on phones (§6.4) | yes | not checked | not checked | partly |
| Touch icon + manifest (§6.7) | yes | icons yes, manifest not confirmed | yes | touch icon yes, no manifest found |
| Display mode (§6.8) | browser (by choice) | not confirmed | standalone | standalone launch handled |
| Pull to refresh + resume (§7.1, §7.2) | no | no | no | yes (the source) |
| Busy buttons (§8.1) | yes | yes | yes | yes (backlog of ~97 sites) |
| No native dialogs (§8.2) | yes | yes | yes | yes |

"Not checked" means this audit did not find it either way. Each gap is its own change, made only with the owner's
go-ahead for that platform. SimplexCore's own console meets the standard since D16 (`test/static/ui-standard.test.js`), and has the brand
row, the rail and the header band since D23. The Core Kit and the platform template have them since D54.

## 14. Adjusting the standard for a platform

1. A platform may change a **default** value (a breakpoint, a width, a palette, a display mode). Write the new value
   and the reason in the platform's `DECISIONS.md`.
2. Breaking a **must** rule needs the owner's say-so, recorded in the platform's `DECISIONS.md` with who, when and
   why, and listed in its CLAUDE.md. An exception is never a way to make a red test green.
3. When a platform finds a better way, it is proposed here first (a numbered decision in SimplexCore's
   `docs/DECISIONS.md`), then copied out, so the platforms converge instead of drifting.
4. A new platform copies this file in at kickoff, with `PLATFORM-STANDARD.md`, and ticks §15.

## 15. Kickoff checklist for a new app's front end

- [ ] Viewport meta with `viewport-fit=cover`; no zoom lock (§6.1).
- [ ] Tokens file with panel, on-accent and status tokens; dark default; pre-paint theme script (§9, §7.6).
- [ ] `[hidden] { display: none !important; }` (§4.5).
- [ ] The account area at the foot of the sidebar: one button, a list that opens from it (§2.12).
- [ ] **Ask <platform>** above the account area, and a Requests page in the platform's console (§2.13); boxes that publish
  say so (§8.5).
- [ ] Nav registry, `initPage`, page header band (icon tile left of the title, bottom border, tabs on it), tabs
  helper with the tab in the URL (§2.1–§2.5).
- [ ] Sidebar brand row (mark, name, area line, fold button) and the 64 px rail, applied before first paint (§2.6).
- [ ] One icons file in the house style (§3.2).
- [ ] Phone top bar and drawer at 900 px, under the top bar, sized in `dvh`, safe areas padded (§2.7, §6.2, §6.3).
- [ ] 16 px fields on phones (§6.4).
- [ ] Record list + drawer with named Back and the unsaved-changes prompt (§4.2, §4.4, §2.8).
- [ ] Busy-button helper, dialog helper, toast, fetch wrapper (§8).
- [ ] Touch icon (180 / 192 / 512, flattened), manifest, app title; display mode chosen and recorded (§6.7, §6.8).
- [ ] Resume refresh; pull-to-refresh if standalone (§7.1, §7.2).
- [ ] Static guards from §12; Playwright at 1280 and 390 plus a short phone.

### Head snippet

```html
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0f1117">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Product name">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<script>(function(){try{var d=document.documentElement;d.dataset.theme=localStorage.getItem("app.theme")==="light"?"light":"dark";if(localStorage.getItem("app.sidebar")==="collapsed")d.classList.add("sidebar-collapsed");}catch(e){}})();</script>
```

Drop the two `apple-mobile-web-app-*` capable and status-bar lines if the platform chose `display: browser` (§6.8).
