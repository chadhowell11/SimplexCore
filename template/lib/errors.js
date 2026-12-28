// @ts-check
// One error shape: { code, message }, with a request id on a 5xx. The status names the party at fault.
import { HttpError, fromStoreError } from '@simplexit/ops';
export { HttpError };

/** A datastore failure on a read says it couldn't be read; on a write, that nothing was saved. @template T @param {Promise<T>} p @param {'read' | 'write'} op @returns {Promise<T>} */
async function store(p, op) {
  try { return await p; } catch (e) {
    const x = /** @type {any} */ (e);
    if (x instanceof HttpError || (x && x.expose === true)) throw x;
    throw fromStoreError(x, op);
  }
}
/** @template T @param {Promise<T>} p */ export const reading = (p) => store(p, 'read');
/** @template T @param {Promise<T>} p */ export const writing = (p) => store(p, 'write');
export const notFound = () => new HttpError(404, 'NOT_FOUND');
/** @param {string} message @param {string} [field] */
export const invalid = (message, field) => new HttpError(400, 'VALIDATION', { message, field });
