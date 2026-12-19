// The parity corpus (D12): a seeded, deterministic set of restaurant home pages and Google/speed/search/design facts,
// in Restful's fact shape. scripts/presence-parity.mjs scores every case with Restful's own engine and writes what it
// got to test/fixtures/presence-parity.json; test/unit/presence-parity.test.js scores the same cases here and expects
// the same answer. The generator is shared so the fixture holds only results, not pages.
import { createHash } from 'node:crypto';

/** mulberry32: a small seeded PRNG, so the corpus is the same on every machine. @param {number} seed */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const NAMES = ['Blue Heron', "Carson's Table", 'Rest Easy', 'Lucky Noodle', 'Olive & Vine', 'Taqueria Sol', 'The Copper Pot', 'Sakura'];
const FOODS = [['pizza', 'pizzeria'], ['sushi'], ['thai'], ['mexican'], ['seafood'], ['bbq', 'barbecue'], null, ['coffee', 'cafe'], ['steakhouse', 'steak'], ['burgers', 'burger']];
const AREAS = [['Lincoln Park', 'Chicago'], ['Chicago'], ['Midtown', 'Atlanta'], ['Lafayette'], null];
const TYPES = ['pizza_restaurant', 'sushi_restaurant', 'thai_restaurant', 'restaurant', 'cafe', 'coffee_shop', 'bar', 'steak_house', 'fine_dining_restaurant',
  'family_restaurant', 'buffet_restaurant', 'mexican_restaurant', 'hamburger_restaurant', 'wine_bar', 'bakery', 'ice_cream_shop', 'brewery', 'meal_takeaway',
  'vegan_restaurant', 'korean_barbecue_restaurant', 'south_indian_restaurant', null];
const HOSTS = ['https://www.blueheron.com/', 'http://joes.wixsite.com/joes', 'https://carsonstable.com/home', 'https://order.toasttab.com/x', 'http://lucky-noodle.net/',
  'https://rest-easy.restful.menu/', 'https://www.facebook.com/sakura'];

/** @template T @param {() => number} R @param {T[]} list @returns {T} */
const pick = (R, list) => list[Math.floor(R() * list.length)];
const maybe = (R, p = 0.5) => R() < p;

