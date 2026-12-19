# @simplexit/guards

The portfolio's static rules as data. Each rule carries a sample it must catch and one it must leave alone, and
`runRule` proves both before it reports "nothing found", so a guard can't pass by being broken.

```js
import { walk, runRule, RULES, envBoundary, importBoundary, constructorBoundary, unknownNames } from '@simplexit/guards';
const files = walk(ROOT, { skip: ['node_modules', 'test'] });
assert.deepEqual(runRule(RULES.noNativeDialogs, files.filter((f) => f.rel.startsWith('admin/'))), []);
assert.deepEqual(runRule(envBoundary('TS_', ['lib/db.js', 'lib/email.js', 'lib/stripe.js']), files), []);
assert.deepEqual(runRule(importBoundary('stripe', ['lib/stripe.js']), files), []);
assert.deepEqual(runRule(constructorBoundary(['createClient', 'new Pool'], ['lib/db.js']), files), []);
assert.deepEqual(unknownNames(files, FEATURE_KEYS), []);
```

Rules: `noNativeDialogs`, `noInnerHtml`, `noEmoji`, `noDateNowInLogic`, `noFloatMoney`, `hexColour`, plus the three
boundary builders. Comments are ignored unless `{ comments: true }`.
