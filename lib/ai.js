// @ts-check
// The model: THE ONLY file that imports the Anthropic SDK (a static guard enforces it). Used for one thing today, the
// Presence Score's design grade, read by an operator before anything reaches a platform. Mirrors Restful's lib/ai.js:
//
//   - Every call is reserved first against SimplexCore's monthly budget for its purpose, under a lock (the most the call
//     could cost), and settled at what it really cost when it returns. No reservation, no call.
//   - "Switched off" (SXC_AI), "not configured" (no SXC_AI_KEY) and "budget used up" are their own states, never "failed".
//   - A refusal is retried by the API on a fallback model (server-side fallback); a refusal of the whole chain, a cut-off
//     answer and an unreadable answer are each said as such.
import Anthropic from '@anthropic-ai/sdk';
import { corePool } from './db.js';
import { aiOn, aiKey, testBase } from './env.js';

/** The model the Presence Score uses (the same as Restful's, D335). */
export const AI_MODEL = 'claude-opus-5-5';
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const TIMEOUT_MS = 120_000;
/** The most input tokens one picture can be counted at (pictures sent are at most about 1,100 pixels a side). */
export const IMAGE_INPUT_TOKENS = 1_600;
const AI_LOCK = 7_320_201;

/** Tenths of a micro-dollar per token, by model; a model not listed is priced at the dearest rates listed. */
export const RATES = Object.freeze({
  'claude-opus-5-5': Object.freeze({ input: 40, output: 200, cacheRead: 2, cacheWrite: 50 }),
  'claude-opus-5': Object.freeze({ input: 50, output: 250, cacheRead: 5, cacheWrite: 63 }),
  'claude-opus-4-8': Object.freeze({ input: 50, output: 250, cacheRead: 5, cacheWrite: 63 }),
});
const DEAREST = Object.values(RATES).reduce((a, r) => ({ input: Math.max(a.input, r.input), output: Math.max(a.output, r.output),
  cacheRead: Math.max(a.cacheRead, r.cacheRead), cacheWrite: Math.max(a.cacheWrite, r.cacheWrite) }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
const n = (/** @type {unknown} */ v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);

/** What a response cost, in micro-dollars. With a fallback, each model that ran is priced at its own rates. @param {any} usage @param {string | null} model */
export function usageMicros(usage, model) {
  const its = usage && Array.isArray(usage.iterations) && usage.iterations.length ? usage.iterations : null;
  const blocks = its ? its.map((/** @type {any} */ b) => ({ u: b.usage || b, m: b.model || model })) : [{ u: usage, m: model }];
  let micros = 0; let input = 0; let output = 0; let cacheRead = 0; let cacheWrite = 0;
  for (const { u, m } of blocks) {
    const r = m && Object.hasOwn(RATES, m) ? /** @type {any} */ (RATES)[m] : DEAREST;
    micros += Math.ceil((n(u && u.input_tokens) * r.input + n(u && u.output_tokens) * r.output + n(u && u.cache_read_input_tokens) * r.cacheRead + n(u && u.cache_creation_input_tokens) * r.cacheWrite) / 10);
    input += n(u && u.input_tokens); output += n(u && u.output_tokens); cacheRead += n(u && u.cache_read_input_tokens); cacheWrite += n(u && u.cache_creation_input_tokens);
  }
  return { micros, input, output, cacheRead, cacheWrite };
}
/** The most a call could cost: the whole prompt uncached and every output token, at the dearest rates, twice for a fallback. @param {number} inputTokens @param {number} maxTokens */
export const maxCallMicros = (inputTokens, maxTokens) => 2 * Math.ceil((n(inputTokens) * DEAREST.input + n(maxTokens) * DEAREST.output) / 10);
/** Four characters a token, plus a quarter. @param {string} text */
export const estimateTokens = (text) => Math.ceil((String(text || '').length / 4) * 1.25);
/** YYYY-MM-01 of a date, UTC. @param {Date} d */
export const monthOf = (d) => `${d.toISOString().slice(0, 7)}-01`;

export const aiConfigured = () => Boolean(aiKey());
export const aiEnabled = () => aiOn();

/** Why a call wasn't made, or didn't give an answer. */
export class AiUnavailable extends Error {
  /** @param {'AI_OFF' | 'AI_NOT_CONFIGURED' | 'AI_BUDGET' | 'AI_BUDGET_SMALL' | 'AI_REFUSED' | 'AI_TRUNCATED' | 'AI_BAD_OUTPUT' | 'AI_ERROR'} code @param {string} message */
  constructor(code, message) { super(message); this.code = code; }
}

/** @type {{ key: string, client: Anthropic } | null} */
let cached = null;
function defaultClient() {
  const base = testBase('testAiBase') || undefined;
  const key = `${aiKey()}|${base || ''}`;
  if (!cached || cached.key !== key) cached = { key, client: new Anthropic({ apiKey: aiKey() || '', baseURL: base, timeout: TIMEOUT_MS, maxRetries: 2 }) };
  return cached.client;
}

/**
 * Reserve `micros` against this month's budget for `purpose`, under a lock so two scans can't both take the last of it.
 * @param {string} purpose @param {string} month @param {number} micros @param {number} budgetMicros
 * @returns {Promise<{ ok: true, id: string } | { ok: false, spent: number, budget: number }>}
 */
export async function reserve(purpose, month, micros, budgetMicros) {
  const c = await corePool().connect();
  try {
    await c.query('begin');
    await c.query('select pg_advisory_xact_lock($1, hashtext($2))', [AI_LOCK, purpose]);
    const spent = Number((await c.query('select coalesce(sum(coalesce(cost_micros, reserved_micros)), 0)::bigint as s from core.ai_usage where purpose = $1 and month = $2', [purpose, month])).rows[0].s);
    if (spent + micros > budgetMicros) { await c.query('rollback'); return { ok: false, spent, budget: budgetMicros }; }
    const id = (await c.query('insert into core.ai_usage (purpose, month, reserved_micros) values ($1, $2, $3) returning id', [purpose, month, micros])).rows[0].id;
    await c.query('commit');
    return { ok: true, id: String(id) };
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}

/** What this month's budget for a purpose has spent (settled calls at their cost, open ones at their reservation). @param {string} purpose @param {Date} now */
export async function spentThisMonth(purpose, now = new Date()) {
  return Number((await corePool().query('select coalesce(sum(coalesce(cost_micros, reserved_micros)), 0)::bigint as s from core.ai_usage where purpose = $1 and month = $2', [purpose, monthOf(now)])).rows[0].s);
}

/**
 * One call that must answer with JSON matching `schema`. Throws AiUnavailable with a code for every way it can fail.
 * @param {{ purpose: string, budgetCents: number, system: string, prompt: string, schema: Record<string, unknown>, maxTokens?: number,
 *   effort?: 'low' | 'medium' | 'high', now?: Date, images?: { mediaType: 'image/jpeg', data: string }[], labelImages?: boolean }} o
 * @param {{ client?: any }} [deps] tests only
 */
export async function generateJson(o, deps = {}) {
  if (!aiEnabled()) throw new AiUnavailable('AI_OFF', 'AI is switched off.');
  if (!aiConfigured()) throw new AiUnavailable('AI_NOT_CONFIGURED', 'AI isn\'t set up on this server.');
  const maxTokens = o.maxTokens || 4000;
  const images = o.images || [];
  const want = maxCallMicros(estimateTokens(o.system + o.prompt + JSON.stringify(o.schema)) + images.length * IMAGE_INPUT_TOKENS, maxTokens);
  // A budget that couldn't cover this call even with nothing spent is set too low; "used up" would say to wait.
  if (want > o.budgetCents * 10_000) throw new AiUnavailable('AI_BUDGET_SMALL', 'The monthly budget is set lower than one call can cost.');
  const r = await reserve(o.purpose, monthOf(o.now || new Date()), want, o.budgetCents * 10_000);
  if (!r.ok) throw new AiUnavailable('AI_BUDGET', 'This month\'s budget is used up.');
  /** @param {any} res @param {'ok' | 'refused' | 'truncated' | 'error'} outcome */
  const settle = async (res, outcome) => {
    const c = res ? usageMicros(res.usage, res.model) : { micros: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    try {
      await corePool().query(`update core.ai_usage set cost_micros = $2, model = $3, input_tokens = $4, output_tokens = $5, cache_read_tokens = $6,
        cache_write_tokens = $7, outcome = $8, settled_at = now() where id = $1 and settled_at is null`, [r.id, c.micros, res ? res.model : null, c.input, c.output, c.cacheRead, c.cacheWrite, outcome]);
    } catch (e) { console.error(`[ai] settle ${r.id}: ${/** @type {Error} */ (e).message}`); }   // the reservation stands at its most
  };
  let res;
  try {
    const client = deps.client || defaultClient();
    res = await client.beta.messages.create({
      model: AI_MODEL,
      max_tokens: maxTokens,
      system: o.system,
      messages: [{ role: 'user', content: images.length
        ? [...images.flatMap((i, k) => [...(o.labelImages ? [{ type: 'text', text: `Picture ${k + 1}` }] : []), { type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.data } }]), { type: 'text', text: o.prompt }]
        : o.prompt }],
      output_config: { effort: o.effort || 'medium', format: { type: 'json_schema', schema: o.schema } },
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
    });
  } catch {
    await settle(null, 'error');
    throw new AiUnavailable('AI_ERROR', 'The AI service didn\'t answer.');
  }
  if (res.stop_reason === 'refusal') { await settle(res, 'refused'); throw new AiUnavailable('AI_REFUSED', 'The AI declined this one.'); }
  if (res.stop_reason === 'max_tokens') { await settle(res, 'truncated'); throw new AiUnavailable('AI_TRUNCATED', 'The answer came back cut short.'); }
  const text = (res.content || []).filter((/** @type {any} */ b) => b.type === 'text').map((/** @type {any} */ b) => b.text).join('');
  let data;
  try { data = JSON.parse(text); } catch { await settle(res, 'error'); throw new AiUnavailable('AI_BAD_OUTPUT', 'The answer came back unreadable.'); }
  await settle(res, 'ok');
  return { data, model: String(res.model || AI_MODEL) };
}
