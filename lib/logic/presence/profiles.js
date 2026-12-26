// @ts-check
// Industry profiles for the Presence Score (D11). A profile is DATA: the words a business's customers search with, what
// its storefront offers (a menu, a class schedule, a list of services), the one action that wins the customer (order or
// book, start a trial, book or get a quote), the tools that do that action on the business's own account and the
// marketplaces that take a commission, what the AI design grade asks, and how the 100 points are weighed. The engine
// (score.js, site.js) has no industry in it; every word a customer reads comes from here.
//
// `restaurant` is Restful's rubric (rest-platform lib/logic/presenceScore.js, rubric 3, D335/D343) word for word and
// point for point, so a restaurant scores the same here as on Restful (scripts/presence-parity.mjs proves it).
// `general` is for an industry with no profile yet, and says so. A profile change bumps its `version`; a scan keeps the
// rubric version and the profile key and version it was scored with, and scans are compared only when all three match.

/**
 * @typedef {{ max: number, label: string, why: string, fix: string }} CheckWords
 * @typedef {{ key: string, label: string, ask: string }} DesignItem
 * @typedef {string | { q: string, if: 'cityDiffers' | 'second' | 'known' }} SearchTemplate
 * @typedef {{
 *   key: string, version: number, label: string, noun: string, nounPlural: string, people: string,
 *   detect: { primaryTypes: string[], typePattern: string | null, notTypes: string[], schemaTypes: string[], nameWords: string[] },
 *   pillars: Record<'found' | 'trusted' | 'chosen' | 'active', { max: number, question: string }>,
 *   checks: Record<string, CheckWords>,
 *   design: DesignItem[], designRole: string,
 *   terms: { nounTypes: Record<string, string[]>, typeSuffix: string | null, notSuffixes: string[], nameWords: string[], fromDisplayName: boolean, fallback: string | null, nounSuffix: string },
 *   searches: SearchTemplate[],
 *   site: {
 *     offerName: string, offerLink: string, offerPath: string, pricesForOffer: number,
 *     direct: Record<string, string>, marketplaces: Record<string, string>, booking: Record<string, string>,
 *     directText: string, bookText: string, schemaTypes: string[],
 *   },
 *   words: { directLabel: string, bookLabel: string, noAction: string, marketplaceOnly: string, noOffer: string, offerPage: string, offerPdf: string, offerImage: string, noSite: string, notOwnSite: string, partialAction: number },
 *   social: SocialWords,
 *   general?: boolean,
 * }} Profile
 * @typedef {{
 *   categories: { key: string, group: 'shows' | 'invites', label: string, ask: string }[],
 *   quality: { key: string, label: string, ask: string }[],
 *   checks: Record<string, { label: string, why: string, fix: string }>,
 *   showsWhat: string, showsNone: string, reader: string,
 * }} SocialWords
 */

/** Hosts a website can sit on without being the business's own domain (a builder's subdomain or someone else's page). */
export const NOT_OWN_DOMAIN = Object.freeze(['wixsite.com', 'square.site', 'business.site', 'godaddysites.com', 'weebly.com', 'wordpress.com',
  'webflow.io', 'carrd.co', 'blogspot.com', 'sites.google.com', 'facebook.com', 'instagram.com', 'linktr.ee', 'toasttab.com', 'yelp.com',
  'doordash.com', 'ubereats.com', 'grubhub.com', 'myshopify.com', 'netlify.app', 'vercel.app', 'github.io']);
/** Social profiles worth linking from the site (every industry). */
export const SOCIAL = Object.freeze({ 'facebook.com': 'Facebook', 'instagram.com': 'Instagram', 'tiktok.com': 'TikTok', 'x.com': 'X', 'twitter.com': 'X', 'youtube.com': 'YouTube' });
/** A Google listing that links to one of these (or to a profile's marketplace) is not linking to a site of the business's own. */
export const ELSEWHERE = Object.freeze(['facebook.com', 'instagram.com', 'linktr.ee', 'yelp.com']);

/** The checks every profile words in its own way, with what the AI design grade looks at. Shared where nothing is industry-specific. */
const SHARED = Object.freeze({
  description: { max: 1, label: 'Search description', why: 'The description is the line under your name in Google\'s results.' },
  schema: { max: 1 },
  own_domain: { max: 2, label: 'Your own web address, secure', why: 'Your own domain on https is trusted by browsers and by Google.' },
  indexable: { max: 1, label: 'Open to search engines', why: 'A page marked "noindex" never appears on Google.', fix: 'Remove the noindex tag.' },
  alt_text: { max: 2, label: 'Pictures described for Google', why: 'Google can\'t see pictures; it reads their descriptions (alt text).', fix: 'Describe each picture in a few words.' },
  google_hours: { max: 2, label: 'Hours on Google', why: 'Google shows "open now"; without hours you drop out of those searches.', fix: 'Add your hours to your Google profile, and holiday hours ahead of time.' },
  google_photos: { max: 2, label: 'Photos on Google', why: 'Listings with photos get far more clicks and direction requests.' },
  phone_match: { max: 1, label: 'Same phone number on Google and your site', why: 'Matching details are how Google confirms it has the right business.', fix: 'Use one phone number everywhere.' },
  speed: { max: 4, label: 'Fast on a phone', why: 'People leave a page that takes more than a few seconds to appear.', fix: 'Smaller pictures and fewer add-ons; a modern site builder does this for you.' },
  phone_quality: { max: 4, label: 'Easy to use on a phone', why: 'Small tap targets, low contrast and pages that jump as they load make people give up.', fix: 'Bigger buttons, readable contrast, and pictures with fixed sizes so nothing jumps.' },
  mobile: { max: 2, label: 'Made for phones', fix: 'Use a layout that fits a phone screen.' },
  review_replies: { max: 3, label: 'Reviews answered', fix: 'Answer every review within a few days.' },
});

