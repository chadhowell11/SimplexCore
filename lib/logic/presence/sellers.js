// @ts-check
// Who is selling (D24): the printed Presence one-pager and kickoff report carry the brand of the platform that is
// selling to the business, and say how that platform helps. PURE DATA plus two pure functions.
//
// A seller is a platform (its key is the product key in core.products) or SimplexIT itself, the neutral default. Each
// says which industries it sells to and, for each, the points it can honestly make:
// - `presence`: "How {name} can help" under a Presence Score, each point tied to the checks it answers;
// - `social`: "How {name} starts" under a Social score, the same way.
// Every point says only what the platform does today, read from its own code (Restful: rest-platform
// lib/logic/presenceStrategy.js and socialStrategy.js, word for word; TatamiWay: Tatami lib/features.js
// FEATURE_REGISTRY). A platform with no points for an industry gets none: the section is left out, never filled in.
// Changing a point here changes what a printed page promises; check the platform's code first.

/**
 * @typedef {{ key: string, checks: string[], title: string, body: string }} Point
 * @typedef {{
 *   key: string, name: string, domain: string | null,
 *   band: { bg: string, fg: string, rule: string }, paper: string, ink: string,
 *   logo: { src: string, kind: 'lockup' | 'mark', alt: string } | null,
 *   industries: string[],
 *   presence: Record<string, Point[]>, social: Record<string, Point[]>,
 * }} Seller
 */

/** Restful's "How Restful can help" (rest-platform lib/logic/presenceStrategy.js, D335), word for word. Restful's
 * `menu` and `direct_order` checks are this engine's `offer` and `key_action` (profiles.js). */
const RESTFUL_PRESENCE = [
  { key: 'storefront', checks: ['design', 'phone_quality', 'mobile', 'speed', 'hours_on_site', 'contact', 'sharing'],
    title: 'A website built to win the visit',
    body: 'A {{platform}} website is made from your own logo and colors, laid out for phones first, with your hours, address and a tap-to-call number up front and always current.' },
  { key: 'menu', checks: ['offer'],
    title: 'Your menu as a real web page',
    body: 'Your menu lives on its own page as text, with prices, so guests can read it on a phone and Google can read it too. Change a dish once and the website updates.' },
  { key: 'ordering', checks: ['key_action'],
    title: 'Order and book on your own site',
    body: 'Online ordering and table requests run on your own website, so the guest and the order stay yours.' },
  { key: 'found', checks: ['title', 'description', 'h1', 'schema', 'own_domain', 'indexable', 'alt_text', 'maps_rank'],
    title: 'Built for Google from the start',
    body: 'Every {{platform}} page carries the restaurant details Google reads (schema.org data) and is served securely, on your own domain when you have one.' },
  { key: 'fresh', checks: ['site_updated', 'coming_up', 'fresh_content'],
    title: 'Something new every week',
    body: 'Specials and events pages your team updates in a minute from the admin, so the site always shows what is on this week.' },
  { key: 'social', checks: ['recent_posts'],
    title: 'Posts that write themselves',
    body: 'Social posts are drafted for you each week from your menu, specials and events; you approve each one before it goes out.' },
  { key: 'google', checks: ['google_hours', 'google_website', 'phone_match'],
    title: 'Google that matches your restaurant',
    body: 'The hours and holiday hours you publish in {{platform}} go to your Google listing too, so the two never disagree.' },
];

/** Restful's "How Restful starts" (rest-platform lib/logic/socialStrategy.js, D341), word for word. Restful's
 * `shows_restaurant` check is this engine's `shows_business` (social.js). */
