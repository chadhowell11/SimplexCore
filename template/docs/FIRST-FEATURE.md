# Building the first real feature

"Updates" is a small working example of a whole feature. Copy each part of it, then delete Updates once the real one works.

| Part | Where Updates has it |
|---|---|
| Its table and who may change it | `migrations/0003_updates.sql`. Every tenant table ends with `select platform.protect(...)`; a test fails on one without it. |
| Its switch | `lib/features.js` |
| Its API | `routes/admin.js`, "the example feature". Always `req.db`, never `platformQuery`. |
| Its menu entry | `web/assets/js/nav.js`, with an icon in `icon-paths.js` |
| Its page | `web/assets/js/admin/updates.js`: a list, and each record edited in a drawer |
| Its guide article | `docs/guide/updates.md` |
| What visitors see | `routes/pages.js`, with three states: something, nothing yet, couldn't be read |
| Its counts | `lib/telemetry.js` `NAMES`, and SimplexCore's list (`docs/SIMPLEXCORE.md`) |
| Its tests | `test/db/admin.test.js` for the roles and states; `e2e/run.mjs` for the browser |

Removing Updates: a new migration drops the table (never edit `0003`), then delete the parts above.

A platform that will post to social media reads `docs/standards/SOCIAL-STANDARD.md` first.
