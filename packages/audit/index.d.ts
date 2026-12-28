// Generated from index.js by scripts/package-types.mjs; don't edit it here.
/**
 * The fields that changed, before and after. Pure. Secret-named fields show '[hidden]'. `only` limits the keys
 * compared; `ignore` drops bookkeeping fields (updated_at by default).
 * @param {Record<string, unknown> | null | undefined} before @param {Record<string, unknown> | null | undefined} after
 * @param {{ only?: readonly string[], ignore?: readonly string[] }} [o]
 * @returns {{ from: Record<string, unknown>, to: Record<string, unknown> }}
 */
export function changeDiff(before: Record<string, unknown> | null | undefined, after: Record<string, unknown> | null | undefined, { only, ignore }?: {
    only?: readonly string[];
    ignore?: readonly string[];
}): {
    from: Record<string, unknown>;
    to: Record<string, unknown>;
};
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
export function createAudit({ insert, log, onFailure }: {
    insert: (row: {
        tenant_id: string | null;
        user_id: string | null;
        table_name: string;
        row_id: string | null;
        action: string;
        diff: Record<string, unknown>;
    }) => Promise<unknown>;
    log?: (m: string) => void;
    onFailure?: (e: unknown, entry: AuditEntry) => void;
}): (e: AuditEntry) => Promise<boolean>;
/**
 * The insert over a plain `query(sql, params)`.
 * @param {(sql: string, params: unknown[]) => Promise<unknown>} query @param {{ table?: string }} [o]
 */
export function sqlInsert(query: (sql: string, params: unknown[]) => Promise<unknown>, { table }?: {
    table?: string;
}): (r: {
    tenant_id: string | null;
    user_id: string | null;
    table_name: string;
    row_id: string | null;
    action: string;
    diff: Record<string, unknown>;
}) => Promise<unknown>;
/** Field names whose values never go in the log. */
export const SECRET_FIELD: RegExp;
export function isEmptyDiff(d: {
    from: Record<string, unknown>;
    to: Record<string, unknown>;
}): boolean;
export type AuditEntry = {
    tenantId?: string | null;
    userId?: string | null;
    table: string;
    rowId?: string | number | null;
    action: string;
    diff?: Record<string, unknown>;
};
