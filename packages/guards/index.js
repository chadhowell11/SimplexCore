// @ts-check
// @simplexit/guards: the portfolio's static rules as data, so every platform's test suite checks the same thing the
// same way (PLATFORM-STANDARD §1, §9; UI-UX-STANDARD §3). Each rule carries a positive control (a sample it must catch)
// and a clean sample (one it must leave alone); runRule() proves both before it trusts "nothing found". A guard that
// can't catch its own control fails loudly instead of passing quietly.
//   import { walk, runRule, RULES, envBoundary } from '@simplexit/guards';
//   const files = walk(ROOT, { exts: ['.js'], skip: ['node_modules', 'test'] });
//   assert.deepEqual(runRule(RULES.noNativeDialogs, files.filter((f) => f.rel.startsWith('admin/'))), []);
//   assert.deepEqual(runRule(envBoundary('TS_', ['lib/db.js', 'lib/email.js']), files), []);
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** @typedef {{ name: string, re: RegExp, control: string, clean?: string, why: string, allow?: string[] }} Rule */
/** @typedef {{ path: string, rel: string, text: string }} SourceFile */

/**
 * Every file under root with one of the extensions, as { path, rel, text }. rel uses forward slashes.
 * @param {string} root @param {{ exts?: string[], skip?: string[] }} [o]
 * @returns {SourceFile[]}
 */
export function walk(root, { exts = ['.js', '.mjs', '.cjs', '.ts', '.tsx'], skip = ['node_modules', '.git', 'coverage'] } = {}) {
  /** @type {SourceFile[]} */
  const out = [];
  const go = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const r = relative(root, p).split(sep).join('/');
      if (skip.some((s) => r === s || r.startsWith(`${s}/`) || name === s)) continue;
      const st = statSync(p);
      if (st.isDirectory()) go(p);
      else if (exts.some((e) => name.endsWith(e))) out.push({ path: p, rel: r, text: readFileSync(p, 'utf8') });
    }
  };
  go(root);
  return out;
}

/** Comments are not code: a rule should not fire on a sentence explaining it. Line and block comments are blanked. */
export function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, p) => p);
}

/**
 * Proves the rule on its control and clean sample, then lists the files it catches ("rel:line: text").
 * @param {Rule} rule @param {SourceFile[]} files @param {{ allow?: string[], comments?: boolean }} [o]
 * @returns {string[]}
 */
export function runRule(rule, files, { allow = [], comments = false } = {}) {
  const re = new RegExp(rule.re.source, rule.re.flags.replace('g', ''));
  if (!re.test(rule.control)) throw new Error(`guard "${rule.name}" does not catch its own control: ${rule.control}`);
  if (rule.clean != null && re.test(rule.clean)) throw new Error(`guard "${rule.name}" catches its clean sample: ${rule.clean}`);
  const allowed = new Set([...(rule.allow || []), ...allow]);
  const out = [];
  for (const f of files) {
    if (allowed.has(f.rel)) continue;
    const text = comments ? f.text : stripComments(f.text);
    text.split('\n').forEach((line, i) => { if (re.test(line)) out.push(`${f.rel}:${i + 1}: ${line.trim().slice(0, 120)}`); });
  }
  return out;
}

