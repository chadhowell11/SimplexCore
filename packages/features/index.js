// @ts-check
// @simplexit/features: feature switches (PLATFORM-STANDARD §5).
//
// Derived from Restful (lib/logic/features.js, middleware/features.js, lib/enums.js), TatamiWay (lib/features.js) and
// MorphSight (app/lib/billing/entitlements.ts). One engine for both pricing models:
//   - per-tenant quote (Restful, TatamiWay): a switch is on when it is stored as true;
//   - plan catalog (MorphSight): a switch is on when the tenant's tier is at or above the feature's `min_tier`, unless
//     a platform admin forced it ('on' ignores the tier, 'off' turns it off).
// Either way a switch is on only when everything it requires is on too (transitively; a cycle is off, never on), and
// a switch outside the tenant's kind is off (TatamiWay's dojo vs association).
//
// The rules every platform keeps: code reads switches only through featureOn / effectiveFeatures; an unknown name
// throws, so a typo can't read as "off"; off hides and never deletes; an off feature answers 404.

/**
 * @typedef {{ key: string, label?: string, group?: string, requires?: readonly string[], stage?: 'ga' | 'beta',
 *   kinds?: readonly string[], min_tier?: string, default_for_new?: boolean, [k: string]: unknown }} FeatureDef
 * @typedef {boolean | 'on' | 'off'} Stored
 * @typedef {{ features?: Record<string, Stored> | null, kind?: string | null, tier?: string | null } | null | undefined} TenantLike
 * @typedef {{ ok: true, next: Record<string, Stored>, changes: { key: string, from: boolean, to: boolean }[] }
 *   | { ok: false, code: 'FEATURE_REQUIRES', missing: Record<string, string[]> }
 *   | { ok: false, code: 'FEATURE_DEPENDENTS', dependents: Record<string, string[]> }} ChangeResult
 */

/**
 * Build the functions for one platform's registry. Checks the registry once: unique keys, known requirements, known
 * tiers, no requirement cycles.
 * @param {readonly FeatureDef[]} registry
 * @param {{ tiers?: readonly string[], defaultKind?: string }} [o] tiers in rising order, for the plan catalog
 */
