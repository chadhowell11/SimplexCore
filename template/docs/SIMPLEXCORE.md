# Adding Exampleco to SimplexCore

A pull request in the SimplexCore repository, made when Exampleco has a working address. Nothing here changes Exampleco.

1. **A migration** with the next free number, so its health is watched:
   ```sql
   insert into core.products (key, name, base_url, health_url, kind, data_scope, sort) values
     ('exampleco', 'Exampleco', 'https://exampleco.example', 'https://exampleco.example/healthz', 'multi_tenant', 'directory', 50)
   on conflict (key) do nothing;
   ```
   A platform that holds health information uses `'activity_only'` instead: counts, never tenants or names.
2. **The setup script**: copy `setup/simplexcore.sql` there as `setup/exampleco.sql`, with a fixture in `test/db/fixtures/`.
3. **Its names for visit counts** in `lib/logic/telemetry/names.js`: the pages, admin pages and actions in this repository's `lib/telemetry.js`, each with
   the words the console should show.
4. **Its logo** in `console/brand/platforms/`, and its key in `console/js/logos.js`.
5. **Settings** for `render.yaml` and `docs/OWNER-STEPS.md` there: `SXC_READER_` and `SXC_TRAFFIC_KEY_`, each followed by the key in capitals.
6. A decision in its `docs/DECISIONS.md`.

## Later, each on the owner's go
Both are changes in Exampleco, with a key shared with SimplexCore. Neither is in the template: copy the way TatamiWay does it. Never on a platform that holds health information.

**Presence Score.** SimplexCore calls Google; Exampleco only reads approved scores.
- Copy from TatamiWay: `lib/simplexcore.js`, `lib/presence-core.js`, `lib/presence-api.js`, `app/admin-presence.html`.
- Keys: `SXC_FEED_KEY_` and the key in capitals on SimplexCore; `EXC_CORE_PRESENCE_KEY` here, the same value.
- In SimplexCore: an industry profile in `lib/logic/presence/profiles.js` if none fits (`general` always works), and what Exampleco can honestly say it helps with in `sellers.js`.

**Facebook and Instagram.** Only SimplexCore calls Meta and holds its tokens (`docs/META-DESIGN.md` there); Exampleco sends a post a person has approved.
- What to build: `docs/standards/SOCIAL-STANDARD.md`. Copy from TatamiWay: `lib/meta-core.js` and `lib/social*.js`.
- Settings on SimplexCore, each ending in the key in capitals: `SXC_META_APP_ID_`, `SXC_META_APP_SECRET_`, `SXC_META_CONFIG_ID_` and `SXC_META_KEY_`. Here: `EXC_CORE_META_KEY`, the same
  value as the last. The key that seals tokens is already set there and never changes.
- Add its review answers and recording steps to SimplexCore's `docs/META-APP-REVIEW.md`, and its steps to `docs/OWNER-STEPS.md` there.