/** One home page made of the parts the reader looks for, each present or not. @param {() => number} R */
export function page(R) {
  const name = pick(R, NAMES); const food = pick(R, FOODS); const area = pick(R, AREAS);
  const head = [];
  const body = [];
  if (maybe(R, 0.9)) head.push(`<title>${name}${maybe(R) && food ? ` | ${food[0]}` : ''}${maybe(R) && area ? ` in ${area[0]}` : ''}</title>`);
  if (maybe(R, 0.6)) head.push(`<meta name="description" content="${'Fresh food and good company. '.repeat(Math.floor(R() * 12))}">`);
  if (maybe(R, 0.8)) head.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  if (maybe(R, 0.15)) head.push(`<meta name="robots" content="${pick(R, ['noindex,follow', 'none', 'index,follow'])}">`);
  if (maybe(R, 0.5)) head.push('<meta property="og:image" content="/share.jpg">');
  if (maybe(R, 0.5)) {
    const t = pick(R, ['Restaurant', 'LocalBusiness', 'Organization', 'WebSite', 'CafeOrCoffeeShop', 'BarOrPub']);
    head.push(`<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":["${t}"],"telephone":"+1 312-555-0142",${maybe(R) ? '"servesCuisine":"Italian",' : ''}"address":{"streetAddress":"${maybe(R) ? '2100 N Halsted St' : ''}","addressLocality":"Chicago"}}]}</script>`);
  }
  if (maybe(R, 0.1)) head.push('<script type="application/ld+json">{broken</script>');
  if (maybe(R, 0.7)) body.push(maybe(R, 0.3) ? `<h1><img src="/logo.png" alt="${name}"></h1>` : `<h1>${maybe(R) && food ? `${food[0]} ` : ''}${name}${maybe(R) && area ? ` &amp; ${area[0]}` : ''}</h1>`);
  const imgs = Math.floor(R() * 6);
  for (let i = 0; i < imgs; i++) body.push(maybe(R, 0.6) ? `<img src="/p${i}.jpg" alt="dish ${i}">` : `<img src="/p${i}.jpg">`);
  const menu = pick(R, ['/menu', '/files/menu.pdf', '/menu.jpg', 'https://drive.google.com/file/d/x', null, '/about']);
  if (menu) body.push(`<a href="${menu}">${pick(R, ['Our menu', 'Menu', 'See what we serve', 'Food'])}</a>`);
  if (maybe(R, 0.2)) body.push('<p>Soup $8 Salad $9 Pasta $16 Steak $32 Cake $7</p>');
  const links = [
    ['https://order.toasttab.com/online/x', 'Order online'], ['https://www.doordash.com/store/x', 'DoorDash'], ['https://www.ubereats.com/x', 'Uber Eats'],
    ['https://resy.com/cities/x', 'Reserve'], ['https://www.opentable.com/r/x', 'Book'], ['https://www.yelp.com/reservations/x', 'Reserve on Yelp'],
    ['/order', 'Order now'], ['#', 'RESERVATIONS'], ['/reservations', 'Reservations'], ['/files/FULL%20MENU.pdf', 'Reservations'], ['https://other.com/order', 'Order online'],
    ['https://instagram.com/x', 'Instagram'], ['https://www.facebook.com/x', 'Facebook'], ['https://order.online/store/x', 'Order pickup'], ['https://x.com/x', 'X'],
    ['https://rest-easy.restful.menu/order', 'Start an order'], ['/', 'Book a table'],
  ];
  for (const [href, t] of links) if (maybe(R, 0.18)) body.push(`<a href="${href}">${t}</a>`);
  if (maybe(R, 0.5)) body.push(`<a href="tel:+1312555${String(Math.floor(R() * 10000)).padStart(4, '0')}">Call us</a>`);
  if (maybe(R, 0.5)) body.push(`<p>Call (312) 555-${pick(R, ['0142', '0199', '7777'])}</p>`);
  if (maybe(R, 0.5)) body.push(`<p>${pick(R, ['Mon–Thu 11am – 10pm · Fri–Sat 11am – 11pm', 'Open daily 11:00 to 22:00', 'Tuesday 5pm', 'Hours vary'])}</p>`);
  if (maybe(R, 0.5)) body.push(`<p>${pick(R, ['2100 N Halsted St, Chicago', '15 Main Street', 'Downtown', '400 W Broadway'])}</p>`);
  if (maybe(R, 0.6)) body.push(`<p>${pick(R, ['Live jazz Friday, Dec 19', 'Trivia on 12/22/2026', 'Brunch March 3rd, 2026', 'Since Jan 5, 2019', 'Party on Feb 14', 'Opening Jan 9', 'Special on 1/3/27'])}</p>`);
  if (maybe(R, 0.1)) body.push('<script>var x = "<h1>not a heading</h1><a href=\\"/menu\\">Menu</a>";</script><!-- <a href="/menu">Menu</a> -->');
  return {
    html: `<!doctype html><html><head>${head.join('\n')}</head><body>${body.join('\n')}</body></html>`,
    url: pick(R, HOSTS),
    headers: { robotsHeader: maybe(R, 0.05) ? 'noindex' : null, lastModifiedHeader: maybe(R, 0.6) ? new Date(Date.UTC(2026, Math.floor(R() * 12), 1 + Math.floor(R() * 28))).toUTCString() : null },
    food, area,
  };
}

