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
