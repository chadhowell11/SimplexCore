// @ts-check
// What each platform's telemetry names mean (docs/TELEMETRY-DESIGN.md §4c), as data. The platform keeps the strict list
// its own /e checks against; this holds the words the console shows and which actions are outcomes. A well-formed name
// that isn't here is kept and shown as unlabelled, so a platform's release never loses counts because this file is behind.

/** Events a row may be. */
export const EVENTS = Object.freeze(['visit', 'page_view', 'item_view', 'action', 'item_ordered']);
export const SURFACES = Object.freeze(['site', 'admin']);
export const DEVICES = Object.freeze({ phone: 'Phone', tablet: 'Tablet', computer: 'Computer', unknown: 'Unknown device' });
export const SOURCES = Object.freeze({
  google: 'Google', other_search: 'Other search', facebook: 'Facebook', instagram: 'Instagram', email: 'Email', qr: 'QR code',
  powered_by: '"Powered by" link', other_site: 'Another website', direct: 'Direct', unknown: 'Unknown',
});
/** Where visits come from, grouped as the Results panel reads them (§9a). */
export const SEARCH_SOURCES = Object.freeze(['google', 'other_search']);
export const ACTIVE_SOURCES = Object.freeze(['facebook', 'instagram', 'email', 'qr']);
/** An outcome from a browser that isn't counted (Global Privacy Control, a bot check): in the total, never in the rate. */
export const UNCOUNTED = 'uncounted';
/** The platform's own public site, not a tenant. */
export const PLATFORM_TENANT = '_platform';
/** Where rows past a tenant's daily limit are added up. */
export const OTHER = '(other)';

/**
 * @typedef {{ outcomes: Record<string, string>, reported: Record<string, string>, taps: Record<string, string>,
 *   pages: Record<string, string>, items: string | null }} Site
 *   outcomes: count towards follow-through. reported: happen on the server too, but usually alongside an outcome.
 * @typedef {{ tenant: Site, platform: Site, adminPages: Record<string, string>, adminActions: Record<string, string> }} Names
 */

/** @type {Site} */
const NONE = Object.freeze({ outcomes: {}, reported: {}, taps: {}, pages: {}, items: null });

/** @type {Record<string, Names>} */
export const NAMES = Object.freeze({
  restful: {
    tenant: {
      outcomes: { order_placed: 'Orders', request_sent: 'Table requests' },
      // Joining the email list isn't counted by Restful yet, so it isn't listed: a name here is reported even at zero.
      reported: {},
      taps: { call_tap: 'Tapped to call', directions_tap: 'Tapped for directions' },
      // Restful lib/logic/visits.js, 2026-12-22. `extra` is any page a restaurant added itself.
      pages: { home: 'Home', menu: 'Menu', dish: 'A dish', visit: 'Visit us', specials: 'Specials', events: 'Events', event: 'An event', whats_on: "What's on", photos: 'Photos', picks: 'My picks', privacy: 'Privacy', extra: 'A page of their own' },
      items: 'Dishes',
    },
    platform: {
      outcomes: { demo_requested: 'Demo requests', support_requested: 'Support requests' },
      reported: {},
      taps: { call_tap: 'Tapped to call', showroom_open: 'Opened the showroom' },
      // restful.menu's own pages (Restful lib/telemetry.js, 2026-12-22); the walkthroughs under /how-it-works are one.
      pages: { home: 'Home', website: 'Your website', social: 'Social posts', ordering: 'Menu and ordering', 'call-ahead': 'Call-ahead', promotions: 'Promotions', how: 'How it works', support: 'Support', privacy: 'Privacy policy', terms: 'Terms' },
      items: null,
    },
    // Restful's own nav keys and labels (admin/js/nav.js, read 2026-12-22).
    adminPages: {
      index: 'Overview', orders: 'Orders', reservations: 'Coming in', redeem: 'Scan voucher', menus: 'Menus', specials: 'Specials', events: 'Events', hours: 'Hours',
      seating: 'Seating', promotions: 'Promotions', social: 'Social posts', ideas: 'Post ideas', reviews: 'Reviews', presence: 'Presence Score', guests: 'Guests',
      content: 'Home page', photos: 'Photos', settings: 'Settings', staff: 'Staff', plan: 'Your plan', guide: 'Guide',
    },
    adminActions: { menu_saved: 'Saved the menu', special_published: 'Published a special', post_approved: 'Approved a post' },
  },
  tatamiway: {
    tenant: { outcomes: { trial_requested: 'Trial requests', inquiry_sent: 'Inquiries' }, reported: {}, taps: { call_tap: 'Tapped to call', directions_tap: 'Tapped for directions' }, pages: {}, items: 'Programs' },
    platform: NONE, adminPages: {}, adminActions: {},
  },
  morphsight: {
    tenant: { outcomes: { inquiry_sent: 'Inquiries', order_placed: 'Orders' }, reported: {}, taps: {}, pages: {}, items: 'Animals' },
    platform: NONE, adminPages: {}, adminActions: {},
  },
});

/** @param {string} product @returns {Names} */
export function namesFor(product) {
  return Object.hasOwn(NAMES, product) ? NAMES[product] : { tenant: NONE, platform: NONE, adminPages: {}, adminActions: {} };
}
/** @param {string} product @param {string} tenant */
export function siteNames(product, tenant) {
  const n = namesFor(product);
  return tenant === PLATFORM_TENANT ? n.platform : n.tenant;
}
/** @param {Record<string, string>} map @param {string} key @returns {{ key: string, label: string, known: boolean }} */
export function labelled(map, key) {
  if (key === OTHER) return { key, label: 'Everything else', known: true };
  return Object.hasOwn(map, key) ? { key, label: map[key], known: true } : { key, label: `${key} (unlabelled)`, known: false };
}
