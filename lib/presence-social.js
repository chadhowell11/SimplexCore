// @ts-check
// The social deep-dive's records (D14): the only reader and writer of core.presence_social. After Restful's
// lib/presence-social.js (D338, D341), for any industry. A run reads a company's Facebook posts from a Meta Business Suite
// export (lib/logic/presence/socialExport.js; the file is never kept), has the model sort and rate them under the
// company's industry profile (lib/presence.js readPosts, on its own monthly budget), scores them
// (lib/logic/presence/social.js) and keeps the result as a draft. Only an approved run reaches a platform (routes/feed.js).
// The company's first run is its kickoff; later ones are rechecks, compared with it. A file that isn't a post export is
// the operator's 400; a database that can't be reached is 503 by the error handler.
import { corePool } from './db.js';
import { HttpError } from './errors.js';
import { audit } from './audit.js';
import { readPosts } from './presence.js';
import { readExport, WINDOW_DAYS } from './logic/presence/socialExport.js';
import { scoreSocial, SOCIAL_PARTS } from './logic/presence/social.js';
import { profileFor, DEFAULT_PROFILE } from './logic/presence/profiles.js';
import { scaleFor } from './logic/presence/score.js';

/** The largest export taken. Escaped in JSON it stays under the upload route's 256 kB body limit (routes/presence.js). */
export const EXPORT_MAX_CHARS = 120_000;

const q = (/** @type {string} */ sql, /** @type {any[]} */ params = []) => corePool().query(sql, params).then((r) => r.rows);
const iso = (/** @type {any} */ d) => (d instanceof Date ? d.toISOString() : d);
/** A calendar day as Postgres or JSON gives it, YYYY-MM-DD; null stays null. @param {any} d */
const dayText = (d) => (d === null || d === undefined ? null : d instanceof Date
  ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(d).slice(0, 10));
const isId = (/** @type {unknown} */ v) => /^\d{1,18}$/.test(String(v));

/** A follower count as typed: digits (with commas), or empty for "not given". 400 otherwise. @param {unknown} v */
export function followersOf(v) {
  if (v === null || v === undefined || v === '') return null;
  const t = String(v).trim().replace(/,/g, '');
  if (!/^\d{1,9}$/.test(t)) throw new HttpError(400, 'VALIDATION', 'Followers is the number on the Page, like 1,240. Leave it empty if you don\'t know it.');
  return Number(t);
}

/**
 * The last day a reading covers, as typed: a day no later than today, or empty for today. 400 otherwise.
 * @param {unknown} v @param {string} today YYYY-MM-DD @returns {string | null}
 */
