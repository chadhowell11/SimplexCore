// @ts-check
// Which industry profile a business is (D11), from what Google says it is and what its own site says. PURE. The answer
// carries how sure it is and why, in words, because the operator confirms or changes it before a scan is approved; a
// business nothing matches is the general profile, and the report says so.
import { PROFILES, DEFAULT_PROFILE } from './profiles.js';

/**
 * @param {{ primaryType?: string | null, types?: string[] | null, name?: string | null, schemaTypes?: string[] | null, words?: string | null }} o
 *   primaryType and types: Google's; name: the business's name; schemaTypes and words: from its home page (site.js pageIdentity)
 * @returns {{ key: string, confidence: 'high' | 'medium' | 'low', why: string }}
 */
export function detectIndustry(o) {
  const types = (o.types || []).filter((t) => typeof t === 'string');
  const name = ` ${String(o.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const words = ` ${String(o.words || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const schema = (o.schemaTypes || []).filter((t) => typeof t === 'string');
  const specific = Object.values(PROFILES).filter((p) => !p.general);
  const typeHit = (/** @type {any} */ p, /** @type {string} */ t) => p.detect.primaryTypes.includes(t) || (p.detect.typePattern && new RegExp(p.detect.typePattern).test(t) && !p.detect.notTypes.includes(t));
  /** @param {string} hay @param {string[]} list */
  const wordIn = (hay, list) => list.find((w) => hay.includes(` ${w.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `)) || null;

  // A name that says what the business is wins over a generic Google type ("Riverside Karate" listed as a gym).
  for (const p of specific) {
    if (o.primaryType && typeHit(p, o.primaryType)) return { key: p.key, confidence: 'high', why: `Google lists it as ${o.primaryType.replace(/_/g, ' ')}.` };
  }
  for (const p of specific) {
    const w = wordIn(name, p.detect.nameWords);
    if (w) return { key: p.key, confidence: 'medium', why: `Its name says "${w}".` };
  }
  for (const p of specific) {
    const t = types.find((x) => typeHit(p, x));
    if (t) return { key: p.key, confidence: 'medium', why: `Google lists it as ${t.replace(/_/g, ' ')} among its types.` };
  }
  for (const p of specific) {
    const s = schema.find((x) => p.detect.schemaTypes.includes(x));
    if (s) return { key: p.key, confidence: 'medium', why: `Its website describes itself as a ${s} (schema.org).` };
  }
  for (const p of specific) {
    const w = wordIn(words, p.detect.nameWords);
    if (w) return { key: p.key, confidence: 'low', why: `Its website's title or heading says "${w}".` };
  }
  const shown = o.primaryType ? ` Google lists it as ${o.primaryType.replace(/_/g, ' ')}.` : '';
  return { key: DEFAULT_PROFILE, confidence: 'low', why: `No industry profile matched, so the general one is used.${shown}` };
}
