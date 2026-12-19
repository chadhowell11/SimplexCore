import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFeatures, unknownFeatureNames } from '../index.js';

// A quote-model registry shaped like TatamiWay's (kinds) and Restful's (requirements).
const quote = createFeatures([
  { key: 'site', requires: [], default_for_new: true },
  { key: 'scheduling', requires: [], kinds: ['dojo'] },
  { key: 'attendance', requires: ['scheduling'], kinds: ['dojo'] },
  { key: 'assistants', requires: ['attendance'], kinds: ['dojo'] },
  { key: 'directory', requires: [], kinds: ['association'] },
], { defaultKind: 'dojo' });

// A plan-catalog registry shaped like MorphSight's.
const catalog = createFeatures([
  { key: 'public_site', requires: [], min_tier: 'breeder' },
  { key: 'listings', requires: ['public_site'], min_tier: 'breeder' },
  { key: 'custom_domain', requires: ['public_site'], min_tier: 'storefront' },
], { tiers: ['keeper', 'breeder', 'storefront'] });

test('quote model: on only when stored true and every requirement (transitively) is on', () => {
  const t = { kind: 'dojo', features: { scheduling: true, attendance: true, assistants: true } };
  assert.equal(quote.featureOn(t, 'assistants'), true);
  assert.equal(quote.featureOn({ ...t, features: { ...t.features, scheduling: false } }, 'assistants'), false, 'a requirement two levels down is off');
  assert.equal(quote.featureOn({ kind: 'dojo', features: { site: 'yes' } }, 'site'), false, 'only true is on');
  assert.equal(quote.featureOn(null, 'site'), false);
});

test('a switch outside the tenant kind is off whatever is stored; a tenant with no kind is the default kind', () => {
  assert.equal(quote.featureOn({ kind: 'association', features: { scheduling: true } }, 'scheduling'), false);
  assert.equal(quote.featureOn({ kind: 'association', features: { directory: true } }, 'directory'), true);
  assert.equal(quote.featureOn({ features: { scheduling: true } }, 'scheduling'), true);
  assert.equal(quote.featureOn({ features: { directory: true } }, 'directory'), false, 'no kind is a dojo');
  assert.deepEqual(quote.featuresFor('association'), ['site', 'directory']);
  assert.deepEqual(quote.startsOn('dojo'), ['site']);
});

test('an unknown key throws (a typo must never read as off)', () => {
  assert.throws(() => quote.featureOn({}, 'sheduling'), /unknown feature "sheduling"/);
  assert.throws(() => quote.requireFeature('nope'), /unknown feature/);
});

test('the registry is checked: duplicate keys, unknown requirements, unknown tiers and cycles are refused', () => {
  assert.throws(() => createFeatures([{ key: 'a' }, { key: 'a' }]), /twice/);
  assert.throws(() => createFeatures([{ key: 'a', requires: ['b'] }]), /unknown "b"/);
  assert.throws(() => createFeatures([{ key: 'a', min_tier: 'gold' }], { tiers: ['free'] }), /unknown tier/);
  assert.throws(() => createFeatures([{ key: 'a', requires: ['b'] }, { key: 'b', requires: ['a'] }]), /cycle/);
});

test('plan catalog: the tier decides, a forced on ignores it, a forced off wins, requirements still hold', () => {
  const t = (tier, features = {}) => ({ tier, features });
  assert.equal(catalog.featureOn(t('breeder'), 'listings'), true);
  assert.equal(catalog.featureOn(t('keeper'), 'listings'), false);
  assert.equal(catalog.featureOn(t('breeder'), 'custom_domain'), false);
  assert.equal(catalog.featureOn(t('breeder', { custom_domain: 'on' }), 'custom_domain'), true, 'a comp');
  assert.equal(catalog.featureOn(t('storefront', { public_site: 'off' }), 'custom_domain'), false, 'a forced-off requirement');
  assert.equal(catalog.featureOn(t('keeper', { custom_domain: 'on' }), 'custom_domain'), false, 'a comp still needs its requirement');
  assert.equal(catalog.featureOn(t(null), 'public_site'), false, 'no tier is no plan');
});