/* ------------------------------------------------------------------ restaurant ------------------------------------------------------------------ */

/** Restful's rubric 3, word for word (rest-platform lib/logic/presenceScore.js PRESENCE_CHECKS). */
const RESTAURANT = {
  key: 'restaurant', version: 1, label: 'Restaurant', noun: 'restaurant', nounPlural: 'restaurants', people: 'guests',
  detect: {
    primaryTypes: ['restaurant', 'cafe', 'coffee_shop', 'bar', 'pub', 'wine_bar', 'bakery', 'ice_cream_shop', 'dessert_shop', 'sandwich_shop', 'bagel_shop',
      'donut_shop', 'brewery', 'winery', 'meal_takeaway', 'meal_delivery', 'food_court', 'bar_and_grill', 'diner', 'deli', 'juice_shop', 'tea_house', 'cafeteria', 'bistro'],
    typePattern: '_restaurant$', notTypes: [],
    schemaTypes: ['Restaurant', 'FoodEstablishment', 'CafeOrCoffeeShop', 'BarOrPub', 'Bakery', 'FastFoodRestaurant', 'IceCreamShop', 'Winery', 'Brewery', 'Distillery'],
    nameWords: ['restaurant', 'grill', 'kitchen', 'bistro', 'cafe', 'pizzeria', 'pizza', 'tavern', 'diner', 'eatery', 'taqueria', 'trattoria', 'brasserie', 'bbq', 'sushi', 'ramen'],
  },
  pillars: {
    found: { max: 22, question: 'Can guests find you on Google?' },
    trusted: { max: 18, question: 'Do they believe what they see?' },
    chosen: { max: 38, question: 'Does your website make them want to come?' },
    active: { max: 22, question: 'Do you look open and alive?' },
  },
  checks: {
    maps_rank: { max: 12, label: 'In Google\'s top 3 for local searches', why: 'Most guests pick from one of the first three places Google lists when they search for food nearby.', fix: 'More recent reviews, a complete Google profile and a website that names your food and neighborhood all move you up.' },
    title: { max: 2, label: 'Page title names your food and area', why: 'Google reads the page title first to learn what you serve and where.', fix: 'Title the home page like "Blue Heron · Wood-fired pizza in Lincoln Park".' },
    description: { ...SHARED.description, fix: 'Add a meta description of one or two sentences: what you serve, where, and why come.' },
    h1: { max: 1, label: 'Main heading names your food or area', why: 'The main heading (H1) carries more weight than ordinary text.', fix: 'Give the home page one main heading that says what you serve and where.' },
    schema: { max: 1, label: 'Restaurant details Google can read', why: 'schema.org data tells Google your hours, address and menu without guessing.', fix: 'Add Restaurant schema.org data (a modern site builder does this for you).' },
    own_domain: { ...SHARED.own_domain, fix: 'Use your own domain (yourname.com) with https, not a page on someone else\'s site.' },
    indexable: SHARED.indexable,
    alt_text: SHARED.alt_text,
    rating: { max: 5, label: 'Google rating', why: 'Guests filter by stars; 4.5 and up wins the click.', fix: 'Ask happy guests for a review and answer the unhappy ones.' },
    review_count: { max: 5, label: 'Number of Google reviews', why: 'More reviews make the rating believable and lift you in Maps.', fix: 'Make asking for a review part of every visit: a card, a QR code, a follow-up email.' },
    google_hours: SHARED.google_hours,
    google_website: { max: 2, label: 'Google links to your own website', why: 'A link to a delivery app or social page sends guests (and their orders) elsewhere.', fix: 'Set your Google profile\'s website to your own site.' },
    google_photos: { ...SHARED.google_photos, fix: 'Add at least ten recent photos: dishes, the room, the outside.' },
    service_options: { max: 1, label: 'Dine-in, takeout and delivery on Google', why: 'Guests search for "takeout near me"; Google needs to know you offer it.', fix: 'Fill in dine-in, takeout and delivery on your Google profile.' },
    phone_match: SHARED.phone_match,
    offer: { max: 8, label: 'Menu as a web page', why: 'The menu is what guests come for. A PDF or a photo of it is slow on a phone and invisible to Google.', fix: 'Put the menu on a page of its own, as text, with prices.' },
    key_action: { max: 6, label: 'Order or book directly', why: 'A button that really books a table or takes an order keeps the guest, and the margin, yours.', fix: 'Add online ordering or reservations on your own account, and a button for it at the top of the page.' },
    design: { max: 8, label: 'Design and first impression', why: 'Guests judge a restaurant by its website in seconds; a dated or cluttered page reads as a tired room.', fix: 'A modern, photo-led layout with the menu and a booking button up front.' },
    speed: { ...SHARED.speed, why: 'Guests leave a page that takes more than a few seconds to appear.' },
    phone_quality: { ...SHARED.phone_quality, why: 'Small tap targets, low contrast and pages that jump as they load make guests give up.' },
    mobile: { ...SHARED.mobile, why: 'Most restaurant searches happen on a phone.' },
    hours_on_site: { max: 2, label: 'Hours on the home page', why: '"Are they open?" is the first question a guest asks.', fix: 'Show this week\'s hours on the home page, as text.' },
    contact: { max: 2, label: 'Address and tap to call', why: 'Guests need to know where to go, and on a phone a number you can tap is one step.', fix: 'Show your street address and make your phone number a tap-to-call link.' },
    sharing: { max: 2, label: 'Share picture and social links', why: 'A shared link shows a picture only if the page names one, and guests check your social pages for this week.', fix: 'Set a share image and link your Instagram and Facebook.' },
    recent_review: { max: 5, label: 'A Google review in the last 60 days', why: 'Recent reviews tell guests (and Google) you\'re busy now, not years ago.', fix: 'Ask for reviews every week, not once.' },
    site_updated: { max: 5, label: 'Website updated recently', why: 'A site that hasn\'t changed in months shows last season\'s menu and events, and looks closed.', fix: 'Change something every few weeks: this week\'s specials, an event, the season\'s menu.' },
    coming_up: { max: 4, label: 'Something coming up on the home page', why: 'A dated special or event gives guests a reason to come this week.', fix: 'Show this week\'s specials or your next event, with its day.' },
    review_replies: { ...SHARED.review_replies, why: 'Guests read the answers; an answered complaint wins back more than it loses.' },
    recent_posts: { max: 3, label: 'Posted in the last two weeks', why: 'A page that last posted months ago looks closed.', fix: 'Post at least twice a week: a dish, a special, an event.' },
    fresh_content: { max: 2, label: 'Specials or events kept fresh', why: 'Something new this week gives guests a reason to come back.', fix: 'Add a special or an event every week.' },
  },
  designRole: 'restaurant home pages',
  design: [
    { key: 'looks_current', label: 'Looks current', ask: 'Does the site look designed in the last few years, not like a dated template?' },
    { key: 'hero', label: 'A strong first picture', ask: 'Is there an appealing, sharp photo of the food, drinks or room at the top of the page?' },
    { key: 'first_action', label: 'The next step is obvious', ask: 'Can a guest see how to book, order, call or open the menu without scrolling?' },
    { key: 'offer_easy', label: 'Menu easy to reach', ask: 'Is the menu one obvious tap away and readable on a phone (not a tiny PDF)?' },
    { key: 'readable', label: 'Easy to read', ask: 'Is the text large enough, with good contrast against its background?' },
    { key: 'phone_layout', label: 'Built for phones', ask: 'On the phone screenshot, does everything fit, with buttons big enough to tap?' },
    { key: 'uncluttered', label: 'Clean and focused', ask: 'Is the page focused, without clutter, pop-ups or walls of text?' },
    { key: 'brand', label: 'Feels like this restaurant', ask: 'Do the photos, colors and words give a clear sense of this place and its food?' },
  ],
  terms: {
    nounTypes: { pizza_restaurant: ['pizza', 'pizzeria'], sushi_restaurant: ['sushi'], ramen_restaurant: ['ramen'], steak_house: ['steakhouse', 'steak'],
      seafood_restaurant: ['seafood'], barbecue_restaurant: ['bbq', 'barbecue'], hamburger_restaurant: ['burgers', 'burger'], breakfast_restaurant: ['breakfast'],
      brunch_restaurant: ['brunch'], cafe: ['cafe', 'coffee'], coffee_shop: ['coffee', 'cafe'], bakery: ['bakery'], bar: ['bar'], pub: ['pub'], wine_bar: ['wine bar'],
      ice_cream_shop: ['ice cream'], dessert_shop: ['dessert'], sandwich_shop: ['sandwiches', 'sandwich'], bagel_shop: ['bagels'], donut_shop: ['donuts'],
      vegan_restaurant: ['vegan'], vegetarian_restaurant: ['vegetarian'], fast_food_restaurant: ['fast food'], brewery: ['brewery'], winery: ['winery'] },
    typeSuffix: '_restaurant', notSuffixes: ['fine_dining', 'family', 'buffet'], nameWords: [], fromDisplayName: false, fallback: null, nounSuffix: ' restaurant',
  },
  // Restful's localSearches (D343): {what} is the food's word as a noun ("pizza", "thai restaurant") or "restaurant".
  searches: ['best {what} in {near}', '{what} near {near}', { if: 'cityDiffers', q: 'best {what} in {city}' }, { if: 'second', q: '{second} in {near}' },
    { if: 'known', q: 'best restaurant in {near}' }, 'dinner in {near}', 'places to eat in {near}', 'date night restaurant in {near}', 'family restaurant in {near}'],
  site: {
    offerName: 'menu', offerLink: '\\bmenus?\\b', offerPath: '\\/menus?\\b', pricesForOffer: 5,
    marketplaces: { 'doordash.com': 'DoorDash', 'ubereats.com': 'Uber Eats', 'grubhub.com': 'Grubhub', 'postmates.com': 'Postmates',
      'seamless.com': 'Seamless', 'trycaviar.com': 'Caviar', 'slicelife.com': 'Slice', 'beyondmenu.com': 'BeyondMenu' },
    direct: { 'toasttab.com': 'Toast', 'chownow.com': 'ChowNow', 'square.site': 'Square', 'squareup.com': 'Square',
      'clover.com': 'Clover', 'order.online': 'DoorDash storefront', 'menufy.com': 'Menufy', 'olo.com': 'Olo', 'spoton.com': 'SpotOn',
      'lunchbox.io': 'Lunchbox', 'bentobox.com': 'BentoBox', 'popmenu.com': 'Popmenu', 'owner.com': 'Owner', 'gloriafood.com': 'GloriaFood',
      'fbgcdn.com': 'GloriaFood', 'restful.menu': 'Restful' },
    booking: { 'opentable.com': 'OpenTable', 'resy.com': 'Resy', 'exploretock.com': 'Tock', 'sevenrooms.com': 'SevenRooms',
      'yelp.com/reservations': 'Yelp', 'tablein.com': 'Tablein', 'eat.app': 'Eat App' },
    directText: '\\border(ing)?\\s+(online|now|pickup|ahead|delivery|takeout|to go)\\b|\\bstart (an |your )?order\\b',
    bookText: '\\b(reserv(e|ation)s?|book a table)\\b',
    schemaTypes: ['Restaurant', 'FoodEstablishment', 'CafeOrCoffeeShop', 'BarOrPub', 'Bakery', 'FastFoodRestaurant', 'IceCreamShop', 'Winery', 'Brewery', 'Distillery', 'LocalBusiness'],
  },
  words: {
    directLabel: 'Ordering', bookLabel: 'Booking', noAction: 'No working way to order or book from the home page.',
    marketplaceOnly: 'Only delivery apps ({list}), which take a commission on every order.', partialAction: 2,
    noOffer: 'No menu link on the home page.', offerPage: 'The menu is a web page.', offerPdf: 'The menu is a PDF.', offerImage: 'The menu is a picture.',
    noSite: 'The restaurant has no website of its own.', notOwnSite: 'not the restaurant\'s own site',
  },
};

