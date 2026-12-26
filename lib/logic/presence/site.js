// @ts-check
// What a business's home page says about it, for the Presence Score (D11). PURE: the HTML, the address it came from and
// the industry profile are inputs; lib/presence.js fetches the page (through lib/site-fetch.js) and score.js scores
// what this returns. Ported from Restful's lib/logic/presenceSite.js; the restaurant-only tables (the menu, ordering and
// booking providers, the schema.org types) now come from the profile, so a restaurant reads exactly as it does there.
//
// Everything is read from the HTML as served. A site that draws itself with scripts shows little in its HTML; the score
// says so, never as a list of failures it can't see.
import { NOT_OWN_DOMAIN, SOCIAL } from './profiles.js';

/** @param {string} s */
const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&apos;|&rsquo;|&lsquo;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
  .replace(/&amp;/g, '&');
/** @param {string} s */
const text = (s) => decode(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
/** @param {string} tag @param {string} name */
const attr = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? decode(m[2] ?? m[3] ?? m[4] ?? '').trim() : null; };

/** Whether `host` is `domain` or a subdomain of it. @param {string} host @param {string} domain */
export const onDomain = (host, domain) => host === domain || host.endsWith(`.${domain}`);
/** The first entry of a host→name table that a URL falls under, or null. Keys may carry a path ("yelp.com/reservations"). @param {URL} u @param {Readonly<Record<string, string>>} table */
function provider(u, table) {
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  for (const [k, name] of Object.entries(table)) {
    const [d, ...p] = k.split('/');
    if (onDomain(host, d) && (!p.length || u.pathname.toLowerCase().startsWith(`/${p.join('/')}`))) return name;
  }
  return null;
}

/** Digits of a phone number, the last ten (a US number without its country code). @param {string | null | undefined} s */
export const phoneDigits = (s) => String(s || '').replace(/\D/g, '').slice(-10);

/** schema.org @type values anywhere in the page's JSON-LD, and a street address, phone, town, state, cuisine and the name beside that address if given. @param {string} html */
export function jsonLd(html) {
  /** @type {Set<string>} */ const types = new Set();
  /** @type {string | null} */ let street = null;
  /** @type {string | null} */ let telephone = null;
  /** @type {string | null} */ let locality = null;
  /** @type {string | null} */ let region = null;
  /** @type {string | null} */ let name = null;
  /** @type {string[]} */ const cuisine = [];
  /** @param {any} n @param {number} depth */
  const walk = (n, depth) => {
    if (!n || typeof n !== 'object' || depth > 8) return;
    if (Array.isArray(n)) { for (const x of n) walk(x, depth + 1); return; }
    const t = n['@type'];
    for (const x of Array.isArray(t) ? t : [t]) if (typeof x === 'string') types.add(x.replace(/^https?:\/\/schema\.org\//, ''));
    if (!street && n.address && typeof n.address === 'object' && typeof n.address.streetAddress === 'string') street = n.address.streetAddress.trim() || null;
    if (!telephone && typeof n.telephone === 'string') telephone = n.telephone;
    if (!locality && n.address && typeof n.address === 'object' && typeof n.address.addressLocality === 'string') locality = n.address.addressLocality.trim() || null;
    if (!region && n.address && typeof n.address === 'object' && typeof n.address.addressRegion === 'string') region = n.address.addressRegion.trim() || null;
    if (!name && n.address && typeof n.address === 'object' && typeof n.name === 'string') name = decode(n.name).replace(/\s+/g, ' ').trim().slice(0, 120) || null;
    for (const c of Array.isArray(n.servesCuisine) ? n.servesCuisine : [n.servesCuisine]) if (typeof c === 'string' && c.trim() && cuisine.length < 3) cuisine.push(c.trim().toLowerCase());
    for (const v of Object.values(n)) if (v && typeof v === 'object') walk(v, depth + 1);
  };
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1].trim()), 0); } catch { /* a broken block says nothing */ }
  }
  return { types: [...types], street, telephone, locality, region, name, cuisine };
}