const RESTFUL_SOCIAL = [
  { key: 'rhythm', checks: ['per_week', 'longest_gap'],
    title: 'Posts every week, drafted for you',
    body: '{{platform}} drafts a few posts a week from your own specials, events and dishes. A manager approves each one before it goes, so the page never goes quiet.' },
  { key: 'people', checks: ['invites_variety', 'invites_share', 'engagement_rate', 'conversation'],
    title: 'Your team\'s moments become posts',
    body: 'Anyone at the restaurant can jot an idea from their phone (a staff birthday, new patio heaters, a local team night) with their own photo. {{platform}} turns each one a manager accepts into a drafted post.' },
  { key: 'timely', checks: ['invites_variety', 'invites_share'],
    title: 'Holidays and seasons, ready three weeks ahead',
    body: 'Pick the holidays you mark, and a post idea for each waits three weeks ahead for a manager to accept or change.' },
  { key: 'shows', checks: ['shows_business'],
    title: 'What\'s on this week, posted on its day',
    body: 'Specials and events you add are posted on their day or the day before, never after they start.' },
  { key: 'voice', checks: ['quality'],
    title: 'Posts in your own voice',
    body: '{{platform}} learns how your restaurant sounds from the changes your managers make before approving, and the next drafts follow it.' },
];

/** TatamiWay, from its FEATURE_REGISTRY (Tatami lib/features.js: siteContent, inquiries, gallery, social).
 * Nothing about schema.org, speed or Google hours: a TatamiWay site doesn't claim them. */
const TATAMIWAY_PRESENCE = [
  { key: 'site', checks: ['design', 'phone_quality', 'mobile', 'hours_on_site', 'contact', 'site_updated'],
    title: 'A website you keep current yourself',
    body: 'A {{platform}} website is made for your school and edited by you: its text, timetable and pictures, with a preview before you publish.' },
  { key: 'schedule', checks: ['offer'],
    title: 'Your class timetable on the website',
    body: 'The timetable is part of the website you edit, so families can read your classes on a phone and see the change as soon as you publish it.' },
  { key: 'trial', checks: ['key_action'],
    title: 'Trial requests on your own site',
    body: 'Trial, demo and after-school request forms on your website land in one inquiry inbox, so a family\'s first step is taken on your own site.' },
  { key: 'domain', checks: ['own_domain'],
    title: 'On your own domain',
    body: 'Your {{platform}} website runs on your own domain, so families and Google see your school\'s name, not a site builder\'s.' },
  { key: 'gallery', checks: ['fresh_content', 'coming_up'],
    title: 'A gallery of what\'s happening',
    body: 'A photo gallery you manage, with captions and events, shows on your website, so visitors see a school that is busy.' },
  { key: 'social', checks: ['recent_posts'],
    title: 'Posts drafted for you',
    body: 'Facebook posts are drafted from your own programs, trial offer and class schedule; you approve each one before it goes.' },
];

/** TatamiWay's social steps (Tatami lib/features.js: social). Only what it drafts today; nothing yet answers the mix's
 * invitations or engagement, so no step claims them. */
const TATAMIWAY_SOCIAL = [
  { key: 'rhythm', checks: ['per_week', 'longest_gap'],
    title: 'Posts drafted for you',
    body: '{{platform}} drafts Facebook posts from your own programs, trial offer, class schedule and gallery events. You approve each one before it goes.' },
  { key: 'shows', checks: ['shows_business'],
    title: 'Your classes and events, posted',
    body: 'Your schedule and events become posts, so followers see what is on at the school.' },
];