/* ------------------------------------------------------------------ martial arts ------------------------------------------------------------------ */

const MARTIAL_ARTS = {
  key: 'martial_arts', version: 2, label: 'Martial arts school', noun: 'school', nounPlural: 'schools', people: 'families',
  detect: {
    // Google's type names for these change; the name and the site's own words decide when Google says only "gym" (verify).
    primaryTypes: ['martial_arts_school', 'martial_arts_studio', 'dojo'], typePattern: null, notTypes: [],
    schemaTypes: ['SportsActivityLocation', 'ExerciseGym', 'SportsClub'],
    nameWords: ['karate', 'jiu jitsu', 'jiu-jitsu', 'jujitsu', 'bjj', 'taekwondo', 'tae kwon do', 'judo', 'kung fu', 'aikido', 'mma', 'kickboxing',
      'krav maga', 'muay thai', 'martial arts', 'dojo', 'kenpo', 'kendo', 'hapkido', 'wing chun'],
  },
  pillars: {
    found: { max: 22, question: 'Can families find you on Google?' },
    trusted: { max: 20, question: 'Do they believe what they see?' },
    chosen: { max: 38, question: 'Does your website make them want to try a class?' },
    active: { max: 20, question: 'Do you look busy and welcoming?' },
  },
  checks: {
    maps_rank: { max: 12, label: 'In Google\'s top 3 for local searches', why: 'Most parents and adults pick from the first three schools Google lists near them.', fix: 'More recent reviews, a complete Google profile and a website that names your art and your town all move you up.' },
    title: { max: 2, label: 'Page title names your art and area', why: 'Google reads the page title first to learn what you teach and where.', fix: 'Title the home page like "Riverside Karate · Kids and adult karate in Springfield".' },
    description: { ...SHARED.description, fix: 'Add a meta description of one or two sentences: what you teach, for whom, where, and how to start.' },
    h1: { max: 1, label: 'Main heading names your art or area', why: 'The main heading (H1) carries more weight than ordinary text.', fix: 'Give the home page one main heading that says what you teach and where.' },
    schema: { max: 1, label: 'School details Google can read', why: 'schema.org data tells Google your hours, address and classes without guessing.', fix: 'Add SportsActivityLocation or LocalBusiness schema.org data (a modern site builder does this for you).' },
    own_domain: { ...SHARED.own_domain, fix: 'Use your own domain (yourschool.com) with https, not a page on someone else\'s site.' },
    indexable: SHARED.indexable,
    alt_text: SHARED.alt_text,
    rating: { max: 6, label: 'Google rating', why: 'Parents read the stars before they call; 4.7 and up is what good schools show.', fix: 'Ask families at belt tests and milestones for a review, and answer every one.' },
    review_count: { max: 6, label: 'Number of Google reviews', why: 'More reviews make the rating believable and lift you in Maps.', fix: 'Make asking for a review part of every belt test and every trial that signs up.' },
    google_hours: { ...SHARED.google_hours, label: 'Class hours on Google' },
    google_website: { max: 3, label: 'Google links to your own website', why: 'A link to a social page or a booking marketplace sends families elsewhere.', fix: 'Set your Google profile\'s website to your own site.' },
    google_photos: { ...SHARED.google_photos, fix: 'Add at least ten recent photos: classes, students, the mat, the outside.' },
    service_options: { max: 0, label: 'Services on Google', why: 'Not part of this profile.', fix: '' },
    phone_match: SHARED.phone_match,
    offer: { max: 7, label: 'Class schedule as a web page', why: 'The schedule is the first thing a family looks for. A PDF or a photo of it is slow on a phone and invisible to Google.', fix: 'Put the class schedule and programs on a page of their own, as text.' },
    key_action: { max: 7, label: 'Book a trial class or sign up online', why: 'A button that really books a trial class turns a visitor into a student while they are still interested.', fix: 'Add online trial booking or sign-up on your own account, and a button for it at the top of the page.' },
    design: { max: 8, label: 'Design and first impression', why: 'Families judge a school by its website in seconds; a dated or cluttered page reads as a tired school.', fix: 'A modern, photo-led layout with real classes, the schedule and a trial button up front.' },
    speed: SHARED.speed,
    phone_quality: SHARED.phone_quality,
    mobile: { ...SHARED.mobile, why: 'Most parents search on a phone.' },
    hours_on_site: { max: 2, label: 'Class times on the home page', why: '"When are classes?" is the first question a family asks.', fix: 'Show this week\'s class times on the home page, as text, or link the schedule from the top.' },
    contact: { max: 2, label: 'Address and tap to call', why: 'Families need to know where to go, and on a phone a number you can tap is one step.', fix: 'Show your street address and make your phone number a tap-to-call link.' },
    sharing: { max: 2, label: 'Share picture and social links', why: 'A shared link shows a picture only if the page names one, and families check your social pages to see the school.', fix: 'Set a share image and link your Instagram and Facebook.' },
    recent_review: { max: 5, label: 'A Google review in the last 60 days', why: 'Recent reviews tell families (and Google) your school is busy now.', fix: 'Ask for reviews every month, not once.' },
    site_updated: { max: 4, label: 'Website updated recently', why: 'A site that hasn\'t changed in months shows last season\'s schedule and looks closed.', fix: 'Change something every few weeks: a belt test, an event, a new class.' },
    coming_up: { max: 3, label: 'Something coming up on the home page', why: 'A dated event, seminar or belt test shows a living school and gives a reason to come.', fix: 'Show your next event, seminar or new class, with its day.' },
    review_replies: { ...SHARED.review_replies, why: 'Families read the answers; a thoughtful reply shows how you treat students.' },
    recent_posts: { max: 3, label: 'Posted in the last two weeks', why: 'A page that last posted months ago looks closed.', fix: 'Post at least twice a week: a class, a student milestone, an event.' },
    fresh_content: { max: 2, label: 'Events and news kept fresh', why: 'Something new each week gives students and families a reason to stay involved.', fix: 'Add an event, a seminar or news every week.' },
  },
  designRole: 'martial arts school home pages',
  design: [
    { key: 'looks_current', label: 'Looks current', ask: 'Does the site look designed in the last few years, not like a dated template?' },
    { key: 'hero', label: 'A strong first picture', ask: 'Is there an appealing, sharp photo of a real class, students or the school at the top of the page?' },
    { key: 'first_action', label: 'The next step is obvious', ask: 'Can a visitor see how to book a trial class, sign up or call without scrolling?' },
    { key: 'offer_easy', label: 'Schedule easy to reach', ask: 'Are the programs and class schedule one obvious tap away and readable on a phone (not a tiny PDF)?' },
    { key: 'readable', label: 'Easy to read', ask: 'Is the text large enough, with good contrast against its background?' },
    { key: 'phone_layout', label: 'Built for phones', ask: 'On the phone screenshot, does everything fit, with buttons big enough to tap?' },
    { key: 'uncluttered', label: 'Clean and focused', ask: 'Is the page focused, without clutter, pop-ups or walls of text?' },
    { key: 'brand', label: 'Feels like this school', ask: 'Do the photos, colors and words give a clear sense of this school, its art and its people?' },
  ],
  terms: {
    nounTypes: {}, typeSuffix: null, notSuffixes: [], fromDisplayName: false, fallback: 'martial arts', nounSuffix: '',
    nameWords: ['brazilian jiu jitsu', 'jiu jitsu', 'karate', 'taekwondo', 'judo', 'kung fu', 'aikido', 'mma', 'kickboxing', 'krav maga', 'muay thai', 'kenpo', 'hapkido', 'wing chun', 'kendo'],
  },
  searches: ['best {what} in {near}', '{what} classes near {near}', 'kids {what} classes in {near}', { if: 'cityDiffers', q: 'best {what} in {city}' },
    'self defense classes in {near}', 'martial arts school in {near}', 'martial arts for adults in {near}'],
  site: {
    offerName: 'schedule', offerLink: '\\b(schedule|timetable|class(es)?|programs?)\\b', offerPath: '\\/(schedule|timetable|classes|programs?)\\b', pricesForOffer: 99,
    marketplaces: { 'classpass.com': 'ClassPass', 'groupon.com': 'Groupon' },
    direct: { 'mindbodyonline.com': 'Mindbody', 'zenplanner.com': 'Zen Planner', 'kicksite.net': 'Kicksite', 'sparkmembership.com': 'Spark Membership',
      'gymdesk.com': 'Gymdesk', 'pushpress.com': 'PushPress', 'wodify.com': 'Wodify', 'mystudio.io': 'MyStudio', 'tatamiway.com': 'TatamiWay',
      'clients.mindbodyonline.com': 'Mindbody', 'glofox.com': 'Glofox', 'teamup.com': 'TeamUp', 'ember.app': 'Ember' },
    booking: { 'calendly.com': 'Calendly', 'acuityscheduling.com': 'Acuity', 'squareup.com/appointments': 'Square Appointments' },
    directText: '\\b(sign up|join now|enroll|register|start (your |a )?membership)\\b',
    bookText: '\\b(free (trial|class|lesson|week|month|intro)|trial (class|week|lesson)|book (a |your )?(free )?(trial|class|lesson|week|intro)|try a class|first class)\\b',
    schemaTypes: ['SportsActivityLocation', 'ExerciseGym', 'SportsClub', 'LocalBusiness', 'EducationalOrganization'],
  },
  words: {
    directLabel: 'Sign-up', bookLabel: 'Trial booking', noAction: 'No working way to book a trial or sign up from the home page.',
    marketplaceOnly: 'Only marketplaces ({list}), which take a cut and keep the student\'s details.', partialAction: 2,
    noOffer: 'No schedule or programs link on the home page.', offerPage: 'The schedule is a web page.', offerPdf: 'The schedule is a PDF.', offerImage: 'The schedule is a picture.',
    noSite: 'The school has no website of its own.', notOwnSite: 'not the school\'s own site',
  },
};