/** One set of facts beside the page, in Restful's shape (without website.signals: each engine reads the page itself). @param {() => number} R */
export function facts(R, pg) {
  const state = (/** @type {string[]} */ others, p = 0.75) => (maybe(R, p) ? 'read' : pick(R, others));
  const g = state(['not_configured', 'off', 'none', 'not_found', 'unreachable']);
  const place = g === 'read' ? {
    id: 'ChIJ' + Math.floor(R() * 1e9), name: 'x', address: null,
    rating: maybe(R, 0.9) ? Math.round((3 + R() * 2) * 10) / 10 : null, reviews: pick(R, [0, 3, 12, 40, 80, 150, 500]),
    website: pick(R, [null, 'https://www.blueheron.com/', 'https://www.doordash.com/store/x', 'https://facebook.com/x', 'not a url', 'https://order.toasttab.com/x']),
    phone: pick(R, [null, '(312) 555-0142', '(312) 555-0199']), hours: maybe(R, 0.8), photos: pick(R, [0, 1, 3, 7, 10]),
    serviceOptions: pick(R, [null, true, false]), newestReviewDays: pick(R, [null, 0, 12, 59, 61, 400]),
  } : null;
  const w = pick(R, ['read', 'read', 'read', 'read', 'absent', 'none', 'unreachable']);
  const sp = state(['not_configured', 'off', 'none', 'unreachable']);
  const se = state(['not_configured', 'off', 'none', 'unreachable']);
  const de = state(['not_configured', 'off', 'budget', 'none', 'unreachable', 'refused', 'bad']);
  const keys = ['looks_current', 'hero', 'first_action', 'menu_easy', 'readable', 'phone_layout', 'uncluttered', 'brand'];
  let items = keys.map((k) => ({ key: k, rating: pick(R, ['good', 'fair', 'poor']), reason: `about ${k}` }));
  if (maybe(R, 0.1)) items = items.slice(1);
  if (maybe(R, 0.05)) items[0] = { ...items[0], rating: 'great' };
  const nq = Math.floor(R() * 6);
  const queries = Array.from({ length: nq }, (_, i) => ({ q: `q${i}`, rank: pick(R, [null, 1, 2, 3, 4, 9]) }));
  const rf = maybe(R, 0.3) ? { state: 'read', postsLast14: pick(R, [null, 0, 1, 3, 4, 9]), freshContent: pick(R, [null, true, false]), replies: pick(R, [null, { answered: 0, total: 0 }, { answered: 3, total: 10 }, { answered: 6, total: 10 }, { answered: 10, total: 10 }]) } : null;
  return {
    checkedOn: maybe(R, 0.95) ? `2026-${String(1 + Math.floor(R() * 12)).padStart(2, '0')}-${String(1 + Math.floor(R() * 28)).padStart(2, '0')}` : null,
    terms: { cuisine: pg.food, area: pg.area },
    website: w === 'read' ? { state: 'read', why: null, url: pg.url } : w === 'absent' ? { state: 'absent', why: pick(R, [null, 'The Google listing has no website.']) } : { state: w, why: w === 'unreachable' ? 'it took too long' : null },
    google: place ? { state: 'read', why: null, place } : { state: g, why: g === 'unreachable' ? 'Google answered 500' : null },
    speed: sp === 'read' ? { state: 'read', why: null, mobile: pick(R, [null, 12, 35, 55, 72, 95]), accessibility: pick(R, [null, 60, 80, 95]), cls: pick(R, [null, 0.05, 0.2, 0.4]) } : { state: sp, why: null },
    search: se === 'read' ? { state: 'read', why: null, queries, ahead: [{ id: 'a', name: 'A' }] } : { state: se, why: null },
    design: de === 'read' ? { state: 'read', why: null, items, summary: maybe(R) ? 'A clean, current page.' : null } : { state: de, why: null },
    restful: rf,
  };
}

/** The corpus: `n` cases from `seed`. Each case: { page, facts }. @param {number} seed @param {number} n */
export function corpus(seed = 20261219, n = 1500) {
  const R = rng(seed);
  return Array.from({ length: n }, () => { const pg = page(R); return { page: pg, facts: facts(R, pg) }; });
}

/** Google types and inputs for the search-words parity. @param {number} seed */
export function searchCases(seed = 7) {
  const R = rng(seed);
  const out = [];
  for (let i = 0; i < 300; i++) {
    const t1 = pick(R, TYPES); const t2 = pick(R, TYPES);
    const ar = pick(R, [['Lincoln Park', 'Chicago'], [null, 'Lafayette'], ['Midtown', 'Midtown'], [null, null], ['Soho', null]]);
    out.push({ primaryType: t1, types: [t2, 'restaurant', 'food'].filter(Boolean), area: ar[0], city: ar[1] });
  }
  return out;
}

/** A short hash of a value, so the fixture fails loudly if the generator changes under it. @param {unknown} v */
export const hashOf = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);