/** @type {Seller[]} */
const LIST = [
  { key: 'simplexit', name: 'SimplexIT', domain: null,
    band: { bg: '#0F1419', fg: '#F5F7FA', rule: '#3B82F6' }, paper: '#F5F7FA', ink: '#0F1419', logo: null,
    industries: [], presence: {}, social: {} },
  { key: 'restful', name: 'Restful', domain: 'restful.menu',
    // Restful's published colours (rest-platform lib/platform.js PLATFORM_BRAND, D141): ink, cream, coral.
    band: { bg: '#102123', fg: '#F5EEE7', rule: '#E98465' }, paper: '#F5EEE7', ink: '#102123',
    logo: { src: '/brand/restful-lockup-white.png', kind: 'lockup', alt: 'Restful' },
    industries: ['restaurant'], presence: { restaurant: RESTFUL_PRESENCE }, social: { restaurant: RESTFUL_SOCIAL } },
  { key: 'tatamiway', name: 'TatamiWay', domain: 'tatamiway.com',
    // The Tatami Way brand (Tatami docs/specs/tatamiway-site/PLAN.md §11): navy bands with ivory text and gold accents;
    // the mark on its ivory tile is the one made for a dark ground.
    band: { bg: '#0A2540', fg: '#F8F5EC', rule: '#C69A4D' }, paper: '#F8F5EC', ink: '#10151D',
    logo: { src: '/brand/tatamiway-mark-tile.png', kind: 'mark', alt: '' },
    industries: ['martial_arts'], presence: { martial_arts: TATAMIWAY_PRESENCE }, social: { martial_arts: TATAMIWAY_SOCIAL } },
];

const freeze = (/** @type {any} */ o) => { Object.values(o).forEach((v) => { if (v && typeof v === 'object') freeze(v); }); return Object.freeze(o); };
/** @type {Readonly<Record<string, Seller>>} */
export const SELLERS = freeze(Object.fromEntries(LIST.map((s) => [s.key, s])));
export const SELLER_KEYS = Object.freeze(LIST.map((s) => s.key));
export const DEFAULT_SELLER = 'simplexit';

/** @param {unknown} key */
export const sellerFor = (key) => (typeof key === 'string' && Object.hasOwn(SELLERS, key) ? SELLERS[key] : null);

/**
 * Which brand a business's report wears when the operator hasn't chosen: the platform it is linked to (the first
 * that sells to its industry, else the first link), else the platform that sells to its industry, else SimplexIT.
 * @param {{ profileKey: string, linkedProducts?: string[] }} o
 */
export function defaultSeller({ profileKey, linkedProducts = [] }) {
  const linked = linkedProducts.map(sellerFor).filter((s) => s !== null);
  const pick = linked.find((s) => s.industries.includes(profileKey)) || linked[0]
    || LIST.find((s) => s.industries.includes(profileKey)) || SELLERS[DEFAULT_SELLER];
  return pick.key;
}

/**
 * The points that answer a result's misses, biggest first: those whose checks lost the most points (a check that
 * couldn't be made or doesn't apply lost nothing), at most `limit`. Restful's strategyFor and socialStrategyFor, for any
 * seller and industry. None when the seller has no points for the industry.
 * @param {Seller} seller @param {'presence' | 'social'} kind @param {string} profileKey
 * @param {{ key: string, state: string, points: number, max: number }[]} checks @param {number} [limit]
 * @returns {{ key: string, title: string, body: string, checks: string[], lost: number }[]}
 */
export function pointsFor(seller, kind, profileKey, checks, limit = 4) {
  const points = (seller[kind] && seller[kind][profileKey]) || [];
  const lost = new Map(checks.filter((c) => c.state !== 'unknown' && c.state !== 'na').map((c) => [c.key, Math.max(0, c.max - c.points)]));
  return points
    .map((p) => ({ key: p.key, title: p.title, body: p.body.replaceAll('{{platform}}', seller.name), checks: p.checks.filter((k) => (lost.get(k) || 0) > 0), lost: p.checks.reduce((a, k) => a + (lost.get(k) || 0), 0) }))
    .filter((p) => p.lost > 0)
    .sort((a, b) => b.lost - a.lost || points.findIndex((x) => x.key === a.key) - points.findIndex((x) => x.key === b.key))
    .slice(0, limit);
}

/** What the console's brand picker and a report's head need (no points). @param {Seller} s */
export const sellerBrand = (s) => ({ key: s.key, name: s.name, domain: s.domain, band: s.band, paper: s.paper, ink: s.ink, logo: s.logo, industries: s.industries });