/* ------------------------------------------------------------------ general ------------------------------------------------------------------ */

/** Any business without a profile of its own. It says so on the report, and its searches use Google's own name for the business type. */
const GENERAL = {
  key: 'general', version: 1, label: 'General business', noun: 'business', nounPlural: 'businesses', people: 'customers', general: true,
  detect: { primaryTypes: [], typePattern: null, notTypes: [], schemaTypes: [], nameWords: [] },
  pillars: {
    found: { max: 23, question: 'Can customers find you on Google?' },
    trusted: { max: 20, question: 'Do they believe what they see?' },
    chosen: { max: 37, question: 'Does your website make them want to choose you?' },
    active: { max: 20, question: 'Do you look open and current?' },
  },
  checks: {
    maps_rank: { max: 12, label: 'In Google\'s top 3 for local searches', why: 'Most customers choose from the first three businesses Google lists near them.', fix: 'More recent reviews, a complete Google profile and a website that names what you do and where all move you up.' },
    title: { max: 2, label: 'Page title names what you do and where', why: 'Google reads the page title first to learn what you do and where.', fix: 'Title the home page like "Harbor Plumbing · 24-hour plumber in Portland".' },
    description: { ...SHARED.description, fix: 'Add a meta description of one or two sentences: what you do, where, and why choose you.' },
    h1: { max: 1, label: 'Main heading names what you do or where', why: 'The main heading (H1) carries more weight than ordinary text.', fix: 'Give the home page one main heading that says what you do and where.' },
    schema: { max: 2, label: 'Business details Google can read', why: 'schema.org data tells Google your hours, address and services without guessing.', fix: 'Add LocalBusiness schema.org data (a modern site builder does this for you).' },
    own_domain: { ...SHARED.own_domain, fix: 'Use your own domain (yourname.com) with https, not a page on someone else\'s site.' },
    indexable: SHARED.indexable,
    alt_text: SHARED.alt_text,
    rating: { max: 6, label: 'Google rating', why: 'Customers filter by stars; 4.5 and up wins the click.', fix: 'Ask happy customers for a review and answer the unhappy ones.' },
    review_count: { max: 6, label: 'Number of Google reviews', why: 'More reviews make the rating believable and lift you in Maps.', fix: 'Make asking for a review part of every job: a card, a QR code, a follow-up email.' },
    google_hours: SHARED.google_hours,
    google_website: { max: 3, label: 'Google links to your own website', why: 'A link to a social page or a marketplace sends customers elsewhere.', fix: 'Set your Google profile\'s website to your own site.' },
    google_photos: { ...SHARED.google_photos, fix: 'Add at least ten recent photos: your work, your team, your place.' },
    service_options: { max: 0, label: 'Services on Google', why: 'Not part of this profile.', fix: '' },
    phone_match: SHARED.phone_match,
    offer: { max: 7, label: 'What you offer, as a web page', why: 'Customers want to see what you do and, where you can, what it costs. A PDF or a picture is slow on a phone and invisible to Google.', fix: 'Put your services or products on a page of their own, as text, with prices where you can.' },
    key_action: { max: 6, label: 'Book, buy or ask for a quote directly', why: 'A button that really books, buys or asks for a quote keeps the customer while they are interested.', fix: 'Add online booking, a shop or a quote form on your own account, and a button for it at the top of the page.' },
    design: { max: 7, label: 'Design and first impression', why: 'Customers judge a business by its website in seconds; a dated or cluttered page reads as a business that doesn\'t care.', fix: 'A modern, photo-led layout with what you do and the next step up front.' },
    speed: SHARED.speed,
    phone_quality: SHARED.phone_quality,
    mobile: { ...SHARED.mobile, why: 'Most local searches happen on a phone.' },
    hours_on_site: { max: 2, label: 'Hours on the home page', why: '"Are they open?" is one of the first questions a customer asks.', fix: 'Show your hours on the home page, as text.' },
    contact: { max: 3, label: 'Address and tap to call', why: 'Customers need to know where you are, and on a phone a number you can tap is one step.', fix: 'Show your street address (or service area) and make your phone number a tap-to-call link.' },
    sharing: { max: 2, label: 'Share picture and social links', why: 'A shared link shows a picture only if the page names one, and customers check your social pages to see you are real.', fix: 'Set a share image and link your social pages.' },
    recent_review: { max: 5, label: 'A Google review in the last 60 days', why: 'Recent reviews tell customers (and Google) you\'re busy now.', fix: 'Ask for reviews every week, not once.' },
    site_updated: { max: 5, label: 'Website updated recently', why: 'A site that hasn\'t changed in months looks abandoned.', fix: 'Change something every few weeks: news, a project, a seasonal offer.' },
    coming_up: { max: 2, label: 'Something dated and current on the home page', why: 'A dated offer, event or news item shows the business is active.', fix: 'Show a current offer, event or news item, with its date.' },
    review_replies: { ...SHARED.review_replies, why: 'Customers read the answers; an answered complaint wins back more than it loses.' },
    recent_posts: { max: 3, label: 'Posted in the last two weeks', why: 'A page that last posted months ago looks closed.', fix: 'Post at least once a week: your work, your team, an offer.' },
    fresh_content: { max: 2, label: 'News or offers kept fresh', why: 'Something new gives customers a reason to come back.', fix: 'Add news or an offer every few weeks.' },
  },
  designRole: 'small business home pages',
  design: [
    { key: 'looks_current', label: 'Looks current', ask: 'Does the site look designed in the last few years, not like a dated template?' },
    { key: 'hero', label: 'A strong first picture', ask: 'Is there an appealing, sharp photo of the real work, products, team or place at the top of the page (not generic stock)?' },
    { key: 'first_action', label: 'The next step is obvious', ask: 'Can a visitor see how to book, buy, call or ask for a quote without scrolling?' },
    { key: 'offer_easy', label: 'What you offer is easy to find', ask: 'Are the services or products one obvious tap away and readable on a phone?' },
    { key: 'readable', label: 'Easy to read', ask: 'Is the text large enough, with good contrast against its background?' },
    { key: 'phone_layout', label: 'Built for phones', ask: 'On the phone screenshot, does everything fit, with buttons big enough to tap?' },
    { key: 'uncluttered', label: 'Clean and focused', ask: 'Is the page focused, without clutter, pop-ups or walls of text?' },
    { key: 'brand', label: 'Feels like this business', ask: 'Do the photos, colors and words give a clear sense of this business and what makes it different?' },
  ],
  terms: { nounTypes: {}, typeSuffix: null, notSuffixes: [], nameWords: [], fromDisplayName: true, fallback: null, nounSuffix: '' },
  searches: ['best {what} in {near}', '{what} near {near}', { if: 'cityDiffers', q: 'best {what} in {city}' }, '{what} in {near}', 'top rated {what} in {near}', '{what} open now in {near}'],
  site: {
    offerName: 'services', offerLink: '\\b(services?|products?|pricing|prices|shop|store|catalog(ue)?|what we do)\\b', offerPath: '\\/(services?|products?|pricing|shop|store|catalog)\\b', pricesForOffer: 5,
    marketplaces: { 'thumbtack.com': 'Thumbtack', 'angi.com': 'Angi', 'homeadvisor.com': 'HomeAdvisor', 'etsy.com': 'Etsy', 'amazon.com': 'Amazon', 'groupon.com': 'Groupon', 'fiverr.com': 'Fiverr' },
    direct: { 'myshopify.com': 'Shopify', 'shopify.com': 'Shopify', 'square.site': 'Square', 'squareup.com': 'Square', 'stripe.com': 'Stripe', 'paypal.com': 'PayPal',
      'jobber.com': 'Jobber', 'housecallpro.com': 'Housecall Pro', 'servicetitan.com': 'ServiceTitan' },
    booking: { 'calendly.com': 'Calendly', 'acuityscheduling.com': 'Acuity', 'squareup.com/appointments': 'Square Appointments', 'vagaro.com': 'Vagaro', 'booksy.com': 'Booksy',
      'setmore.com': 'Setmore', 'schedulicity.com': 'Schedulicity', 'mindbodyonline.com': 'Mindbody', 'fresha.com': 'Fresha' },
    directText: '\\b(buy now|shop now|add to cart|get a quote|request a quote|free (quote|estimate)|request (a |an )?(estimate|service))\\b',
    bookText: '\\b(book (now|online|an? appointment|a call)|schedule (now|online|an? appointment|a call)|make an appointment)\\b',
    schemaTypes: ['LocalBusiness', 'Organization', 'ProfessionalService', 'HomeAndConstructionBusiness', 'Store', 'HealthAndBeautyBusiness', 'AutomotiveBusiness',
      'LegalService', 'FinancialService', 'MedicalBusiness', 'SportsActivityLocation', 'LodgingBusiness', 'EntertainmentBusiness'],
  },
  words: {
    directLabel: 'Buying or quotes', bookLabel: 'Booking', noAction: 'No working way to book, buy or ask for a quote from the home page.',
    marketplaceOnly: 'Only marketplaces ({list}), which take a cut and keep the customer\'s details.', partialAction: 2,
    noOffer: 'No link to your services or products on the home page.', offerPage: 'What you offer is on a web page.', offerPdf: 'What you offer is a PDF.', offerImage: 'What you offer is a picture.',
    noSite: 'The business has no website of its own.', notOwnSite: 'not the business\'s own site',
  },
};