/** Restful facts → SimplexCore facts (same information, generic names). @param {any} f @param {any} signals */
export function toCoreFacts(f, signals) {
  const design = f.design && Array.isArray(f.design.items)
    ? { ...f.design, items: f.design.items.map((/** @type {any} */ it) => (it && it.key === 'menu_easy' ? { ...it, key: 'offer_easy' } : it)) } : f.design;
  const { restful, terms, ...rest } = f;
  return { ...rest, terms: { what: terms.cuisine, area: terms.area }, website: f.website && f.website.state === 'read' ? { ...f.website, signals } : f.website, design, platform: restful };
}

/** Check keys that were renamed when the engine left restaurants behind. */
export const KEY_MAP = Object.freeze({ menu: 'offer', direct_order: 'key_action' });

/* ---------------- the Social score's corpus (D13) ---------------- */

const CATS = ['food_photo', 'special_offer', 'event', 'hours_news', 'question_poll', 'behind_scenes', 'guests', 'local_community', 'contest', 'video', 'timely_fun'];
const WORDS = ['Fresh pizza tonight!', 'Who is coming to trivia on Thursday? Tell us below', 'Meet Ana, our new pastry chef', 'Closed Monday for the holiday',
  'Happy Friday 🍕', 'Thanks to everyone who came out for the 5K', 'Win a $50 gift card: share this post', '', 'Our team prepping the brisket at 5am',
  'Live music Saturday from 7 to 10. Book a table at the link.'];

/**
 * One Social case in Restful's shape: posts (newest first, numbered), a follower count, today, and the AI's state and
 * answer, including answers that skip a post or a rating so the "couldn't read" path is covered. @param {() => number} R
 */
export function socialCase(R) {
  const today = `2026-12-${String(1 + Math.floor(R() * 28)).padStart(2, '0')}`;
  const n = pick(R, [0, 1, 3, 8, 13, 26, 40, 70]);
  const hasCounts = maybe(R, 0.8); const hasComments = maybe(R, 0.7);
  const posts = [];
  for (let k = 0; k < n; k++) {
    const age = Math.floor(R() * 89);
    const d = new Date(Date.parse(`${today}T00:00:00Z`) - age * 86_400_000).toISOString().slice(0, 10);
    posts.push({ i: 0, day: d, text: pick(R, WORDS), kind: pick(R, ['photo', 'video', 'link', 'text', null]), link: maybe(R) ? `https://www.facebook.com/p/${k}` : null,
      reactions: hasCounts ? Math.floor(R() * 60) : null, comments: hasComments ? Math.floor(R() * 8) : null, shares: hasCounts ? Math.floor(R() * 5) : null, reach: null });
  }
  posts.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  posts.forEach((p, k) => { p.i = k + 1; });
  const followers = pick(R, [null, 0, 150, 1240, 9800]);
  const state = pick(R, ['read', 'read', 'read', 'off', 'budget', 'not_configured', 'bad']);
  let ai = { state, why: null };
  if (state === 'read') {
    const sorted = posts.slice(0, 60);
    const sample = sorted.filter((p) => p.text && p.text.length >= 10).slice(0, 20).map((p) => p.i);
    const skip = maybe(R, 0.08);
    const answers = sorted.filter((_, k) => !(skip && k === 0)).map((p) => ({ i: p.i, category: pick(R, CATS), reason: 'Seen in the post.',
      ...(sample.includes(p.i) ? { ratings: { hook: pick(R, ['good', 'fair', 'poor']), next_step: pick(R, ['good', 'fair', 'poor']), readable: pick(R, ['good', 'fair', 'poor']), voice: pick(R, ['good', 'fair', 'poor']) } } : {}) }));
    ai = { state, why: null, data: { posts: answers, summary: maybe(R) ? 'Mostly food photos, few questions.' : undefined } };
  }
  return { posts, followers, today, ai };
}

/** The seeded Social corpus. @param {number} [seed] @param {number} [n] */
export function socialCorpus(seed = 1213, n = 600) {
  const R = rng(seed);
  return Array.from({ length: n }, () => socialCase(R));
}
/** Restful's social check keys, as SimplexCore names them. */
export const SOCIAL_KEY_MAP = Object.freeze({ shows_restaurant: 'shows_business' });
