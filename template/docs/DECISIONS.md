# Decisions

Append-only and numbered. A correction is made in place with a visible marker. Newest last.

**D1 — Made from the SimplexCore platform template.** The stack, isolation, sign-in, console and rules are the template's (`ARCHITECTURE.md`). The Core Kit
packages are pinned by tag in `package.json`.

**D2 — Open: how it charges.** A plan catalog or a quote per tenant (`PLATFORM-STANDARD.md` section 6). The owner's decision. Until then no page mentions a price.

**D3 — A home-screen shortcut opens in the browser (`display: browser`).** The staff area then uses the sign-in the person already has, and a link in an email opens the same
place. An installed app on an iPhone keeps its own sign-in, separate from Safari (`docs/standards/UI-UX-STANDARD.md` section 6.8). Change it in `lib/home-icon.js` when members get an app
of their own.