/* ------------------------------------------------------------------ the Social score's words (D14) ------------------------------------------------------------------ */

/** The post categories that invite people in, shared by every profile but for the people they name. @param {string} people @param {string} who */
const invites = (people, who) => [
  { key: 'question_poll', group: 'invites', label: 'Question or poll', ask: 'asks followers something to answer' },
  { key: 'behind_scenes', group: 'invites', label: 'Behind the scenes', ask: who },
  { key: 'guests', group: 'invites', label: people, ask: 'its customers, their photos, reviews or celebrations' },
  { key: 'local_community', group: 'invites', label: 'Local and community', ask: 'a local team, cause, neighbor or town moment' },
  { key: 'contest', group: 'invites', label: 'Contest or giveaway', ask: 'a giveaway or contest' },
  { key: 'video', group: 'invites', label: 'Short video', ask: 'a short video or reel is the point of the post' },
  { key: 'timely_fun', group: 'invites', label: 'Timely and fun', ask: 'a holiday, the season, humor or a trend' },
];
/** The four things a post's quality is rated on. @param {string} at */
const quality = (at) => [
  { key: 'hook', label: 'First line stops the scroll', ask: 'Does the first line make a reader stop and read on?' },
  { key: 'next_step', label: 'A clear next step', ask: 'Does it say what to do next: come in, book, order, comment, share?' },
  { key: 'readable', label: 'Easy to read', ask: 'Is it short and easy to read on a phone, without walls of text or hashtag lists?' },
  { key: 'voice', label: 'Sounds like a person', ask: `Does it sound like a real person at ${at} rather than an ad?` },
];
/** The checks' words; `o` words the three that name the business's own posts. */
const socialChecks = (/** @type {{ dropsOut: string, inviteFix: string, onlyShows: string, showsLabel: string, showsWhy: string, showsFix: string, convoFix: string, nextStep: string }} */ o) => ({
  per_week: { label: 'Posts a week', why: 'A page that posts a few times a week stays in its followers\' feeds; one that rarely posts drops out of them.', fix: 'Post at least three times a week.' },
  longest_gap: { label: 'No long silences', why: o.dropsOut, fix: 'Never let a week go by without a post.' },
  engagement_rate: { label: 'Reactions, comments and shares per post', why: 'Facebook shows posts that people react to, to more people.', fix: o.inviteFix },
  conversation: { label: 'Posts that start a conversation', why: 'A comment brings the post back to the top and tells Facebook it matters.', fix: o.convoFix },
  invites_variety: { label: 'Kinds of posts that invite people in', why: 'Different reasons to stop and react reach different people and grow the following.', fix: 'Mix in questions and polls, the people behind the business, customers\' photos and local news.' },
  invites_share: { label: 'Share of posts that invite people in', why: o.onlyShows, fix: 'Make at least 40% of posts ones that invite people in.' },
  shows_business: { label: o.showsLabel, why: o.showsWhy, fix: o.showsFix },
  quality: { label: 'Posts that stop the scroll and lead somewhere', why: 'A strong first line and a clear next step turn a glance into a visit.', fix: o.nextStep },
});

