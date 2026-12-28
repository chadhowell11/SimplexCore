// Generated from index.js by scripts/package-types.mjs; don't edit it here.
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
export function createFeatures(registry: readonly FeatureDef[], { tiers, defaultKind }?: {
    tiers?: readonly string[];
    defaultKind?: string;
}): Readonly<{
    registry: readonly FeatureDef[];
    KEYS: readonly string[];
    tiers: readonly string[];
    def: (key: string) => FeatureDef;
    featureOn: (tenant: TenantLike, key: string) => boolean;
    effectiveFeatures: (tenant: TenantLike) => {
        [k: string]: boolean;
    };
    requirementsOf: (key: string) => string[];
    dependentsOf: (key: string) => string[];
    changeFeatures: (current: Record<string, Stored> | null | undefined, set: Record<string, boolean | null>, { cascade, tenant }?: {
        cascade?: boolean;
        tenant?: TenantLike;
    }) => ChangeResult;
    forKind: (key: string, kind: string | null | undefined) => boolean;
    featuresFor: (kind?: string) => string[];
    startsOn: (kind?: string) => string[];
    planSwitches: (included: readonly string[], { leave, kind }?: {
        leave?: readonly string[];
        kind?: string;
    }) => {
        [k: string]: boolean;
    };
    planDifferences: (current: Record<string, Stored>, included: readonly string[], o?: {
        leave?: readonly string[];
        kind?: string;
    }) => string[];
    requireFeature: (key: string) => (req: any, _res: any, next: (e?: unknown) => void) => void;
}>;
/**
 * The feature-name guard (PLATFORM-STANDARD §5: "a test fails on a name that is not in the registry"). Finds the
 * literal names passed to featureOn / requireFeature / FEATURE / data-feature in `source` that aren't keys.
 * @param {string} source @param {readonly string[]} keys
 * @returns {string[]}
 */
export function unknownFeatureNames(source: string, keys: readonly string[]): string[];
export type FeatureDef = {
    key: string;
    label?: string;
    group?: string;
    requires?: readonly string[];
    stage?: "ga" | "beta";
    kinds?: readonly string[];
    min_tier?: string;
    default_for_new?: boolean;
    [k: string]: unknown;
};
export type Stored = boolean | "on" | "off";
export type TenantLike = {
    features?: Record<string, Stored> | null;
    kind?: string | null;
    tier?: string | null;
} | null | undefined;
export type ChangeResult = {
    ok: true;
    next: Record<string, Stored>;
    changes: {
        key: string;
        from: boolean;
        to: boolean;
    }[];
} | {
    ok: false;
    code: "FEATURE_REQUIRES";
    missing: Record<string, string[]>;
} | {
    ok: false;
    code: "FEATURE_DEPENDENTS";
    dependents: Record<string, string[]>;
};
