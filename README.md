# @simplexit/admin-ui

The admin shell every platform's signed-in pages share (PLATFORM-STANDARD §9, `docs/UI-UX-STANDARD.md`): plain browser
ES modules and one stylesheet, no build step. Serve the folder (for example at `/kit/`) and import what a page needs.

```html
<script src="/kit/js/theme-head.js" data-theme-key="restful-theme"></script>
<link rel="stylesheet" href="/kit/css/kit.css">
<link rel="stylesheet" href="/brand/tokens.css">       <!-- the platform's own colours override the kit's tokens -->
<script type="module" src="/admin/js/pages/orders.js"></script>
```

```js
import { createShell, createApi, tabs, withBtn, confirmDialog, h, icon, registerIcons, checkNav } from '/kit/js/index.js';
const { apiFetch } = createApi({ product: 'restful' });
const shell = createShell({ nav: NAV, groups: GROUPS, brand: window.__BRAND__, themeKey: 'restful-theme', me: () => apiFetch('/api/me') });
const { body } = await shell.initPage('orders', newButton);   // header from the nav entry; never a hand-built h1
```

- **Shell**: sidebar from the nav registry, opening with the brand row (`brand`, and `area` for the small line under the name) and folding to a
  rail of icons on a desk; a page header band with the page's icon, its actions and Help, and its tabs on the bottom border (`setTabs`); theme (dark by default,
  remembered, set before first paint), and below 900 px a top bar with the menu as a drawer (Escape closes it).
- **Account area** (`docs/UI-UX-STANDARD.md` §2.12): the avatar, name and role at the foot of the sidebar open a list with the theme and
  Sign out; a platform's own entries (My account, Plan and billing) go first, through `accountItems`.
- **Parts**: `h()` (no innerHTML; tables label their cells so they stack into cards on a phone), `withBtn` (busy
  before the work, released in finally, double click ignored, icon kept), branded `alertDialog` / `confirmDialog` /
  `promptDialog`, `tabs()` (ARIA tabs kept in the URL, two levels at most), line `icon()`s, `createApi` (refresh once
  on 401, the server's error body verbatim, never `null`).
- **Rules**: `checkNav(NAV, { icons: iconNames() })` returns every problem with a nav list (unique keys, hrefs and
  icons, a description, no emoji); put it in the platform's static test.
- **CSS**: tokens for both themes, panels that stand off the page, 44 px targets and 16 px inputs on phones,
  `[hidden]` that always hides.

`demo/index.html` shows every part with invented data; `node scripts/probe-admin-ui.mjs` drives it at 1280 and 390.