const DAY = /\b(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(day|s|\.)?\b/i;
const TIME = /\b\d{1,2}(:\d{2})?\s?(am|pm|a\.m\.|p\.m\.)|\b([01]?\d|2[0-3]):[0-5]\d\b|\bnoon\b|\bmidnight\b/gi;
const STREET = /\b\d{1,6}\s+(?:[NSEW]\.?\s+)?[A-Za-z0-9.' -]{2,40}?\s(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|pkwy|parkway|pl|place|ct|court|hwy|highway|sq|square|ter|terrace|cir|circle|pike|broadway)\b\.?/i;
const PRICE = /\$\s?\d{1,3}(?:\.\d{2})?\b/g;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_DAY = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(20\d{2}))?/gi;
const NUMERIC_DATE = /\b(1[0-2]|0?[1-9])\/(3[01]|[12]\d|0?[1-9])\/(20\d{2}|\d{2})\b/g;

/**
 * The calendar dates a page's text mentions, month and day with the year when it is written; at most 40, in page order.
 * What they mean against today is the score's question. @param {string} t the page's text
 * @returns {{ m: number, d: number, y: number | null }[]}
 */
export function datesIn(t) {
  /** @type {{ at: number, m: number, d: number, y: number | null }[]} */ const out = [];
  for (const x of t.matchAll(MONTH_DAY)) {
    const m = MONTHS.indexOf(x[1].slice(0, 3).toLowerCase()) + 1; const d = Number(x[2]);
    if (m >= 1 && d >= 1 && d <= 31) out.push({ at: x.index || 0, m, d, y: x[3] ? Number(x[3]) : null });
  }
  for (const x of t.matchAll(NUMERIC_DATE)) {
    const y = Number(x[3]);
    out.push({ at: x.index || 0, m: Number(x[1]), d: Number(x[2]), y: y < 100 ? 2000 + y : y });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 40).map(({ m, d, y }) => ({ m, d, y }));
}

/**
 * Everything the score needs from one home page, read for one industry profile.
 * @param {string} html the page as served
 * @param {string} pageUrl the address it was finally served from (after redirects)
 * @param {import('./profiles.js').Profile} profile
 * @param {{ robotsHeader?: string | null, lastModifiedHeader?: string | null }} [o] the X-Robots-Tag and Last-Modified headers, when sent
 */
export function readSiteSignals(html, pageUrl, profile, o = {}) {
  const P = profile.site;
  const base = new URL(pageUrl);
  const ld = jsonLd(html);
  const body = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const tags = (/** @type {string} */ name) => [...body.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => m[0]);
  /** @param {string} key */
  const meta = (key) => {
    for (const t of tags('meta')) if ((attr(t, 'name') || attr(t, 'property') || '').toLowerCase() === key) return attr(t, 'content') || '';
    return null;
  };
  const pageText = text(body);
  const title = text((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body) || [])[1] || '').slice(0, 200);
  const h1 = [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => {
    const inner = m[1];
    const alts = [...inner.matchAll(/<img\b[^>]*>/gi)].map((i) => attr(i[0], 'alt') || '').join(' ');
    return `${text(inner)} ${alts}`.trim();
  }).filter(Boolean).slice(0, 5);
  const imgs = tags('img');
  const withAlt = imgs.filter((t) => (attr(t, 'alt') || '').length > 0).length;
  const robots = `${meta('robots') || ''} ${o.robotsHeader || ''}`.toLowerCase();

  /** @type {{ url: URL, text: string }[]} */ const links = [];
  for (const m of body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = attr(`<a ${m[1]}>`, 'href');
    if (!href) continue;
    let u;
    try { u = new URL(href, base); } catch { continue; }
    links.push({ url: u, text: `${text(m[2])} ${attr(`<a ${m[1]}>`, 'aria-label') || ''} ${attr(`<a ${m[1]}>`, 'title') || ''}`.trim() });
  }
  const own = (/** @type {URL} */ u) => u.hostname.replace(/^www\./, '') === base.hostname.replace(/^www\./, '');

  // What the business offers (a menu, a schedule, its services): a link that says so, by what it opens. Prices on the
  // page itself count as the offer on the page.
  const offerLink = new RegExp(P.offerLink, 'i'); const offerPath = new RegExp(P.offerPath, 'i');
  const offerLinks = links.filter((l) => offerLink.test(l.text) || offerPath.test(l.url.pathname));
  const kind = (/** @type {URL} */ u) => /\.pdf$/i.test(u.pathname) || /docs\.google\.com|drive\.google\.com|issuu\.com|dropbox\.com/i.test(u.hostname) ? 'pdf'
    : /\.(jpe?g|png|webp|gif)$/i.test(u.pathname) ? 'image' : 'page';
  const offerKinds = new Set(offerLinks.map((l) => kind(l.url)));
  // A button on its own site counts only when it opens another page there: a "#" that goes nowhere (or opens a pop-up we
  // can't follow), a PDF or a picture is not a way to act.
  const ownPage = (/** @type {URL} */ u) => own(u) && /^https?:$/.test(u.protocol) && kind(u) === 'page'
    && !(u.pathname.replace(/\/+$/, '') === base.pathname.replace(/\/+$/, '') && u.search === base.search);
  const pricesOnPage = (pageText.match(PRICE) || []).length;
  const offer = offerKinds.has('page') || pricesOnPage >= P.pricesForOffer ? 'page' : offerKinds.has('pdf') ? 'pdf' : offerKinds.has('image') ? 'image' : 'none';

  const directText = new RegExp(P.directText, 'i'); const bookText = new RegExp(P.bookText, 'i');
  /** @type {Set<string>} */ const marketplaces = new Set(); /** @type {Set<string>} */ const direct = new Set(); /** @type {Set<string>} */ const booking = new Set(); /** @type {Set<string>} */ const social = new Set();
  for (const l of links) {
    const m = provider(l.url, P.marketplaces); if (m) marketplaces.add(m);
    const d = provider(l.url, P.direct); if (d) direct.add(d);
    const b = provider(l.url, P.booking); if (b) booking.add(b);
    const s = provider(l.url, SOCIAL); if (s) social.add(s);
    if (ownPage(l.url) && directText.test(l.text)) direct.add('its own site');
    if (ownPage(l.url) && bookText.test(l.text)) booking.add('its own site');
  }
  const telLinks = links.filter((l) => l.url.protocol === 'tel:').map((l) => phoneDigits(l.url.pathname)).filter((d) => d.length === 10);
  const textPhones = [...pageText.matchAll(/(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g)].map((m) => phoneDigits(m[0]));
  const times = pageText.match(TIME) || [];
  const host = base.hostname.toLowerCase().replace(/^www\./, '');

  return {
    url: base.toString(),
    https: base.protocol === 'https:',
    host,
    ownDomain: !NOT_OWN_DOMAIN.some((d) => onDomain(host, d)),
    title,
    description: meta('description'),
    h1,
    images: imgs.length,
    imagesWithAlt: withAlt,
    noindex: /\bnoindex\b|\bnone\b/.test(robots),
    viewport: /width\s*=\s*device-width/i.test(meta('viewport') || ''),
    ogImage: Boolean(meta('og:image')),
    ogTitle: Boolean(meta('og:title')),
    twitterCard: Boolean(meta('twitter:card')),
    schemaTypes: ld.types,
    businessSchema: ld.types.some((t) => P.schemaTypes.includes(t)),
    offer,
    hoursOnPage: DAY.test(pageText) && times.length >= 2,
    addressOnPage: Boolean(ld.street) || STREET.test(pageText),
    words: pageText ? pageText.split(' ').length : 0,
    telLinks: [...new Set(telLinks)],
    phones: [...new Set([...telLinks, ...textPhones, ...(ld.telephone ? [phoneDigits(ld.telephone)] : [])].filter((d) => d.length === 10))],
    action: { direct: [...direct], marketplaces: [...marketplaces], booking: [...booking] },
    social: [...social],
    servesCuisine: ld.cuisine,
    locality: ld.locality,
    dates: datesIn(pageText),
    lastModified: lastModifiedOf(o.lastModifiedHeader),
  };
}

/** @typedef {ReturnType<typeof readSiteSignals>} SiteSignals */

/** A Last-Modified header as an ISO date (YYYY-MM-DD), or null when absent or unreadable. @param {string | null | undefined} h */
export function lastModifiedOf(h) {
  const t = h ? Date.parse(String(h)) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

/** Whether any of `terms` appears in `s` as a whole word or phrase, ignoring case. @param {string | null | undefined} s @param {string[] | null | undefined} terms */
export function mentions(s, terms) {
  const hay = ` ${String(s || '').toLowerCase().replace(/[^a-z0-9']+/g, ' ')} `;
  return (terms || []).some((t) => { const w = String(t).toLowerCase().replace(/[^a-z0-9']+/g, ' ').trim(); return Boolean(w) && hay.includes(` ${w} `); });
}

/**
 * The words on a page that say what a business is, profile-free, for industry detection: its schema.org types, the
 * title and main headings; and its name and address when its schema.org data gives them. Pure. @param {string} html
 */
export function pageIdentity(html) {
  const ld = jsonLd(html);
  const body = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  const title = text((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body) || [])[1] || '').slice(0, 200);
  const h1 = [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => text(m[1])).filter(Boolean).slice(0, 3);
  return { schemaTypes: ld.types, cuisine: ld.cuisine, words: [title, ...h1].join(' · '), title, name: ld.name, street: ld.street, locality: ld.locality, region: ld.region };
}