export function throughOf(v, today) {
  if (v === null || v === undefined || v === '') return null;
  const t = String(v).trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(`${t}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t) throw new HttpError(400, 'VALIDATION', 'The last day to read is a date, like 2026-01-31. Leave it empty to read up to today.');
  if (t > today) throw new HttpError(400, 'VALIDATION', 'The last day to read can\'t be in the future.');
  return t;
}

/** Can a run be compared with the kickoff? Only when both were scored the same way. @param {any} a @param {any} b */
const comparable = (a, b) => a.rubric_version === b.rubric_version && a.profile_key === b.profile_key && a.profile_version === b.profile_version;

/** A run as the console shows it. @param {any} r @param {any} [kickoff] the company's kickoff row, for a recheck */
export function socialView(r, kickoff = null) {
  const checks = Array.isArray(r.checks) ? r.checks : [];
  const counted = (/** @type {any} */ c) => c.state !== 'unknown';
  const pct = (/** @type {any} */ p) => (p && p.checked ? Math.round((100 * p.earned) / p.checked) : null);
  const compare = kickoff && String(kickoff.id) !== String(r.id) && r.score !== null && kickoff.score !== null && comparable(kickoff, r)
    ? { kickoff_id: String(kickoff.id), kickoff_at: iso(kickoff.created_at), kickoff_through: dayText(kickoff.through_day), kickoff_score: kickoff.score, delta: r.score - kickoff.score,
      parts: SOCIAL_PARTS.map((p) => ({ key: p.key, label: p.label,
        before: pct((kickoff.parts || []).find((/** @type {any} */ x) => x.key === p.key)), after: pct((r.parts || []).find((/** @type {any} */ x) => x.key === p.key)) })) }
    : null;
  const P = profileFor(r.profile_key);
  return {
    id: String(r.id), company_id: String(r.company_id), company_name: r.company_name || null, created_at: iso(r.created_at), kind: r.kind, status: r.status,
    version: r.rubric_version, profile: r.profile_key, profile_label: P ? P.label : r.profile_key, profile_version: r.profile_version,
    window_days: r.window_days, through_day: dayText(r.through_day), followers: r.followers, score: r.score, level: r.score === null ? null : /** @type {any} */ (scaleFor(r.score)).label,
    checked_points: r.checked_points, parts: r.parts, checks, mix: r.mix, best: r.best, posts: Array.isArray(r.posts) ? r.posts.length : 0,
    columns: r.columns, ai: r.ai,
    fixes: checks.filter((/** @type {any} */ c) => counted(c) && c.points < c.max).sort((/** @type {any} */ a, /** @type {any} */ b) => (b.max - b.points) - (a.max - a.points)).slice(0, 3),
    created_by_email: r.created_by_email || null, approved_at: iso(r.approved_at) || null, approved_by_email: r.approved_by_email || null,
    withdrawn_at: iso(r.withdrawn_at) || null, withdrawn_by_email: r.withdrawn_by_email || null, withdraw_reason: r.withdraw_reason || null,
    compare,
  };
}

const SELECT = `select s.*, c.name as company_name, oc.email as created_by_email, oa.email as approved_by_email, ow.email as withdrawn_by_email
  from core.presence_social s join core.companies c on c.id = s.company_id
  left join core.operators oc on oc.id = s.created_by left join core.operators oa on oa.id = s.approved_by left join core.operators ow on ow.id = s.withdrawn_by`;

/** One run, compared with the company's kickoff when it's a recheck. 404 when there's no such run. @param {string} id */
export async function getSocial(id) {
  if (!isId(id)) throw new HttpError(404, 'NO_SUCH_SOCIAL', 'There is no such social reading.');
  const r = (await q(`${SELECT} where s.id = $1`, [id]))[0];
  if (!r) throw new HttpError(404, 'NO_SUCH_SOCIAL', 'There is no such social reading.');
  const k = r.kind === 'recheck' ? (await q('select * from core.presence_social where company_id = $1 and kind = \'kickoff\' and status <> \'withdrawn\'', [r.company_id]))[0] : null;
  return socialView(r, k || null);
}

/** Every run of one company, newest first, without their checks. @param {string} companyId */
export async function listSocial(companyId) {
  if (!isId(companyId)) return [];
  return (await q('select id, created_at, kind, status, score, profile_key from core.presence_social where company_id = $1 order by created_at desc, id desc limit 100', [companyId]))
    .map((x) => ({ id: String(x.id), created_at: iso(x.created_at), kind: x.kind, status: x.status, score: x.score, profile: x.profile_key }));
}

/**
 * Read an export, score it under the company's industry and keep it as a draft.
 * @param {{ companyId: string, csv: unknown, followers: unknown, through?: unknown, operatorId: string | null, ip?: string | null, now?: Date, read?: typeof readPosts }} o
 *   through: the last day to read (D40); the 90 days up to it are scored as if it were that day. Empty: today.
 *   read: tests only (a stand-in for the model)
 */
export async function runSocial(o) {
  const followers = followersOf(o.followers);
  if (typeof o.csv !== 'string' || !o.csv.trim()) throw new HttpError(400, 'VALIDATION', 'Choose the CSV file you exported from Meta Business Suite.');
  if (o.csv.length > EXPORT_MAX_CHARS) throw new HttpError(400, 'VALIDATION', `That file is larger than an export of ${WINDOW_DAYS} days of posts. Export only the last ${WINDOW_DAYS} days.`);
  if (!isId(o.companyId)) throw new HttpError(404, 'NO_SUCH_COMPANY', 'There is no such company.');
  const company = (await q('select id, name, industry from core.companies where id = $1', [o.companyId]))[0];
  if (!company) throw new HttpError(404, 'NO_SUCH_COMPANY', 'There is no such company.');
  const P = /** @type {import('./logic/presence/profiles.js').Profile} */ (profileFor(company.industry) || profileFor(DEFAULT_PROFILE));
  const now = o.now || new Date();
  const today = now.toISOString().slice(0, 10);   // UTC: SimplexCore doesn't know a company's time zone
  const through = throughOf(o.through, today);
  const last = through || today;
  const ex = readExport(o.csv, { today: last });
  if (ex.problem) throw new HttpError(400, 'VALIDATION', ex.problem);
  // A first reading is the kickoff for good, so a file that misses the chosen days is refused, never scored as silence.
  if (through && !ex.posts.length && ex.older + ex.later > 0) throw new HttpError(400, 'VALIDATION', `None of the file's posts are in the ${WINDOW_DAYS} days up to ${through}. Export those days from Meta Business Suite and try again. Nothing was saved.`);
  const ai = await (o.read || readPosts)(P, { name: company.name, posts: ex.posts, now });
  const s = scoreSocial(P, { posts: ex.posts, followers, today: last, ai });
  const cats = s.categories || {};
  // The words of a post aren't kept: a run keeps what it needs to show the mix and the best posts (best has their text).
  const slim = ex.posts.map((p) => ({ i: p.i, day: p.day, kind: p.kind, reactions: p.reactions, comments: p.comments, shares: p.shares, reach: p.reach, category: /** @type {any} */ (cats)[p.i] || null }));
  const params = (/** @type {string} */ kind) => [company.id, kind, s.version, P.key, P.version, WINDOW_DAYS, followers, s.score, s.checkedPoints,
    JSON.stringify(s.parts), JSON.stringify(s.checks), JSON.stringify(s.mix), JSON.stringify(s.best), JSON.stringify(slim),
    JSON.stringify({ ...ex.columns, skipped: ex.skipped, older: ex.older, later: ex.later, first_day: ex.firstDay }), JSON.stringify(s.ai), o.operatorId, through];
  const insert = (/** @type {string} */ kind) => q(`insert into core.presence_social (company_id, kind, rubric_version, profile_key, profile_version, window_days, followers,
      score, checked_points, parts, checks, mix, best, posts, columns, ai, created_by, through_day) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) returning id`, params(kind));
  // A kickoff with no score is no "before" to compare with, so this reading takes its place (D41).
  const old = (await q('select id, status, score from core.presence_social where company_id = $1 and kind = \'kickoff\' and status <> \'withdrawn\'', [company.id]))[0];
  const has = Boolean(old) && old.score !== null;
  if (old && !has) {
    const why = 'Replaced by a newer reading: it had no score.';
    await q(`update core.presence_social set status = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdraw_reason = $3
      where id = $1 and status <> 'withdrawn' and score is null`, [old.id, o.operatorId, why]);
    await audit({ operatorId: o.operatorId, action: 'presence.social_withdraw', target: `${company.name} social #${old.id}`,
      detail: { from: { status: old.status }, to: { status: 'withdrawn', reason: why } }, ip: o.ip || null });
  }
  let row;
  try { row = (await insert(has ? 'recheck' : 'kickoff'))[0]; }
  catch (e) {
    if (/** @type {any} */ (e).code !== '23505') throw e;   // another kickoff landed first: this one is a recheck
    row = (await insert('recheck'))[0];
  }
  await audit({ operatorId: o.operatorId, action: 'presence.social', target: `${company.name} (#${company.id})`,
    detail: { from: null, to: { social: String(row.id), score: s.score, industry: P.key, posts: ex.posts.length, ai: s.ai.state, ...(through ? { through } : {}) } }, ip: o.ip || null });
  return getSocial(String(row.id));
}

/**
 * Approve a run (a platform may now read it) or withdraw it (with why). Conditional on the status it was read at.
 * @param {string} id @param {'approve' | 'withdraw'} action @param {{ operatorId: string, ip?: string | null, reason?: string }} who
 */
export async function decideSocial(id, action, who) {
  const before = await getSocial(id);
  let row;
  if (action === 'approve') {
    if (before.status !== 'draft') throw new HttpError(409, 'SOCIAL_NOT_DRAFT', `This reading is ${before.status}; only a draft can be approved.`);
    if (before.score === null) throw new HttpError(409, 'SOCIAL_NOT_SCORED', 'This reading has no score (too little could be checked), so there is nothing to approve.');
    row = (await q('update core.presence_social set status = \'approved\', approved_by = $2, approved_at = now() where id = $1 and status = \'draft\' returning id, status', [id, who.operatorId]))[0];
  } else if (action === 'withdraw') {
    const reason = String(who.reason || '').trim();
    if (reason.length < 3 || reason.length > 500) throw new HttpError(400, 'VALIDATION', 'Say why the reading is withdrawn (3 to 500 characters).');
    if (before.status === 'withdrawn') throw new HttpError(409, 'SOCIAL_WITHDRAWN', 'This reading is already withdrawn.');
    row = (await q(`update core.presence_social set status = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdraw_reason = $3
      where id = $1 and status = $4 returning id, status`, [id, who.operatorId, reason, before.status]))[0];
  } else throw new HttpError(404, 'NOT_FOUND', 'No such action.');
  if (!row) throw new HttpError(409, 'SOCIAL_CHANGED', 'Someone changed this reading a moment ago. Reload to see it.');
  await audit({ operatorId: who.operatorId, action: `presence.social_${action}`, target: `${before.company_name} social #${id}`,
    detail: { from: { status: before.status }, to: { status: row.status, ...(action === 'withdraw' ? { reason: String(who.reason).trim() } : {}) } }, ip: who.ip || null });
  return getSocial(id);
}

/**
 * The latest approved run of a company, in the words a tenant reads, compared with its approved kickoff; or null.
 * @param {string} companyId
 */
export async function socialFeed(companyId) {
  const rows = await q('select * from core.presence_social where company_id = $1 and status = \'approved\' order by created_at desc, id desc limit 50', [companyId]);
  if (!rows.length) return null;
  const v = socialView(rows[0], rows.find((r) => r.kind === 'kickoff') || null);
  return {
    id: v.id, checked_at: v.created_at, industry: v.profile, window_days: v.window_days, through_day: v.through_day, posts: v.posts, followers: v.followers, score: v.score, level: v.level,
    parts: v.parts.map((/** @type {any} */ p) => ({ key: p.key, label: p.label, max: p.max, checked: p.checked, earned: p.earned })),
    checks: v.checks.map((/** @type {any} */ c) => ({ key: c.key, part: c.part, label: c.label, state: c.state, points: c.points, max: c.max, detail: c.detail, fix: c.fix })),
    mix: v.mix, fixes: v.fixes.map((/** @type {any} */ c) => ({ key: c.key, label: c.label, fix: c.fix, gain: c.max - c.points })),
    best: (v.best || []).map((/** @type {any} */ b) => ({ day: b.day, text: b.text, link: b.link, engaged: b.engaged, category: b.category_label })),
    compare: v.compare && rows.some((r) => String(r.id) === v.compare.kickoff_id) ? { kickoff_at: v.compare.kickoff_at, kickoff_through: v.compare.kickoff_through, kickoff_score: v.compare.kickoff_score, delta: v.compare.delta, parts: v.compare.parts } : null,
  };
}
