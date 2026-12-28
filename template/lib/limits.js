// @ts-check
// A small in-memory limit for the public forms (sign-in, forgot password), beside Supabase's own. One server process.
import { HttpError } from './errors.js';
/** @param {{ max: number, minutes: number }} o */
export function limiter({ max, minutes }) {
  /** @type {Map<string, number[]>} */ const hits = new Map();
  return {
    /** @param {string[]} keys Counts one try against each key; throws 429 when any is over. */
    hit(keys, now = Date.now()) {
      if (hits.size > 20_000) for (const [k, v] of hits) if (now - v[v.length - 1] > minutes * 60_000) hits.delete(k);
      let over = false;
      for (const k of keys) {
        const recent = (hits.get(k) || []).filter((t) => now - t < minutes * 60_000);
        if (recent.length >= max) over = true; else recent.push(now);
        hits.set(k, recent);
      }
      if (over) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', `Too many tries. Wait ${minutes} minutes and try again.`);
    },
  };
}
