// @ts-check
// What a platform may ask to be posted, and what Meta's errors mean (D31). Pure: `now` is an input.
import { createHash } from 'node:crypto';

export const PLACES = /** @type {const} */ (['facebook', 'instagram']);
/** What each place takes, and how many pictures. */
export const KINDS = Object.freeze({ facebook: ['post', 'video', 'story'], instagram: ['post', 'reel', 'story'] });
export const WHENS = /** @type {const} */ (['now', 'draft', 'schedule']);
export const MAX_PHOTOS = 10;
export const WORDS_MAX = Object.freeze({ facebook: 10_000, instagram: 2_200 });
/** Facebook takes a time from 10 minutes to 30 days ahead; a minute is kept in hand at the near end. */
export const SCHEDULE_MIN_MS = 11 * 60_000;
export const SCHEDULE_MAX_MS = 30 * 86_400_000;
/** A post in one of these may be sent again under the same id: nothing went out. */
export const SEND_AGAIN = Object.freeze(['refused', 'not_sent', 'reconnect']);

/** A public https address Meta can fetch from. @param {unknown} v */
function webAddress(v) {
  if (typeof v !== 'string' || v.length > 2000) return null;
  let u; try { u = new URL(v); } catch { return null; }
  return u.protocol === 'https:' && !u.username && !u.password && !u.port && /\.[a-z]/i.test(u.hostname) ? u.toString() : null;
}

/**
 * @typedef {{ ref: string, place: 'facebook' | 'instagram', kind: 'post' | 'video' | 'story' | 'reel', message: string,
 *   link: string | null, photos: { url: string, alt: string }[], video: string | null, when: 'now' | 'draft' | 'schedule', scheduledFor: Date | null }} Post
 */
/**
 * The post, or the first thing wrong with it. The message names what is allowed and never repeats the words sent.
 * @param {any} b @param {Date} now @returns {{ ok: true, post: Post } | { ok: false, message: string }}
 */