/** Restful's words (rest-platform lib/logic/socialScore.js and enums.js, D339/D341), exactly. */
RESTAURANT.social = {
  categories: [
    { key: 'food_photo', group: 'shows', label: 'Food or drink', ask: 'a dish or drink on show' },
    { key: 'special_offer', group: 'shows', label: 'Special or offer', ask: 'a deal, special or price' },
    { key: 'event', group: 'shows', label: 'Event or live music', ask: 'something on at a date: music, trivia, a party' },
    { key: 'hours_news', group: 'shows', label: 'Hours and news', ask: 'hours, closures, openings, announcements' },
    ...invites('Guests and their photos', 'the staff, the kitchen, suppliers, how it\'s made').map((c) => (c.key === 'guests' ? { ...c, ask: 'guests, their photos, reviews or celebrations' } : c)),
  ],
  quality: quality('this restaurant').map((q) => (q.key === 'hook' ? { ...q, ask: 'Does the first line make a guest stop and read on?' } : q)),
  checks: {
    ...socialChecks({
      dropsOut: 'A page quiet for weeks looks closed to anyone who checks it.',
      inviteFix: 'Post what people want to answer or share: questions, the people, guests\' photos.',
      onlyShows: 'A feed of only dishes and specials gets scrolled past; posts that ask or include people get answered.',
      showsLabel: 'Shows the food, the specials and what\'s on', showsWhy: 'Guests still want to see the food and what\'s happening this week.',
      showsFix: 'Keep posting the food, this week\'s specials and events between the other posts.',
      convoFix: 'End some posts with a question your guests can answer in a word.',
      nextStep: 'Lead with the most interesting words and end with what to do: come in, book, comment or share.',
    }),
    invites_variety: { label: 'Kinds of posts that invite people in', why: 'Different reasons to stop and react reach different guests and grow the following.', fix: 'Mix in questions and polls, the people behind the food, guests\' photos and local news.' },
  },
  showsWhat: 'the food, an offer, an event or news', showsNone: 'No posts show the food, the specials or what\'s on.', reader: 'a guest',
};

