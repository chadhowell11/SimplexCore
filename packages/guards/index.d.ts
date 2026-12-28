// Generated from index.js by scripts/package-types.mjs; don't edit it here.
/** @typedef {{ name: string, re: RegExp, control: string, clean?: string, why: string, allow?: string[] }} Rule */
/** @typedef {{ path: string, rel: string, text: string }} SourceFile */
/**
 * Every file under root with one of the extensions, as { path, rel, text }. rel uses forward slashes.
 * @param {string} root @param {{ exts?: string[], skip?: string[] }} [o]
 * @returns {SourceFile[]}
 */
export function walk(root: string, { exts, skip }?: {
    exts?: string[];
    skip?: string[];
}): SourceFile[];
/** Comments are not code: a rule should not fire on a sentence explaining it. Line and block comments are blanked. */
export function stripComments(src: any): any;
/**
 * Proves the rule on its control and clean sample, then lists the files it catches ("rel:line: text").
 * @param {Rule} rule @param {SourceFile[]} files @param {{ allow?: string[], comments?: boolean }} [o]
 * @returns {string[]}
 */
export function runRule(rule: Rule, files: SourceFile[], { allow, comments }?: {
    allow?: string[];
    comments?: boolean;
}): string[];
/**
 * Only the named files may read an env prefix (PLATFORM-STANDARD §1: TS_* in lib/db.js and friends).
 * @param {string} prefix e.g. 'TS_' @param {string[]} allow files (rel paths) that may
 * @returns {Rule}
 */
export function envBoundary(prefix: string, allow: string[]): Rule;
/**
 * Only the named files may import a module (the Stripe SDK in lib/stripe.js, the Anthropic SDK in lib/ai.js).
 * @param {string} spec module name @param {string[]} allow
 * @returns {Rule}
 */
export function importBoundary(spec: string, allow: string[]): Rule;
/**
 * Only the named files may construct a client with one of these constructors (lib/db.js builds pg and Supabase clients).
 * @param {string[]} calls e.g. ['new Pool', 'new pg.Pool', 'createClient'] @param {string[]} allow
 * @returns {Rule}
 */
export function constructorBoundary(calls: string[], allow: string[]): Rule;
/**
 * Names used in source that a registry doesn't have, for any call shape: featureOn(t, 'x') and requireFeature('x').
 * @param {SourceFile[]} files @param {string[]} known @param {RegExp} [call]
 */
export function unknownNames(files: SourceFile[], known: string[], call?: RegExp): string[];
/** @type {Record<string, Rule>} */
export const RULES: Record<string, Rule>;
export namespace hexColour {
    let name: string;
    let why: string;
    let re: RegExp;
    let control: string;
    let clean: string;
}
export type Rule = {
    name: string;
    re: RegExp;
    control: string;
    clean?: string;
    why: string;
    allow?: string[];
};
export type SourceFile = {
    path: string;
    rel: string;
    text: string;
};
