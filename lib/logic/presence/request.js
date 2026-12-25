// @ts-check
// What a platform may ask SimplexCore to scan (D38). Pure. A request names a business and nothing else: a field that
// isn't one of these is refused, so a person's name, email or phone number can't arrive by accident.

/** The industry a platform's own customers are in; any other platform's requests are detected. */
export const PRODUCT_INDUSTRY = Object.freeze({ restful: 'restaurant', tatamiway: 'martial_arts' });
export const REQUEST_KINDS = Object.freeze(['demo_request', 'sign_up']);
const FIELDS = Object.freeze(['ref', 'kind', 'name', 'city', 'website', 'tenant_id']);
/** Minutes to wait after the first and second failure; the third is final. */
export const RETRY_MINUTES = Object.freeze([5, 60]);
export const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;

/**
 * @typedef {{ ref: string, kind: string, name: string, city: string | null, website: string | null, tenant_id: string | null }} ScanRequest
 * @param {unknown} body @returns {{ request: ScanRequest } | { error: string }}
 */
export function parseRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Send one request as JSON.' };
  const b = /** @type {Record<string, unknown>} */ (body);
  if (Object.keys(b).some((k) => !FIELDS.includes(k))) return { error: `A request has only these fields: ${FIELDS.join(', ')}.` };
  for (const k of FIELDS) if (b[k] != null && typeof b[k] !== 'string') return { error: `${k} must be text.` };
  const text = (/** @type {string} */ k) => String(b[k] ?? '').trim() || null;
  const ref = text('ref'), kind = text('kind'), name = text('name'), city = text('city'), website = text('website'), tenant_id = text('tenant_id');
  if (!ref || !/^[A-Za-z0-9:_-]{1,100}$/.test(ref)) return { error: 'ref must be 1 to 100 letters, digits, dashes, underscores or colons.' };
  if (!kind || !REQUEST_KINDS.includes(kind)) return { error: `kind must be one of: ${REQUEST_KINDS.join(', ')}.` };
  if (!name || name.length > 200) return { error: 'name must be the business\'s name, at most 200 characters.' };
  if (city && city.length > 120) return { error: 'city is at most 120 characters.' };
  if (website && website.length > 500) return { error: 'website is at most 500 characters.' };
  if (tenant_id && tenant_id.length > 200) return { error: 'tenant_id is at most 200 characters.' };
  if ((kind === 'sign_up') !== Boolean(tenant_id)) return { error: 'tenant_id goes with a sign_up, and only with one.' };
  if (kind === 'sign_up' && !website) return { error: 'A sign_up needs the website to scan.' };
  return { request: { ref, kind, name, city, website, tenant_id } };
}
