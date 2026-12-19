// @ts-check
// @simplexit/audit: the audit log (PLATFORM-STANDARD §8).
//
// Derived from Restful (platform.audit() trigger in migration 0001, routes/api-platform.js audit()), TatamiWay
// (lib/platform-store.js audit()) and MorphSight (app/lib/console/api.ts, "every write logs {from, to}"). The rules:
//   - Database triggers record every row change on tenant tables; console actions add an explicit entry.
//   - Every change says {from, to}: only the fields that changed, before and after.
//   - Bookkeeping never fails the operation it records: a failed audit write is logged loudly and the action stands.
//   - Secrets never reach the log: fields named like a password, token, secret or key are masked.
// Drift: Restful's row_id is a uuid and its action is limited to insert/update/delete; TatamiWay's row_id is text
// (it audits a login id and a slug); MorphSight names actions ("features.set"). The table in sql/audit.sql takes text
// for both, so all three fit.

/** Field names whose values never go in the log. */
export const SECRET_FIELD = /(pass(word)?|secret|token|api_?key|private|credential|totp|otp)/i;

/** @param {unknown} v */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The fields that changed, before and after. Pure. Secret-named fields show '[hidden]'. `only` limits the keys
 * compared; `ignore` drops bookkeeping fields (updated_at by default).
 * @param {Record<string, unknown> | null | undefined} before @param {Record<string, unknown> | null | undefined} after
 * @param {{ only?: readonly string[], ignore?: readonly string[] }} [o]
 * @returns {{ from: Record<string, unknown>, to: Record<string, unknown> }}
 */
export function changeDiff(before, after, { only, ignore = ['updated_at'] } = {}) {
  const b = before || {}, a = after || {};
  const keys = (only || [...new Set([...Object.keys(b), ...Object.keys(a)])]).filter((k) => !ignore.includes(k));
  /** @type {Record<string, unknown>} */ const from = {};
  /** @type {Record<string, unknown>} */ const to = {};
  for (const k of keys) {
    if (same(b[k], a[k])) continue;
    const hide = SECRET_FIELD.test(k);
    from[k] = hide ? '[hidden]' : (b[k] === undefined ? null : b[k]);
    to[k] = hide ? '[hidden]' : (a[k] === undefined ? null : a[k]);
  }
  return { from, to };
}

/** @param {{ from: Record<string, unknown>, to: Record<string, unknown> }} d */
export const isEmptyDiff = (d) => Object.keys(d.from).length === 0 && Object.keys(d.to).length === 0;

/**
 * @typedef {{ tenantId?: string | null, userId?: string | null, table: string, rowId?: string | number | null,
 *   action: string, diff?: Record<string, unknown> }} AuditEntry
 */

/**
 * The writer. `insert(row)` writes one row of platform.audit_log however the platform reaches its database. `audit()`
 * never throws: a failure is logged with what it was about and the caller carries on.
 * @param {{ insert: (row: { tenant_id: string | null, user_id: string | null, table_name: string, row_id: string | null, action: string, diff: Record<string, unknown> }) => Promise<unknown>,
 *   log?: (m: string) => void, onFailure?: (e: unknown, entry: AuditEntry) => void }} o
 */
export function createAudit({ insert, log = (m) => console.error(m), onFailure = () => {} }) {
  /** @param {AuditEntry} e @returns {Promise<boolean>} true when written */
  return async function audit(e) {
    try {
      if (!e || !e.table || !e.action) throw new Error('an audit entry needs a table and an action');
      if (!/^[a-z][a-z0-9_.]{0,62}$/.test(e.action)) throw new Error(`audit action "${e.action}" must be a short lowercase name`);
      const r = await insert({ tenant_id: e.tenantId ?? null, user_id: e.userId ?? null, table_name: e.table, row_id: e.rowId == null ? null : String(e.rowId), action: e.action, diff: e.diff || {} });
      // A supabase-js client resolves { error } instead of throwing; treat that as a failure too.
      if (r && typeof r === 'object' && 'error' in r && /** @type {any} */ (r).error) throw new Error(String(/** @type {any} */ (r).error.message || /** @type {any} */ (r).error));
      return true;
    } catch (err) {
      log(`[audit] ${e && e.table} ${e && e.action} was not recorded: ${/** @type {Error} */ (err).message}`);
      try { onFailure(err, e); } catch { /* never fail the action */ }
      return false;
    }
  };
}

/**
 * The insert over a plain `query(sql, params)`.
 * @param {(sql: string, params: unknown[]) => Promise<unknown>} query @param {{ table?: string }} [o]
 */
export function sqlInsert(query, { table = 'platform.audit_log' } = {}) {
  if (!/^[a-z_]+\.[a-z_]+$/.test(table)) throw new Error(`bad table name ${table}`);
  /** @param {{ tenant_id: string | null, user_id: string | null, table_name: string, row_id: string | null, action: string, diff: Record<string, unknown> }} r */
  return (r) => query(`insert into ${table} (tenant_id, user_id, table_name, row_id, action, diff) values ($1, $2, $3, $4, $5, $6::jsonb)`, [r.tenant_id, r.user_id, r.table_name, r.row_id, r.action, JSON.stringify(r.diff)]);
}