MARTIAL_ARTS.social = {
  categories: [
    { key: 'class_photo', group: 'shows', label: 'Classes and training', ask: 'a class, training or technique on show' },
    { key: 'special_offer', group: 'shows', label: 'Special or offer', ask: 'a trial, deal, special or price' },
    { key: 'event', group: 'shows', label: 'Event, test or seminar', ask: 'something on at a date: a belt test, tournament, seminar or camp' },
    { key: 'hours_news', group: 'shows', label: 'Schedule and news', ask: 'the schedule, closures, new programs, announcements' },
    ...invites('Students and families', 'the instructors, the school, how training works').map((c) => (c.key === 'guests' ? { ...c, ask: 'students and families, promotions, their photos, reviews or milestones' } : c)),
  ],
  quality: quality('this school'),
  checks: socialChecks({
    dropsOut: 'A page quiet for weeks looks like a school that has closed or lost its students.',
    inviteFix: 'Post what families want to answer or share: promotions, questions, students\' milestones.',
    onlyShows: 'A feed of only class photos and offers gets scrolled past; posts that ask or include people get answered.',
    showsLabel: 'Shows the classes, the offers and what\'s on', showsWhy: 'Parents still want to see what a class looks like and what\'s coming up.',
    showsFix: 'Keep posting classes, the trial offer and upcoming tests and events between the other posts.',
    convoFix: 'End some posts with a question students and parents can answer in a word.',
    nextStep: 'Lead with the most interesting words and end with what to do: book a trial, comment or share.',
  }),
  showsWhat: 'the classes, an offer, an event or news', showsNone: 'No posts show the classes, the offers or what\'s on.', reader: 'a parent',
};

