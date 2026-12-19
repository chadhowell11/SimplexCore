// @ts-check
// Turning what a scan gathered into the facts one profile scores (D11). PURE, so a scan can be scored again under
// another industry from what it already has (the stored home page and Google's answer), with no new calls.
import { readSiteSignals } from './site.js';
import { termsFor } from './score.js';

/**
 * @param {import('./profiles.js').Profile} P
 * @param {{
 *   checkedOn: string,
 *   place: any | null,                 // the normalized Google listing (lib/presence.js normalizePlace), or null
 *   google: { state: string, why?: string | null },
 *   website: { state: string, why?: string | null, url?: string | null },   // 'read' with `page`, or why not
 *   page: { url: string, html: string, robots?: string, lastModified?: string } | null,
 *   speed: any, search: any, design: any, city?: string | null,
 * }} g
 * @returns {import('./score.js').PresenceFacts}
 */
export function assembleFacts(P, g) {
  const place = g.place;
  const signals = g.page ? readSiteSignals(g.page.html, g.page.url, P, { robotsHeader: g.page.robots || null, lastModifiedHeader: g.page.lastModified || null }) : null;
  const website = g.page ? { state: 'read', why: null, url: g.page.url, signals } : g.website;
  // What the business is: from Google (its types, its name, Google's own name for its type), else what its page says
  // about itself (schema.org servesCuisine), as Restful does.
  const fromGoogle = place ? termsFor(P, { primaryType: place.primaryType, types: place.types, displayType: place.displayType, name: place.name }) : null;
  const fromPage = !place && signals ? termsFor(P, { name: signals.title }) : null;
  const what = (P.key === 'restaurant' ? (place ? termsFor(P, { primaryType: place.primaryType, types: place.types }) : null) : (fromGoogle || fromPage))
    || (signals && signals.servesCuisine.length ? signals.servesCuisine : null);
  const area = (place && place.area) || null;
  const city = (place && place.city) || (g.city ? String(g.city).trim() : null) || null;
  const areaTerms = [...new Set([area, city, signals && !place ? signals.locality : null].filter((x) => typeof x === 'string' && x.trim()).map(String))];
  const placeFacts = place ? (({ location: _l, primaryType: _p, types: _t, displayType: _d, area: _a, city: _c, ...rest }) => rest)(place) : null;
  return {
    checkedOn: g.checkedOn, terms: { what, area: areaTerms.length ? areaTerms : null }, website,
    google: placeFacts ? { ...g.google, place: placeFacts } : g.google, speed: g.speed, search: g.search, design: g.design, platform: null,
  };
}
