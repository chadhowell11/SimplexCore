// @ts-check
// What a platform may ask of a Google Business Profile, and what Google's answers mean (D55). Pure: nothing here calls
// anyone or reads a clock. Google's rules are in docs/GOOGLE-DESIGN.md §5.
import { createHash } from 'node:crypto';

export const KINDS = /** @type {const} */ (['update', 'event', 'offer', 'photo']);
/** Our words for Google's buttons. A call button uses the profile's own number, so it takes no address. */
export const BUTTONS = Object.freeze({ book: 'BOOK', order: 'ORDER', shop: 'SHOP', learn_more: 'LEARN_MORE', sign_up: 'SIGN_UP', call: 'CALL' });
/** Where a photo is filed on the profile. */
export const CATEGORIES = Object.freeze({ cover: 'COVER', profile: 'PROFILE', exterior: 'EXTERIOR', interior: 'INTERIOR', product: 'PRODUCT', at_work: 'AT_WORK', food_and_drink: 'FOOD_AND_DRINK', menu: 'MENU', common_area: 'COMMON_AREA', teams: 'TEAMS', additional: 'ADDITIONAL' });
export const WORDS_MAX = 1500;
export const TITLE_MAX = 58;
/** Google counts a reply in bytes, not letters. */
export const REPLY_MAX_BYTES = 4096;
/** A post in one of these may be sent again under the same id: nothing reached the profile. */
export const SEND_AGAIN = Object.freeze(['refused', 'not_sent', 'reconnect']);
export const DAYS = /** @type {const} */ (['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);
const RATING = Object.freeze({ ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 });

const no = (/** @type {string} */ message) => ({ ok: /** @type {const} */ (false), message });
/** A public https address. @param {unknown} v */
function webAddress(v) {
  if (typeof v !== 'string' || v.length > 2000) return null;
  let u; try { u = new URL(v); } catch { return null; }
  return u.protocol === 'https:' && !u.username && !u.password && !u.port && /\.[a-z]/i.test(u.hostname) ? u.toString() : null;
}
/** @param {unknown} v @returns {{ year: number, month: number, day: number } | null} */
function readDate(v) {
  const m = typeof v === 'string' && /^(\d{4})-(\d\d)-(\d\d)$/.exec(v);
  if (!m) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : null;
}
/** HH:MM, up to 23:59; 24:00 only as a closing time. @param {unknown} v @param {boolean} [closing] */
function readTime(v, closing = false) {
  const m = typeof v === 'string' && /^(\d\d):(\d\d)$/.exec(v);
  if (!m) return null;
  const hours = Number(m[1]), minutes = Number(m[2]);
  return (hours < 24 && minutes < 60) || (closing && hours === 24 && minutes === 0) ? { hours, minutes } : null;
}
const two = (/** @type {number} */ n) => String(n).padStart(2, '0');
const timeText = (/** @type {any} */ t) => `${two(Number(t && t.hours) || 0)}:${two(Number(t && t.minutes) || 0)}`;
const dateText = (/** @type {any} */ d) => `${d.year}-${two(d.month)}-${two(d.day)}`;
const nextDate = (/** @type {string} */ d) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** @typedef {{ ref: string, kind: 'update' | 'event' | 'offer' | 'photo', body: any }} Post `body` is what Google is sent */
/**
 * The post, or the first thing wrong with it. The message names what is allowed and never repeats the words sent.
 * @param {any} b @returns {{ ok: true, post: Post } | { ok: false, message: string }}
 */
export function readPost(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return no('Send the post as a JSON object.');
  if (typeof b.ref !== 'string' || !/^[\w.:-]{1,100}$/.test(b.ref)) return no('ref must be your own id for this post: 1 to 100 letters, digits, dots, dashes, colons or underscores.');
  const kind = b.kind === undefined ? 'update' : b.kind;
  if (!KINDS.includes(kind)) return no(`kind must be one of ${KINDS.join(', ')}.`);
  const photo = b.photo === undefined || b.photo === null ? null : webAddress(b.photo);
  if (b.photo && !photo) return no('photo must be a public https address.');

  if (kind === 'photo') {
    if (!photo) return no('A photo needs photo: a public https address.');
    const category = b.category === undefined ? 'additional' : b.category;
    if (typeof category !== 'string' || !Object.hasOwn(CATEGORIES, category)) return no(`category must be one of ${Object.keys(CATEGORIES).join(', ')}.`);
    if (b.message || b.button || b.event || b.offer) return no('A photo has no words, button, event or offer. Use kind update for a post with a photo.');
    return { ok: true, post: { ref: b.ref, kind, body: { mediaFormat: 'PHOTO', locationAssociation: { category: /** @type {any} */ (CATEGORIES)[category] }, sourceUrl: photo } } };
  }
  if (b.category !== undefined) return no('category goes only with a photo.');
  const words = readWords(b.message);
  if (!words.ok) return words;
  /** @type {any} */ const body = { languageCode: typeof b.language === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(b.language) ? b.language : 'en-US', summary: words.message, topicType: kind === 'update' ? 'STANDARD' : kind.toUpperCase() };
  if (photo) body.media = [{ mediaFormat: 'PHOTO', sourceUrl: photo }];

  if (b.button !== undefined && b.button !== null) {
    if (kind === 'offer') return no('An offer has no button. Put its address in offer.url.');
    const type = b.button && b.button.type;
    if (typeof type !== 'string' || !Object.hasOwn(BUTTONS, type)) return no(`button.type must be one of ${Object.keys(BUTTONS).join(', ')}.`);
    const url = webAddress(b.button.url);
    if (type === 'call' ? b.button.url : !url) return no(type === 'call' ? 'A call button takes no url: Google uses the profile\'s own number.' : 'button.url must be a public https address.');
    body.callToAction = { actionType: /** @type {any} */ (BUTTONS)[type], ...(url ? { url } : {}) };
  }
  if (kind === 'update') { if (b.event || b.offer) return no('Use kind event for an event, or kind offer for an offer.'); }
  else {
    const e = b.event;
    if (!e || typeof e.title !== 'string' || !e.title.trim() || e.title.length > TITLE_MAX) return no(`An ${kind} needs event.title of 1 to ${TITLE_MAX} characters.`);
    const from = readDate(e.start_date), to = readDate(e.end_date === undefined ? e.start_date : e.end_date);
    if (!from || !to) return no('event.start_date and event.end_date must be dates like 2027-01-05.');
    if ((e.start_time === undefined) !== (e.end_time === undefined)) return no('Give both event.start_time and event.end_time, or neither for all day.');
    const start = readTime(e.start_time === undefined ? '00:00' : e.start_time), end = readTime(e.end_time === undefined ? '23:59' : e.end_time);
    if (!start || !end) return no('event.start_time and event.end_time must be times like 18:30, in the business\'s own time zone.');
    if (`${dateText(to)}T${timeText(end)}` <= `${dateText(from)}T${timeText(start)}`) return no('The event must end after it starts.');
    const clock = (/** @type {any} */ t) => ({ ...t, seconds: 0, nanos: 0 });
    body.event = { title: e.title.trim(), schedule: { startDate: from, startTime: clock(start), endDate: to, endTime: clock(end) } };
  }
  if (kind === 'event' && b.offer) return no('Use kind offer for an offer.');
  if (kind === 'offer') {
    const o = b.offer === undefined || b.offer === null ? {} : b.offer;
    if (typeof o !== 'object' || Array.isArray(o)) return no('offer must be an object.');
    const url = o.url === undefined || o.url === null ? null : webAddress(o.url);
    if (o.url && !url) return no('offer.url must be a public https address.');
    for (const [k, max] of /** @type {const} */ ([['code', 58], ['terms', 5000]])) if (o[k] !== undefined && o[k] !== null && (typeof o[k] !== 'string' || o[k].length > max)) return no(`offer.${k} must be text of at most ${max} characters.`);
    body.offer = { ...(o.code ? { couponCode: o.code } : {}), ...(url ? { redeemOnlineUrl: url } : {}), ...(o.terms ? { termsConditions: o.terms } : {}) };
  }
  return { ok: true, post: { ref: b.ref, kind, body } };
}
/** A post's words. @param {unknown} v @returns {{ ok: true, message: string } | { ok: false, message: string }} */
export function readWords(v) {
  return typeof v === 'string' && v.trim() && v.length <= WORDS_MAX ? { ok: true, message: v } : no(`message must be text of 1 to ${WORDS_MAX} characters.`);
}
/** The same post twice has the same fingerprint; the words themselves are not kept. @param {Post} p */
export const fingerprint = (p) => createHash('sha256').update(JSON.stringify([p.kind, p.body])).digest('hex');

/** A reply's words, or what is wrong. @param {unknown} v @returns {{ ok: true, comment: string } | { ok: false, message: string }} */
export function readReply(v) {
  if (typeof v !== 'string' || !v.trim()) return no('comment must be the words of the reply.');
  return Buffer.byteLength(v, 'utf8') <= REPLY_MAX_BYTES ? { ok: true, comment: v } : no(`comment is too long for Google: at most ${REPLY_MAX_BYTES} bytes.`);
}
/** One review as a platform sees it. A rating Google didn't give is null, never 0. @param {any} r */
export function reviewView(r) {
  const who = r.reviewer || {}, reply = r.reviewReply;
  return { id: String(r.reviewId || ''), rating: /** @type {any} */ (RATING)[r.starRating] || null, comment: typeof r.comment === 'string' && r.comment ? r.comment : null,
    reviewer: who.isAnonymous || !who.displayName ? null : { name: String(who.displayName), photo_url: who.profilePhotoUrl || null },
    created_at: r.createTime || null, updated_at: r.updateTime || null,
    reply: reply && reply.comment ? { comment: String(reply.comment), updated_at: reply.updateTime || null, state: reply.reviewReplyState ? String(reply.reviewReplyState).toLowerCase() : null } : null };
}

/* ---------------- hours ---------------- */

/**
 * Hours as Google wants them, or the first thing wrong. A part left out is left alone; special: [] clears the special days.
 * Closing at or before the opening time means the next day.
 * @param {any} b @returns {{ ok: true, mask: string[], body: any } | { ok: false, message: string }}
 */
export function readHours(b) {
  if (!b || typeof b !== 'object' || (b.regular === undefined && b.special === undefined)) return no('Send regular, special, or both.');
  /** @type {any} */ const body = {}, mask = [];
  if (b.regular !== undefined) {
    if (!Array.isArray(b.regular) || !b.regular.length || b.regular.length > 50) return no('regular must list 1 to 50 opening periods. To close for good or for a while, do it on Google itself.');
    const periods = [];
    for (const p of b.regular) {
      const i = DAYS.indexOf(p && p.day), open = readTime(p && p.open), close = readTime(p && p.close, true);
      if (i < 0) return no(`Each period's day must be one of ${DAYS.join(', ')}.`);
      if (!open || !close) return no('Each period needs open and close times like 11:00 and 22:00. 24:00 is allowed for close.');
      const closeDay = p.close_day === undefined ? DAYS[p.close > p.open ? i : (i + 1) % 7] : p.close_day;
      if (!DAYS.includes(closeDay)) return no(`close_day must be one of ${DAYS.join(', ')}.`);
      periods.push({ openDay: DAYS[i].toUpperCase(), openTime: open, closeDay: closeDay.toUpperCase(), closeTime: close });
    }
    body.regularHours = { periods }; mask.push('regularHours');
  }
  if (b.special !== undefined) {
    if (!Array.isArray(b.special) || b.special.length > 100) return no('special must be a list of at most 100 days.');
    const specialHourPeriods = [];
    for (const p of b.special) {
      const start = readDate(p && p.date);
      if (!start) return no('Each special day needs a date like 2027-01-05.');
      if (p.closed === true) { if (p.open || p.close) return no('A special day is either closed or has hours, not both.'); specialHourPeriods.push({ startDate: start, closed: true }); continue; }
      const open = readTime(p.open), close = readTime(p.close, true);
      if (!open || !close) return no('Each special day needs closed: true, or open and close times like 11:00 and 22:00.');
      const end = p.end_date === undefined ? (p.close > p.open ? p.date : nextDate(p.date)) : p.end_date;
      if (end !== p.date && end !== nextDate(p.date)) return no('end_date must be the same day or the day after.');
      specialHourPeriods.push({ startDate: start, openTime: open, endDate: readDate(end), closeTime: close });
    }
    body.specialHours = { specialHourPeriods }; mask.push('specialHours');
  }
  return { ok: true, mask, body };
}
/** Google's hours in the same shape readHours takes. null = Google has none, which is not "closed". @param {any} l */
export function hoursView(l) {
  const periods = l.regularHours && l.regularHours.periods, special = l.specialHours && l.specialHours.specialHourPeriods;
  return {
    regular: Array.isArray(periods) && periods.length ? periods.map((p) => ({ day: String(p.openDay).toLowerCase(), open: timeText(p.openTime), close: timeText(p.closeTime), close_day: String(p.closeDay).toLowerCase() })) : null,
    special: Array.isArray(special) ? special.filter((p) => p && p.startDate).map((p) => (p.closed ? { date: dateText(p.startDate), closed: true }
      : { date: dateText(p.startDate), open: timeText(p.openTime), close: timeText(p.closeTime), end_date: dateText(p.endDate || p.startDate) })) : [],
  };
}

/* ---------------- Google's answers ---------------- */

/** What Google says of a post it took. @param {any} p @returns {{ state: 'posted' | 'processing' | 'rejected', detail: string | null }} */
export function postOutcome(p) {
  if (p.state === 'REJECTED') return { state: 'rejected', detail: 'Google took the post, then rejected it under its content rules. It isn\'t showing. Change the words or the picture and send it as a new post.' };
  if (p.state === 'PROCESSING') return { state: 'processing', detail: 'Google has it and is still checking it.' };
  return { state: 'posted', detail: null };
}
/**
 * What kind of failure it is, in words for the business. token: reconnect. denied: this account may not. gone: not there.
 * unsure: no clear answer. refused: a clear no. setup: our own project isn't ready.
 * @param {any} err Google's error object @param {number} status
 * @returns {{ kind: 'token' | 'denied' | 'gone' | 'unsure' | 'refused' | 'setup', detail: string }}
 */
export function googleProblem(err, status) {
  const details = Array.isArray(err && err.details) ? err.details : [];
  const reasons = details.map((/** @type {any} */ d) => d && d.reason).filter(Boolean);
  const field = details.flatMap((/** @type {any} */ d) => [...(Array.isArray(d && d.fieldViolations) ? d.fieldViolations.map((/** @type {any} */ v) => v.description) : []), ...(Array.isArray(d && d.errorDetails) ? d.errorDetails.map((/** @type {any} */ v) => v.message) : [])]).filter(Boolean)[0];
  const said = String(field || (err && err.message) || '').replace(/\s+/g, ' ').slice(0, 300);
  if (status === 401) return { kind: 'token', detail: 'Google no longer accepts this connection. Connect Google again.' };
  if (reasons.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT')) return { kind: 'token', detail: 'Google wasn\'t given permission to manage the profile. Connect Google again and allow it.' };
  if (reasons.includes('SERVICE_DISABLED') || /has not been used in project|is disabled/i.test(said)) return { kind: 'setup', detail: 'One of Google\'s services is not switched on for SimplexIT\'s project. This is ours to fix; connecting again won\'t help.' };
  if (status === 429 || (err && err.status === 'RESOURCE_EXHAUSTED')) return { kind: 'refused', detail: 'Google says too many requests just now. Nothing was changed; try again in a few minutes.' };
  if (status === 403) return { kind: 'denied', detail: 'Google says this account can\'t manage that profile. Connect again as an owner or manager of it.' };
  if (status === 404) return { kind: 'gone', detail: 'Google says that no longer exists, or this account can\'t see it.' };
  if (status >= 500 || !err) return { kind: 'unsure', detail: 'Google had a problem of its own and gave no clear answer.' };
  return { kind: 'refused', detail: `Google said: ${said || `error ${status}`}` };
}