export function readPost(b, now) {
  const no = (/** @type {string} */ message) => ({ ok: /** @type {const} */ (false), message });
  if (!b || typeof b !== 'object' || Array.isArray(b)) return no('Send the post as a JSON object.');
  if (typeof b.ref !== 'string' || !/^[\w.:-]{1,100}$/.test(b.ref)) return no('ref must be your own id for this post: 1 to 100 letters, digits, dots, dashes, colons or underscores.');
  if (!PLACES.includes(b.place)) return no(`place must be one of ${PLACES.join(', ')}.`);
  const place = /** @type {'facebook' | 'instagram'} */ (b.place);
  const kind = b.kind === undefined ? 'post' : b.kind;
  if (!KINDS[place].includes(kind)) return no(`kind on ${place} must be one of ${KINDS[place].join(', ')}.`);
  const message = b.message === undefined || b.message === null ? '' : b.message;
  if (typeof message !== 'string' || message.length > WORDS_MAX[place]) return no(`message must be text of at most ${WORDS_MAX[place]} characters.`);
  const rawPhotos = b.photos === undefined ? [] : b.photos;
  if (!Array.isArray(rawPhotos) || rawPhotos.length > MAX_PHOTOS) return no(`photos must be a list of at most ${MAX_PHOTOS}.`);
  /** @type {Post['photos']} */ const photos = [];
  for (const p of rawPhotos) {
    const url = webAddress(p && p.url);
    if (!url) return no('Each photo needs a url: a public https address.');
    photos.push({ url, alt: typeof p.alt === 'string' ? p.alt.slice(0, 1000) : '' });
  }
  const video = b.video === undefined || b.video === null ? null : webAddress(b.video);
  if (b.video && !video) return no('video must be a public https address.');
  const link = b.link === undefined || b.link === null ? null : webAddress(b.link);
  if (b.link && !link) return no('link must be a public https address.');
  if (photos.length && video) return no('Send photos or a video, not both.');
  if (link && (place !== 'facebook' || kind !== 'post' || photos.length || video)) return no('link goes only with a Facebook post that has no photos or video.');

  if (kind === 'video' || kind === 'reel') { if (!video) return no(`A ${kind} needs video.`); }
  else if (kind === 'story') {
    if (photos.length + (video ? 1 : 0) !== 1) return no('A story needs exactly one photo or video.');
    if (video && place === 'facebook') return no('A Facebook story can be a photo only.');
    if (message) return no('A story has no words of its own. Put them in the picture.');
  } else if (video) return no(place === 'facebook' ? 'Use kind video for a video.' : 'Use kind reel for a video.');
  else if (place === 'instagram' && !photos.length) return no('An Instagram post needs at least one photo.');
  else if (!message.trim() && !photos.length && !link) return no('The post is empty.');

  const when = b.when === undefined ? 'now' : b.when;
  if (!WHENS.includes(when)) return no(`when must be one of ${WHENS.join(', ')}.`);
  if (when !== 'now' && (place === 'instagram' || kind === 'story')) return no('Instagram and stories can only be posted now: Meta takes no draft or time for them. Hold the post and send it when it is due.');
  let scheduledFor = null;
  if (when === 'schedule') {
    scheduledFor = typeof b.scheduled_for === 'string' && /(Z|[+-]\d\d:?\d\d)$/.test(b.scheduled_for) ? new Date(b.scheduled_for) : null;
    if (!scheduledFor || Number.isNaN(scheduledFor.getTime())) return no('scheduled_for must be a date and time with its time zone, like 2027-01-05T15:00:00Z.');
    const ahead = scheduledFor.getTime() - now.getTime();
    if (ahead < SCHEDULE_MIN_MS || ahead > SCHEDULE_MAX_MS) return no('scheduled_for must be more than 10 minutes and at most 30 days from now.');
  }
  return { ok: true, post: { ref: b.ref, place, kind, message, link, photos, video, when, scheduledFor } };
}

/** The same post twice has the same fingerprint; the words themselves are not kept. @param {Post} p */
export function fingerprint(p) {
  return createHash('sha256').update(JSON.stringify([p.place, p.kind, p.message, p.link, p.photos, p.video, p.when, p.scheduledFor && p.scheduledFor.toISOString()])).digest('hex');
}

/**
 * What kind of failure Meta's answer is, in words for the business.
 * token: reconnect. unsure: Meta didn't give a clear answer, so whether it acted isn't known. refused: a clear no.
 * @param {any} err Meta's error object @param {number} status @returns {{ kind: 'token' | 'refused' | 'unsure' | 'gone', detail: string }}
 */
export function graphProblem(err, status) {
  const code = Number(err && err.code);
  const said = String((err && (err.error_user_msg || err.message)) || '').replace(/\s+/g, ' ').slice(0, 300);
  if (code === 190 || code === 102) return { kind: 'token', detail: 'Facebook no longer accepts this connection. Connect Facebook again.' };
  if (code === 100 && Number(err.error_subcode) === 33) return { kind: 'gone', detail: 'Meta says that no longer exists, or this connection can\'t see it.' };
  if (code === 10 || (code >= 200 && code < 300)) return { kind: 'refused', detail: `Meta says this connection isn't allowed to do that${said ? `: ${said}` : '.'} Connect again as an admin of the Page and allow every permission.` };
  if ([4, 9, 17, 32, 613].includes(code) || status === 429) return { kind: 'refused', detail: 'Meta says too many requests just now. Nothing was posted; try again later.' };
  if (code === 368) return { kind: 'refused', detail: `Meta blocked it${said ? `: ${said}` : '.'}` };
  if (code === 1 || code === 2 || status >= 500 || !err) return { kind: 'unsure', detail: 'Meta had a problem of its own and gave no clear answer.' };
  return { kind: 'refused', detail: `Meta said: ${said || `error ${code || status}`}` };
}