/** @type {Record<string, Rule>} */
export const RULES = {
  noNativeDialogs: {
    name: 'noNativeDialogs', why: 'Native alert, confirm and prompt are unbranded and block the page; use the kit dialogs.',
    re: /(^|[^.\w$])(window\.)?(alert|confirm|prompt)\s*\(/, control: 'if (confirm("Delete?")) go();', clean: 'await confirmDialog("Delete?")',
  },
  noInnerHtml: {
    name: 'noInnerHtml', why: 'Text from a tenant is never parsed as HTML; build nodes with h().',
    re: /\.(innerHTML|outerHTML)\s*[+]?=|insertAdjacentHTML\s*\(|document\.write\s*\(/, control: 'el.innerHTML = name;', clean: 'el.textContent = name;',
  },
  noEmoji: {
    name: 'noEmoji', why: 'No emoji anywhere in a product; icons are line icons.',
    re: /\p{Extended_Pictographic}/u, control: "label: 'Ready \u{1F680}'", clean: "label: 'Ready', arrow: '\u2192', dot: '\u00B7'",
  },
  noDateNowInLogic: {
    name: 'noDateNowInLogic', why: 'Pure logic takes now and tz as inputs, so it can be tested at any moment.',
    re: /Date\.now\s*\(|new Date\s*\(\s*\)/, control: 'const t = Date.now();', clean: 'const t = new Date(now);',
  },
  noFloatMoney: {
    name: 'noFloatMoney', why: 'Money is integer cents; parseFloat or toFixed on an amount is a rounding bug waiting.',
    re: /\b(amount|price|total|subtotal|cents)\w*\s*=\s*(parseFloat|Number\([^)]*\)\s*\*\s*100\b)|\.toFixed\(2\)\s*\*\s*100/, control: 'const price = parseFloat(input.value);', clean: 'const priceCents = toCents(input.value);',
  },
};

/**
 * Only the named files may read an env prefix (PLATFORM-STANDARD §1: TS_* in lib/db.js and friends).
 * @param {string} prefix e.g. 'TS_' @param {string[]} allow files (rel paths) that may
 * @returns {Rule}
 */
export function envBoundary(prefix, allow) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(prefix)) throw new Error('env prefix must be upper case');
  const p = prefix.replace(/[$]/g, '');
  return {
    name: `envBoundary(${prefix})`, why: `Only ${allow.join(', ')} may read ${prefix}* variables.`, allow,
    re: new RegExp(`process\\.env\\.${p}|process\\.env\\[\\s*['"\`]${p}|\\benv\\.${p}\\w+`),
    control: `const k = process.env.${p}KEY;`, clean: 'const k = config.key;',
  };
}

/**
 * Only the named files may import a module (the Stripe SDK in lib/stripe.js, the Anthropic SDK in lib/ai.js).
 * @param {string} spec module name @param {string[]} allow
 * @returns {Rule}
 */
export function importBoundary(spec, allow) {
  const s = spec.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return {
    name: `importBoundary(${spec})`, why: `Only ${allow.join(', ')} may import ${spec}.`, allow,
    re: new RegExp(`from\\s+['"]${s}(/[^'"]*)?['"]|require\\(\\s*['"]${s}(/[^'"]*)?['"]\\s*\\)|import\\(\\s*['"]${s}(/[^'"]*)?['"]\\s*\\)`),
    control: `import X from '${spec}';`, clean: `import X from '${spec}-other';`,
  };
}

/**
 * Only the named files may construct a client with one of these constructors (lib/db.js builds pg and Supabase clients).
 * @param {string[]} calls e.g. ['new Pool', 'new pg.Pool', 'createClient'] @param {string[]} allow
 * @returns {Rule}
 */
export function constructorBoundary(calls, allow) {
  const alt = calls.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')).join('|');
  return {
    name: `constructorBoundary(${calls.join(', ')})`, why: `Only ${allow.join(', ')} may build these clients.`, allow,
    re: new RegExp(`(^|[^\\w.])(${alt})\\s*\\(`), control: `const c = ${calls[0]}({});`, clean: `const c = make${calls[0].replace(/\W/g, '')}Thing({});`,
  };
}

/**
 * Names used in source that a registry doesn't have, for any call shape: featureOn(t, 'x') and requireFeature('x').
 * @param {SourceFile[]} files @param {string[]} known @param {RegExp} [call]
 */
export function unknownNames(files, known, call = /\b(?:featureOn|requireFeature|startsOn)\s*\(\s*(?:[\w.]+\s*,\s*)?['"]([a-z0-9_]+)['"]/g) {
  const k = new Set(known), out = [];
  for (const f of files) for (const m of stripComments(f.text).matchAll(new RegExp(call.source, call.flags.includes('g') ? call.flags : `${call.flags}g`))) if (!k.has(m[1])) out.push(`${f.rel}: ${m[1]}`);
  return out;
}

/** Lines that hard-code a hex colour, for shared pages whose brand must come from tokens. */
export const hexColour = {
  name: 'hexColour', why: 'Shared pages take colour from tokens and the brand, never a literal.',
  re: /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?(?:[0-9a-fA-F]{2})?\b(?![\w-]*\s*[({])/, control: "el.style.color = '#ff5500';", clean: "el.style.color = 'var(--accent)'; location.hash = '#top';",
};
