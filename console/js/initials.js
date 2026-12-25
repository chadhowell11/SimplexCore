// A name's initials and its tint, for a tenant with no logo (D42). Pure: no DOM, so a unit test can hold it.
export const TINTS = 6;
const SMALL = new Set(['the', 'a', 'an', 'of', 'and', 'at', 'la', 'el']);

/** Two letters at most: "The Carson's Table" is CT, "Jissen" is J. @param {string|null|undefined} name */
export function initials(name) {
  const words = String(name || '').replace(/['\u2019]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const main = words.filter((w) => !SMALL.has(w.toLowerCase()));
  return (main.length ? main : words).slice(0, 2).map((w) => [...w][0].toUpperCase()).join('') || '?';
}
/** The same name always gets the same tint. @param {string|null|undefined} name */
export function tintOf(name) {
  let n = 0;
  for (const c of String(name || '')) n = (n * 31 + c.codePointAt(0)) % 9973;
  return n % TINTS;
}