GENERAL.social = {
  categories: [
    { key: 'work_photo', group: 'shows', label: 'The work or products', ask: 'the business\'s work, products or services on show' },
    { key: 'special_offer', group: 'shows', label: 'Special or offer', ask: 'a deal, special or price' },
    { key: 'event', group: 'shows', label: 'Event', ask: 'something on at a date' },
    { key: 'hours_news', group: 'shows', label: 'Hours and news', ask: 'hours, closures, openings, announcements' },
    ...invites('Customers', 'the team, the place, how the work is done'),
  ],
  quality: quality('this business'),
  checks: socialChecks({
    dropsOut: 'A page quiet for weeks looks closed to anyone who checks it.',
    inviteFix: 'Post what people want to answer or share: questions, the people, customers\' photos.',
    onlyShows: 'A feed of only products and offers gets scrolled past; posts that ask or include people get answered.',
    showsLabel: 'Shows the work, the offers and what\'s on', showsWhy: 'Customers still want to see the work and what\'s new.',
    showsFix: 'Keep posting the work, this month\'s offers and news between the other posts.',
    convoFix: 'End some posts with a question customers can answer in a word.',
    nextStep: 'Lead with the most interesting words and end with what to do: call, book, comment or share.',
  }),
  showsWhat: 'the work, an offer, an event or news', showsNone: 'No posts show the work, the offers or what\'s on.', reader: 'a customer',
};

/** Every profile, by key, frozen. The order is the console's. */
export const PROFILES = Object.freeze(Object.fromEntries([RESTAURANT, MARTIAL_ARTS, GENERAL].map((p) => [p.key, deepFreeze(p)])));
export const PROFILE_KEYS = Object.freeze(Object.keys(PROFILES));
export const DEFAULT_PROFILE = 'general';

/** A profile by key, or null. @param {unknown} key @returns {Profile | null} */
export const profileFor = (key) => (typeof key === 'string' && Object.hasOwn(PROFILES, key) ? /** @type {Profile} */ (PROFILES[key]) : null);

/** What the console lists: key, label, version. */
export const profileList = () => PROFILE_KEYS.map((k) => ({ key: k, label: PROFILES[k].label, version: PROFILES[k].version, general: Boolean(PROFILES[k].general) }));

/** @template T @param {T} o @returns {T} */
function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}