test('changeFeatures: refuses with every problem listed, or cascades; changes say from and to', () => {
  const cur = { scheduling: true, attendance: true, assistants: true };
  const dojo = { kind: 'dojo' };
  const off = quote.changeFeatures(cur, { scheduling: false }, { tenant: dojo });
  assert.deepEqual(off, { ok: false, code: 'FEATURE_DEPENDENTS', dependents: { scheduling: ['attendance', 'assistants'] } });
  const offAll = quote.changeFeatures(cur, { scheduling: false }, { cascade: true, tenant: dojo });
  assert.equal(offAll.ok, true);
  assert.deepEqual(offAll.next, { scheduling: false, attendance: false, assistants: false });
  assert.deepEqual(offAll.changes.map((c) => c.key), ['scheduling', 'attendance', 'assistants']);
  const on = quote.changeFeatures({}, { assistants: true, site: true }, { tenant: dojo });
  assert.deepEqual(on, { ok: false, code: 'FEATURE_REQUIRES', missing: { assistants: ['scheduling', 'attendance'] } });
  const onBoth = quote.changeFeatures({}, { scheduling: true, attendance: true }, { tenant: dojo });
  assert.equal(onBoth.ok, true, 'a requirement switched on in the same change counts');
  const together = quote.changeFeatures(cur, { scheduling: false, attendance: false, assistants: false }, { tenant: dojo });
  assert.equal(together.ok, true, 'dependents switched off in the same change count');
});

test('changeFeatures keeps stored keys outside the registry (off hides, never deletes) and refuses non-booleans', () => {
  const r = quote.changeFeatures({ legacy_thing: true }, { site: true });
  assert.equal(r.ok, true);
  assert.equal(r.next.legacy_thing, true);
  assert.throws(() => quote.changeFeatures({}, { site: 'yes' }), /true, false or null/);
  assert.throws(() => quote.changeFeatures({}, { nope: true }), /unknown feature/);
});

test('changeFeatures under the catalog: null removes an override (inherit)', () => {
  const r = catalog.changeFeatures({ custom_domain: 'on' }, { custom_domain: null }, { tenant: { tier: 'breeder' } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.next, {});
  assert.deepEqual(r.changes, [{ key: 'custom_domain', from: true, to: false }]);
});

test('planSwitches and planDifferences leave the seed-only switches alone', () => {
  assert.deepEqual(quote.planSwitches(['site', 'scheduling'], { kind: 'dojo', leave: ['assistants'] }), { site: true, scheduling: true, attendance: false });
  assert.deepEqual(quote.planDifferences({ site: true, attendance: true }, ['site', 'scheduling'], { kind: 'dojo', leave: ['assistants'] }), ['scheduling', 'attendance']);
});

test('requireFeature answers 404, never 403', () => {
  const mw = quote.requireFeature('site');
  let got; mw({ tenant: { features: { site: false } } }, {}, (e) => { got = e; });
  assert.equal(got.status, 404);
  got = 'unset'; mw({ tenant: { features: { site: true } } }, {}, (e) => { got = e; });
  assert.equal(got, undefined);
  got = 'unset'; mw({ tenant: null }, {}, (e) => { got = e; });
  assert.equal(got.status, 404);
});

test('unknownFeatureNames finds names in code that are not in the registry (with a positive control)', () => {
  const src = "if (featureOn(req.tenant, 'site')) {}\nrouter.use(requireFeature(\"sheduling\"));\nconst n = { feature: 'directory' };\n<a data-feature='ghost'>";
  assert.deepEqual(unknownFeatureNames(src, quote.KEYS), ['sheduling', 'ghost']);
  assert.deepEqual(unknownFeatureNames("featureOn(t, 'site')", quote.KEYS), []);
});
