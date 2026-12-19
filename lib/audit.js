// @ts-check
// Console actions are recorded in core.audit_log. A failure to record is logged loudly and never fails the action.
import { corePool } from './db.js';

/** @param {{ operatorId?: string|null, action: string, target?: string|null, detail?: object, ip?: string|null }} e */
export async function audit({ operatorId = null, action, target = null, detail = {}, ip = null }) {
  try {
    await corePool().query('insert into core.audit_log (operator_id, action, target, detail, ip) values ($1,$2,$3,$4,$5)',
      [operatorId, action, target, JSON.stringify(detail), ip]);
  } catch (e) {
    console.error(`AUDIT WRITE FAILED (${action}):`, /** @type {Error} */ (e).message);
  }
}
