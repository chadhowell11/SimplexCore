# @simplexit/features

Feature switches (PLATFORM-STANDARD §5): one registry, read only through `featureOn` / `effectiveFeatures`.

```js
import { createFeatures } from '@simplexit/features';
export const F = createFeatures([
  { key: 'ordering', label: 'Online ordering' },
  { key: 'social', label: 'Social posts', requires: ['ordering'] },
  { key: 'events', label: 'Events', kinds: ['dojo'] },
  { key: 'pro_reports', label: 'Reports', min_tier: 'pro' },   // plan model (MorphSight)
], { tiers: ['free', 'pro', 'team'], defaultKind: 'dojo' });

F.featureOn(tenant, 'social');                 // stored true (or 'on'), every requirement on, kind allowed, tier met
const r = F.changeFeatures(tenant.features, { ordering: false }, { cascade: false, tenant });
// r.ok === false, r.code === 'FEATURE_DEPENDENTS', r.dependents.ordering includes 'social': ask before cascading
```

- Requirements are transitive; a cycle is refused when the registry is built.
- `null` in a change means "inherit" (remove the override). Unknown stored keys are kept: off hides, never deletes.
- `planSwitches` / `planDifferences` give a plan's switch set and what moving to it would change.
- `unknownFeatureNames(source, keys)` is the static guard for names used in code that aren't in the registry.