export function createFeatures(registry, { tiers = [], defaultKind = undefined } = {}) {
  /** @type {Map<string, FeatureDef>} */ const byKey = new Map();
  for (const f of registry) {
    if (!f || typeof f.key !== 'string' || !f.key) throw new Error('every feature needs a key');
    if (byKey.has(f.key)) throw new Error(`feature "${f.key}" is listed twice`);
    byKey.set(f.key, f);
  }
  const KEYS = Object.freeze(registry.map((f) => f.key));
  for (const f of registry) {
    for (const r of f.requires || []) if (!byKey.has(r)) throw new Error(`feature "${f.key}" requires unknown "${r}"`);
    if (f.min_tier !== undefined && !tiers.includes(f.min_tier)) throw new Error(`feature "${f.key}" names unknown tier "${f.min_tier}" (have: ${tiers.join(', ') || 'none'})`);
  }

  /** @param {string} key */
  const def = (key) => {
    const d = byKey.get(key);
    if (!d) throw new Error(`unknown feature "${key}" (have: ${KEYS.join(', ')})`);
    return d;
  };
  /** @param {string} key */
  const reqs = (key) => def(key).requires || [];

  /** Keys `key` needs, transitively, in dependency order. @param {string} key */
  function requirementsOf(key) {
    /** @type {string[]} */ const out = [];
    /** @param {string} k @param {Set<string>} path */
    const walk = (k, path) => {
      for (const r of reqs(k)) {
        if (path.has(r)) throw new Error(`features "${[...path, r].join('" -> "')}" form a cycle`);
        if (!out.includes(r)) { walk(r, new Set([...path, r])); out.push(r); }
      }
    };
    walk(key, new Set([key]));
    return out;
  }
  for (const k of KEYS) requirementsOf(k); // refuse a registry with a cycle up front

  /** Keys that need `key`, transitively. @param {string} key */
  const dependentsOf = (key) => { def(key); return KEYS.filter((k) => k !== key && requirementsOf(k).includes(key)); };

  /**
   * May a tenant of this kind have this switch at all? A tenant with no kind is the `defaultKind` (TatamiWay: dojo);
   * with no default either, kinds don't restrict (Restful and MorphSight have one kind of tenant).
   * @param {string} key @param {string | null | undefined} kind
   */
  const forKind = (key, kind) => { const k = def(key).kinds; const eff = kind || defaultKind; return !k || !eff || k.includes(eff); };

  /** @param {string | null | undefined} tier @param {string} min */
  const tierAtLeast = (tier, min) => tier != null && tiers.indexOf(tier) >= 0 && tiers.indexOf(tier) >= tiers.indexOf(min);

  /** The switch on its own, before requirements. @param {TenantLike} t @param {string} key */
  function base(t, key) {
    const d = def(key);
    if (!forKind(key, t && t.kind)) return false;
    const v = t && t.features ? t.features[key] : undefined;
    if (v === 'off' || v === false) return false;
    if (v === 'on' || v === true) return true;
    return d.min_tier !== undefined && tierAtLeast(t && t.tier, d.min_tier);
  }

  /**
   * On only when the switch is on and every requirement is on. An unknown key throws.
   * @param {TenantLike} tenant @param {string} key
   */
  function featureOn(tenant, key) {
    def(key);
    return base(tenant, key) && requirementsOf(key).every((r) => base(tenant, r));
  }

  /** Every key in the registry, on or off (what a page or the browser is told). @param {TenantLike} tenant */
  const effectiveFeatures = (tenant) => Object.fromEntries(KEYS.map((k) => [k, featureOn(tenant, k)]));

  /**
   * Apply switch changes with the dependency rules. Turning one on whose requirements are off is refused
   * (FEATURE_REQUIRES) unless `cascade`, which turns them on too; turning one off that others need is refused
   * (FEATURE_DEPENDENTS) unless `cascade`, which turns those off too. Every problem is reported at once (Restful),
   * stored keys outside the registry are kept (TatamiWay: off hides, never deletes), values must be booleans, and
   * nothing outside the registry may be set.
   * Under the plan catalog the values written are overrides: true/'on' forces on, false/'off' forces off, and
   * `inherit` (set[key] = null) removes the override.
   * @param {Record<string, Stored> | null | undefined} current @param {Record<string, boolean | null>} set
   * @param {{ cascade?: boolean, tenant?: TenantLike }} [o] tenant: kind and tier, for the plan catalog
   * @returns {ChangeResult}
   */
  function changeFeatures(current, set, { cascade = false, tenant = null } = {}) {
    for (const [k, v] of Object.entries(set)) {
      def(k);
      if (typeof v !== 'boolean' && v !== null) throw new Error(`feature "${k}" must be true, false or null (inherit)`);
    }
    /** @type {Record<string, Stored>} */ const next = { ...(current || {}) };
    for (const [k, v] of Object.entries(set)) { if (v === null) delete next[k]; else next[k] = v; }
    const ctx = { kind: tenant && tenant.kind, tier: tenant && tenant.tier };
    const on = (/** @type {string} */ k) => featureOn({ ...ctx, features: next }, k);
    /** @type {Record<string, string[]>} */ const missing = {};
    /** @type {Record<string, string[]>} */ const dependents = {};
    for (const [k, v] of Object.entries(set)) {
      if (v === true) {
        const m = requirementsOf(k).filter((r) => !base({ ...ctx, features: next }, r));
        if (m.length) { if (cascade) for (const r of m) next[r] = true; else missing[k] = m; }
      } else if (v === false) {
        const d = dependentsOf(k).filter((x) => set[x] !== false && base({ ...ctx, features: next }, x));
        if (d.length) { if (cascade) for (const x of d) next[x] = false; else dependents[k] = d; }
      }
    }
    if (Object.keys(missing).length) return { ok: false, code: 'FEATURE_REQUIRES', missing };
    if (Object.keys(dependents).length) return { ok: false, code: 'FEATURE_DEPENDENTS', dependents };
    const before = (/** @type {string} */ k) => featureOn({ ...ctx, features: current || {} }, k);
    const changes = KEYS.filter((k) => before(k) !== on(k)).map((k) => ({ key: k, from: before(k), to: on(k) }));
    return { ok: true, next, changes };
  }

  /** The switches a tenant of this kind can have. @param {string} [kind] */
  const featuresFor = (kind) => KEYS.filter((k) => forKind(k, kind));

  /** The switches a new tenant of this kind starts with: those marked default_for_new that it can have. @param {string} [kind] */
  const startsOn = (kind) => featuresFor(kind).filter((k) => def(k).default_for_new === true);

  /**
   * The switches a set of features (a plan, a package, a quote) sets: on for those listed, off for the rest, leaving
   * out the ones in `leave` (seed-only switches, switches turned on one tenant at a time).
   * @param {readonly string[]} included @param {{ leave?: readonly string[], kind?: string }} [o]
   */
  function planSwitches(included, { leave = [], kind } = {}) {
    for (const k of included) def(k);
    return Object.fromEntries(featuresFor(kind).filter((k) => !leave.includes(k)).map((k) => [k, included.includes(k)]));
  }

  /** Keys where a tenant's stored switches differ from a plan's. @param {Record<string, Stored>} current @param {readonly string[]} included @param {{ leave?: readonly string[], kind?: string }} [o] */
  function planDifferences(current, included, o = {}) {
    const want = planSwitches(included, o);
    return Object.keys(want).filter((k) => (current[k] === true || current[k] === 'on') !== want[k]);
  }

  /**
   * requireFeature(key): middleware that answers 404 (never 403) when the feature is off for req.tenant. An unknown
   * key throws when the route is built, not when it is called.
   * @param {string} key
   */
  function requireFeature(key) {
    def(key);
    /** @param {any} req @param {any} _res @param {(e?: unknown) => void} next */
    return (req, _res, next) => (req.tenant && featureOn(req.tenant, key) ? next() : next(Object.assign(new Error('Not found.'), { status: 404, code: 'NOT_FOUND', expose: true })));
  }

  return Object.freeze({
    registry, KEYS, tiers, def, featureOn, effectiveFeatures, requirementsOf, dependentsOf, changeFeatures, forKind,
    featuresFor, startsOn, planSwitches, planDifferences, requireFeature,
  });
}

/**
 * The feature-name guard (PLATFORM-STANDARD §5: "a test fails on a name that is not in the registry"). Finds the
 * literal names passed to featureOn / requireFeature / FEATURE / data-feature in `source` that aren't keys.
 * @param {string} source @param {readonly string[]} keys
 * @returns {string[]}
 */
export function unknownFeatureNames(source, keys) {
  const re = /(?:featureOn\s*\(\s*[^,()]+,\s*|requireFeature\s*\(\s*|feature\s*:\s*|data-feature=)['"`]([A-Za-z_][\w-]*)['"`]/g;
  const out = new Set();
  for (const m of String(source).matchAll(re)) if (!keys.includes(m[1])) out.add(m[1]);
  return [...out];
}
